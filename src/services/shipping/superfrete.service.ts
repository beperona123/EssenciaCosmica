import crypto from 'crypto';
import { InfrastructureError, providerFailure, ValidationError } from '@/lib/errors';
import { isSandboxTier, isMockEnabled } from '@/lib/env';
import { logWarn } from '@/lib/log';
import { parseProviderResponse } from '@/lib/providerContract';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { CORREIOS_BOUNDS } from './correiosBounds';
import {
  acknowledgementSchema,
  calculatorResponseSchema,
  cartResponseSchema,
  checkoutResponseSchema,
  orderInfoSchema,
  orderListResponseSchema,
  printTagResponseSchema,
  userResponseSchema,
  type CalculatorOption,
  type OrderInfo,
} from './superfrete.schema';

const PROVIDER = 'SuperFrete';
const PRODUCTION_API_BASE = 'https://api.superfrete.com/api/v0';
const SANDBOX_API_BASE = 'https://sandbox.superfrete.com/api/v0';
const PAID_HOST = /^https?:\/\/api\.superfrete\.com/i;

const CEP_REGEX = /^\d{8}$/;

/**
 * SuperFrete takes CEPs as 8 digits, while buyer addresses are stored masked
 * (`cepField`, `00000-000`): drop that one hyphen at this boundary, so every
 * caller (quote, label) sends what the carrier accepts. Anything else is left
 * as is, for `CEP_REGEX` to refuse.
 */
function cepDigits(cep: string): string {
  return /^\d{5}-\d{3}$/.test(cep) ? cep.replace('-', '') : cep;
}

export interface SuperFretePackageInput {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightKg: number;
}

export interface SuperFreteCalculateInput {
  fromCep: string;
  toCep: string;
  /** SuperFrete service ids to quote (e.g. `[1, 2, 17]`). */
  serviceIds: number[];
  package: SuperFretePackageInput;
  /** Declared/insurance value sent to the carrier. */
  insuranceValue?: number;
}

export interface SuperFreteQuoteOption {
  serviceId: number;
  name: string;
  carrier: string | null;
  price: number;
  deliveryDays: number | null;
  deliveryRangeMin: number | null;
  deliveryRangeMax: number | null;
}

function token(): string {
  const value = process.env.SUPERFRETE_TOKEN;
  if (!value) {
    throw new InfrastructureError('SuperFrete não configurado (SUPERFRETE_TOKEN ausente).');
  }
  return value;
}

/**
 * The host comes from the environment tier alone (`environment-tiers` D3):
 * every non-production tier hits the zero-cost sandbox. `SUPERFRETE_API_BASE`
 * is a debugging override honoured only outside production (the production
 * schema in `@/lib/env` also refuses it at boot).
 */
function apiBase(): string {
  if (!isSandboxTier()) return PRODUCTION_API_BASE;
  const override = process.env.SUPERFRETE_API_BASE?.trim();
  if (!override) return SANDBOX_API_BASE;
  // Refused at boot too (`@/lib/env`); re-checked here for scripts, which skip the boot check.
  if (PAID_HOST.test(override)) {
    throw new InfrastructureError('SUPERFRETE_API_BASE aponta para o host pago fora de produção.');
  }
  return override;
}

/**
 * Identity SuperFrete requires on every request's `User-Agent` header
 * (`"{name} ({email})"`), from the effective `StoreConfig`: the stored value,
 * or `SUPERFRETE_PLATFORM_NAME`/`SUPERFRETE_CONTACT_EMAIL` when it is blank or
 * a placeholder (`environment-tiers` D7). With no `DATABASE_URL` (the
 * scheduled CI live-check job) those env values are used alone.
 */
async function platformIdentity(): Promise<{ name: string; email: string }> {
  const config = await getStoreConfig();
  return { name: config.superFretePlatformName, email: config.superFreteContactEmail };
}

/**
 * SuperFrete returns a bare `400 {}` on malformed input, so `calculate`
 * validates CEPs and the package's dims/weight against the same Correios
 * bounds the packing solver enforces, before ever calling the carrier — see
 * design D1.
 */
function assertValidInput(input: SuperFreteCalculateInput): void {
  if (!CEP_REGEX.test(input.fromCep)) {
    throw new ValidationError('CEP de origem inválido.');
  }
  if (!CEP_REGEX.test(input.toCep)) {
    throw new ValidationError('CEP de destino inválido.');
  }

  const { heightCm, widthCm, lengthCm, weightKg } = input.package;
  const { side, minKg, maxKg, sumMaxCm } = CORREIOS_BOUNDS;
  if (heightCm < side.height.minCm || heightCm > side.height.maxCm) {
    throw new ValidationError('Altura do pacote fora dos limites dos Correios.');
  }
  if (widthCm < side.width.minCm || widthCm > side.width.maxCm) {
    throw new ValidationError('Largura do pacote fora dos limites dos Correios.');
  }
  if (lengthCm < side.length.minCm || lengthCm > side.length.maxCm) {
    throw new ValidationError('Comprimento do pacote fora dos limites dos Correios.');
  }
  if (heightCm + widthCm + lengthCm > sumMaxCm) {
    throw new ValidationError('Soma das dimensões do pacote excede o limite dos Correios.');
  }
  if (weightKg < minKg || weightKg > maxKg) {
    throw new ValidationError('Peso do pacote fora dos limites dos Correios.');
  }
}

/**
 * When set, `calculate` returns canned options instead of calling the real
 * SuperFrete API — no network, no real credentials. Mirrors
 * `AbacatePayService`'s `MOCK_ABACATEPAY` (presence-gated, never set outside
 * Playwright's webServer env for e2e). Lets `tests/e2e/orders.e2e.ts` drive a
 * real checkout choosing between multiple live-looking services.
 */
function isMocked(): boolean {
  return isMockEnabled('MOCK_SUPERFRETE');
}

/** `MOCK_SUPERFRETE`'s canned `/calculator` body — raw and API-shaped, validated and mapped like a real one. */
const MOCKED_CALCULATOR_RESPONSE = [
  { id: 1, name: 'PAC', price: '12.50', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
  { id: 2, name: 'SEDEX', price: '22.90', company: { name: 'Correios' }, delivery_time: 2, delivery_range: { min: 1, max: 2 }, error: null },
];

const MOCKED_TRACKING_CODE = 'SFMOCK000000BR';
const MOCKED_LABEL_URL = 'https://mock.superfrete.com/label/mock.pdf';

/** A carrier-facing address, as sent to `/cart` — the store's `from` or the order's frozen `to*` snapshot. */
export interface SuperFreteCartAddress {
  name: string;
  phone?: string | null;
  /** CPF/CNPJ, digits only. */
  document?: string | null;
  postalCode: string;
  address: string;
  number: string;
  complement?: string | null;
  district: string;
  city: string;
  stateAbbr: string;
}

export interface SuperFreteCartVolume {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightKg: number;
  insuranceValue?: number;
}

export interface SuperFreteCreateCartInput {
  serviceId: number;
  from: SuperFreteCartAddress;
  to: SuperFreteCartAddress;
  volumes: SuperFreteCartVolume[];
  /** Declared/insurance value for the whole shipment. */
  insuranceValue: number;
  nonCommercial: boolean;
  /** The authorized NF-e `chave`, when one backs this shipment. */
  invoiceKey?: string | null;
  invoiceNumber?: string | null;
  /** Carried back on webhooks/lookups — this store uses the order id. */
  tag: string;
  tagUrl?: string | null;
}

export interface SuperFreteCartResult {
  orderId: string;
  price: number;
  raw: unknown;
}

export interface SuperFreteCheckoutResult {
  orderId: string;
  trackingCode: string | null;
  trackingUrl: string | null;
  labelUrl: string | null;
  price: number | null;
  raw: unknown;
}

export interface SuperFretePrintResult {
  url: string;
  raw: unknown;
}

export interface SuperFreteOrderInfo {
  id: string;
  status: string;
  trackingCode: string | null;
  raw: unknown;
}

export interface SuperFreteListOrdersParams {
  status?: string;
  page?: number;
}

export interface SuperFreteCancelResult {
  ok: boolean;
  raw: unknown;
}

export interface SuperFreteUser {
  balance: number;
  limits: { shipmentsAvailable: number };
}

export interface SuperFreteWebhookResult {
  ok: boolean;
  raw: unknown;
}

function requireNonEmptyString(value: string, message: string): void {
  if (!value || value.trim().length === 0) {
    throw new ValidationError(message);
  }
}

function requireNonEmptyIds(ids: readonly string[], message: string): void {
  if (ids.length === 0 || ids.some((id) => !id || id.trim().length === 0)) {
    throw new ValidationError(message);
  }
}

function assertValidAddress(address: SuperFreteCartAddress, label: string): void {
  requireNonEmptyString(address.name, `Nome do destinatário ${label} é obrigatório.`);
  if (!CEP_REGEX.test(address.postalCode)) {
    throw new ValidationError(`CEP ${label} inválido.`);
  }
  requireNonEmptyString(address.address, `Endereço ${label} é obrigatório.`);
  requireNonEmptyString(address.number, `Número do endereço ${label} é obrigatório.`);
  requireNonEmptyString(address.district, `Bairro ${label} é obrigatório.`);
  requireNonEmptyString(address.city, `Cidade ${label} é obrigatória.`);
  if (!/^[A-Z]{2}$/.test(address.stateAbbr)) {
    throw new ValidationError(`UF ${label} inválida.`);
  }
}

function assertValidVolume(volume: SuperFreteCartVolume): void {
  const { side, minKg, maxKg, sumMaxCm } = CORREIOS_BOUNDS;
  if (volume.heightCm < side.height.minCm || volume.heightCm > side.height.maxCm) {
    throw new ValidationError('Altura do volume fora dos limites dos Correios.');
  }
  if (volume.widthCm < side.width.minCm || volume.widthCm > side.width.maxCm) {
    throw new ValidationError('Largura do volume fora dos limites dos Correios.');
  }
  if (volume.lengthCm < side.length.minCm || volume.lengthCm > side.length.maxCm) {
    throw new ValidationError('Comprimento do volume fora dos limites dos Correios.');
  }
  if (volume.heightCm + volume.widthCm + volume.lengthCm > sumMaxCm) {
    throw new ValidationError('Soma das dimensões do volume excede o limite dos Correios.');
  }
  if (volume.weightKg < minKg || volume.weightKg > maxKg) {
    throw new ValidationError('Peso do volume fora dos limites dos Correios.');
  }
}

function assertValidCreateCartInput(input: SuperFreteCreateCartInput): void {
  if (!Number.isInteger(input.serviceId) || input.serviceId <= 0) {
    throw new ValidationError('Serviço de frete inválido.');
  }
  assertValidAddress(input.from, 'de origem');
  assertValidAddress(input.to, 'de destino');
  if (input.volumes.length === 0) {
    throw new ValidationError('É necessário informar ao menos um volume.');
  }
  input.volumes.forEach(assertValidVolume);
  requireNonEmptyString(input.tag, 'Identificador do pedido é obrigatório.');
}

function mapCartAddress(address: SuperFreteCartAddress) {
  return {
    name: address.name,
    phone: address.phone ?? undefined,
    document: address.document ?? undefined,
    postal_code: address.postalCode,
    address: address.address,
    number: address.number,
    complement: address.complement ?? undefined,
    district: address.district,
    city: address.city,
    state_abbr: address.stateAbbr,
  };
}

function toNumberOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? n : null;
}

function toQuoteOption(raw: CalculatorOption): SuperFreteQuoteOption {
  return {
    serviceId: raw.id,
    name: raw.name,
    carrier: raw.company?.name ?? null,
    price: typeof raw.price === 'string' ? Number(raw.price) : (raw.price ?? 0),
    deliveryDays: raw.delivery_time ?? null,
    deliveryRangeMin: raw.delivery_range?.min ?? null,
    deliveryRangeMax: raw.delivery_range?.max ?? null,
  };
}

/** A failed response's body as text, read once: `text()` when available, else serialized `json()`. */
async function readErrorBody(res: Response): Promise<string> {
  try {
    if (typeof res.text === 'function') return await res.text();
    if (typeof res.json === 'function') return JSON.stringify(await res.json());
  } catch {
    // An unreadable body still fails as a provider error, with no excerpt.
  }
  return '';
}

/**
 * SuperFrete answers an unknown order id with `400 {"errors":{"orders.0":["Pedido não
 * encontrado."]}}` (manual-fulfilment D1, real-app QA); a 404 is read the same way. Only that JSON
 * body counts, as a message of `errors` or the top-level `message`, parsed rather than matched as
 * text and compared without case or accents. Any other answer (an HTML page from a proxy, an empty
 * body, another message) is an ordinary provider error: a caller that releases a label on "not found"
 * must never do it on an outage (fix-superfrete-webhook-payload D18).
 */
function isOrderNotFoundBody(body: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object') return false;
  const { errors, message } = parsed as { errors?: unknown; message?: unknown };
  const messages: unknown[] = [message];
  if (errors && typeof errors === 'object') messages.push(...Object.values(errors as Record<string, unknown>).flat());
  return messages.some((msg) => typeof msg === 'string'
    && /^pedido nao encontrado\b/.test(msg.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()));
}

/** Shared request plumbing for the fulfilment methods below — see design D2. Not used by `calculate` (predates this). */
async function callApi(operation: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  const key = token();
  const { name, email } = await platformIdentity();
  const base = apiBase();

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        'User-Agent': `${name} (${email})`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    throw await providerFailure(PROVIDER, operation, cause, {
      message: 'Falha ao contatar a SuperFrete.',
    });
  }

  if (!res.ok) {
    // An unknown id is SuperFrete saying it doesn't exist, not an outage: the recorded dispatch turns it
    // into a validation error (manual-fulfilment D4) and the poll may release an unpaid label (D18).
    const body = await readErrorBody(res);
    const notFound = operation === 'getOrderInfo' && isOrderNotFoundBody(body);
    throw await providerFailure(PROVIDER, operation, res, {
      message: 'Falha ao comunicar com a SuperFrete.',
      body,
      ...(notFound ? { code: 'SUPERFRETE_NOT_FOUND' } : {}),
    });
  }

  try {
    return await res.json();
  } catch (cause) {
    throw await providerFailure(PROVIDER, operation, res, {
      message: 'Resposta inválida da SuperFrete.',
      cause,
    });
  }
}

function mapOrderInfo(raw: OrderInfo): SuperFreteOrderInfo {
  return { id: raw.id, status: raw.status, trackingCode: raw.tracking ?? null, raw };
}

/**
 * Thin client for SuperFrete's freight + fulfilment API. Mirrors
 * `AbacatePayService`'s shape: base URL + platform identity from
 * `StoreConfig`, Bearer token from `SUPERFRETE_TOKEN` (fail closed), network
 * errors wrapped as `ExternalServiceError`. See design.md D1/D2.
 */
export class SuperFreteService {
  /** Quotes freight for a single package via `POST /calculator`. */
  static async calculate(rawInput: SuperFreteCalculateInput): Promise<SuperFreteQuoteOption[]> {
    const input = { ...rawInput, fromCep: cepDigits(rawInput.fromCep), toCep: cepDigits(rawInput.toCep) };
    // Validated before the mock, so the mocked suites run the same input checks as the real call.
    assertValidInput(input);
    if (isMocked()) return toQuoteOptions(MOCKED_CALCULATOR_RESPONSE);

    const key = token(); // throws InfrastructureError — must not be caught below as a network failure
    const { name, email } = await platformIdentity();
    const base = apiBase();

    let res: Response;
    try {
      res = await fetch(`${base}/calculator`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'User-Agent': `${name} (${email})`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: { postal_code: input.fromCep },
          to: { postal_code: input.toCep },
          services: input.serviceIds.join(','),
          options: {
            insurance_value: input.insuranceValue ?? 0,
            receipt: false,
            own_hand: false,
          },
          package: {
            height: input.package.heightCm,
            width: input.package.widthCm,
            length: input.package.lengthCm,
            weight: input.package.weightKg,
          },
        }),
      });
    } catch (cause) {
      throw await providerFailure(PROVIDER, 'calculate', cause, {
        message: 'Falha ao contatar a SuperFrete.',
      });
    }

    if (!res.ok) {
      throw await providerFailure(PROVIDER, 'calculate', res, {
        message: 'Falha ao consultar frete na SuperFrete.',
      });
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch (cause) {
      throw await providerFailure(PROVIDER, 'calculate', res, {
        message: 'Resposta inválida da SuperFrete.',
        cause,
      });
    }

    return toQuoteOptions(body);
  }

  /** Adds an order to the SuperFrete cart (`pending`) via `POST /cart` — see design D2/D3. */
  static async createCart(rawInput: SuperFreteCreateCartInput): Promise<SuperFreteCartResult> {
    const input = {
      ...rawInput,
      from: { ...rawInput.from, postalCode: cepDigits(rawInput.from.postalCode) },
      to: { ...rawInput.to, postalCode: cepDigits(rawInput.to.postalCode) },
    };
    assertValidCreateCartInput(input);
    if (isMocked()) return toCartResult({ id: `mock-cart-${crypto.randomUUID()}`, price: '12.50' });

    const config = await getStoreConfig();

    const body = await callApi('createCart', 'POST', '/cart', {
      from: mapCartAddress(input.from),
      to: mapCartAddress(input.to),
      service: input.serviceId,
      volumes: input.volumes.map((v) => ({
        height: v.heightCm,
        width: v.widthCm,
        length: v.lengthCm,
        weight: v.weightKg,
        insurance_value: v.insuranceValue ?? 0,
      })),
      options: {
        insurance_value: input.insuranceValue,
        non_commercial: input.nonCommercial,
        invoice: { key: input.invoiceKey ?? undefined, number: input.invoiceNumber ?? undefined },
        tags: [{ tag: input.tag, url: input.tagUrl ?? undefined }],
      },
      platform: config.superFretePlatformName,
    });

    return toCartResult(body);
  }

  /** Pays for cart orders from the prepaid wallet via `POST /checkout` — see design D2/D3. */
  static async checkout(orderIds: string[]): Promise<SuperFreteCheckoutResult[]> {
    if (isMocked()) {
      return toCheckoutResults({
        purchase: { status: 'paid', orders: orderIds.map((id) => ({ id, tracking: MOCKED_TRACKING_CODE, price: '12.50' })) },
      }, orderIds);
    }

    requireNonEmptyIds(orderIds, 'É necessário informar ao menos um pedido para o checkout.');

    return toCheckoutResults(await callApi('checkout', 'POST', '/checkout', { orders: orderIds }), orderIds);
  }

  /** Generates the shipping label PDF for already-purchased orders via `POST /tag/print` — see design D2/D3. */
  static async printTag(orderIds: string[]): Promise<SuperFretePrintResult> {
    if (isMocked()) return toPrintResult({ url: MOCKED_LABEL_URL });

    requireNonEmptyIds(orderIds, 'É necessário informar ao menos um pedido para imprimir a etiqueta.');

    return toPrintResult(await callApi('printTag', 'POST', '/tag/print', { orders: orderIds }));
  }

  /** Reads a single cart/posted order's current status via `GET /order/info/:id` — see design D2. */
  static async getOrderInfo(id: string): Promise<SuperFreteOrderInfo> {
    requireNonEmptyString(id, 'Identificador do pedido é obrigatório.');
    // What the sandbox answers seconds after a checkout: paid, not posted.
    if (isMocked()) return mapOrderInfo(parseProviderResponse(PROVIDER, orderInfoSchema, { id, status: 'released', tracking: MOCKED_TRACKING_CODE }));

    const body = await callApi('getOrderInfo', 'GET', `/order/info/${encodeURIComponent(id)}`);
    return mapOrderInfo(parseProviderResponse(PROVIDER, orderInfoSchema, body));
  }

  /** Lists orders via `GET /orders`, optionally filtered by `status` and paginated — see design D2. */
  static async listOrders(params: SuperFreteListOrdersParams): Promise<SuperFreteOrderInfo[]> {
    if (isMocked()) return toOrderInfoList({ data: [] });

    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.page !== undefined) query.set('page', String(params.page));
    const qs = query.toString();

    return toOrderInfoList(await callApi('listOrders', 'GET', `/orders${qs ? `?${qs}` : ''}`));
  }

  /** Cancels a not-yet-posted order via `POST /order/cancel` — see design D2/D3. */
  static async cancelOrder(id: string, description: string): Promise<SuperFreteCancelResult> {
    if (isMocked()) return { ok: true, raw: parseProviderResponse(PROVIDER, acknowledgementSchema, { canceled: true }) };

    requireNonEmptyString(id, 'Identificador do pedido é obrigatório.');
    requireNonEmptyString(description, 'Motivo do cancelamento é obrigatório.');

    const body = await callApi('cancelOrder', 'POST', '/order/cancel', { order: { id, description } });
    return { ok: true, raw: parseProviderResponse(PROVIDER, acknowledgementSchema, body) };
  }

  /** Reads the prepaid wallet balance and concurrent-label headroom via `GET /user` — see design D2/D3. */
  static async getUser(): Promise<SuperFreteUser> {
    const body = isMocked() ? { balance: '999.99', limits: { shipments_available: 5 } } : await callApi('getUser', 'GET', '/user');
    const user = parseProviderResponse(PROVIDER, userResponseSchema, body);
    return {
      balance: toNumberOrNull(user.balance) ?? 0,
      limits: { shipmentsAvailable: user.limits?.shipments_available ?? 0 },
    };
  }

  /**
   * Registers this store's tracking-webhook URL with SuperFrete as a named webhook app (`name`
   * is required by `POST /webhook`) — a one-time operator step (see `DEVENVIRONMENT.md`).
   */
  static async registerWebhook(url: string, events: string[], name: string): Promise<SuperFreteWebhookResult> {
    if (isMocked()) return { ok: true, raw: parseProviderResponse(PROVIDER, acknowledgementSchema, { name, url, events }) };

    requireNonEmptyString(name, 'Nome do webhook é obrigatório.');
    if (!/^https:\/\//.test(url)) {
      throw new ValidationError('URL do webhook deve usar HTTPS.');
    }
    if (events.length === 0) {
      throw new ValidationError('É necessário informar ao menos um evento.');
    }

    const body = await callApi('registerWebhook', 'POST', '/webhook', { name, url, events });
    return { ok: true, raw: parseProviderResponse(PROVIDER, acknowledgementSchema, body) };
  }
}

/** Validates a `/calculator` body against its contract and maps the non-errored options. */
function toQuoteOptions(body: unknown): SuperFreteQuoteOption[] {
  const options = parseProviderResponse(PROVIDER, calculatorResponseSchema, body);
  return options.filter((option) => !option.error).map(toQuoteOption);
}

function toCartResult(body: unknown): SuperFreteCartResult {
  const cart = parseProviderResponse(PROVIDER, cartResponseSchema, body);
  return { orderId: cart.id, price: toNumberOrNull(cart.price) ?? 0, raw: cart };
}

function toCheckoutResults(body: unknown, orderIds: string[]): SuperFreteCheckoutResult[] {
  const purchase = parseProviderResponse(PROVIDER, checkoutResponseSchema, body).purchase;
  if (purchase?.status !== 'paid') {
    logWarn('superfrete', `Checkout of ${orderIds.join(', ')} answered without a paid purchase (status: ${purchase?.status ?? 'none'})`);
  }
  return (purchase?.orders ?? []).map((o) => ({
    orderId: o.id,
    trackingCode: o.tracking ?? null,
    trackingUrl: o.tracking ? `https://superfrete.com/rastreio/${o.tracking}` : null,
    labelUrl: null,
    price: toNumberOrNull(o.price),
    raw: o,
  }));
}

function toPrintResult(body: unknown): SuperFretePrintResult {
  const printed = parseProviderResponse(PROVIDER, printTagResponseSchema, body);
  return { url: printed.url, raw: printed };
}

function toOrderInfoList(body: unknown): SuperFreteOrderInfo[] {
  return (parseProviderResponse(PROVIDER, orderListResponseSchema, body).data ?? []).map(mapOrderInfo);
}
