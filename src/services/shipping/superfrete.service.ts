import crypto from 'crypto';
import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { CORREIOS_BOUNDS } from './correios-bounds';

const CEP_REGEX = /^\d{8}$/;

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

interface RawCalculatorOption {
  id: number;
  name: string;
  price: string | number | null;
  company?: { name?: string | null } | null;
  delivery_time?: number | null;
  delivery_range?: { min?: number | null; max?: number | null } | null;
  error?: string | null;
}

function token(): string {
  const value = process.env.SUPERFRETE_TOKEN;
  if (!value) {
    throw new InfrastructureError('SuperFrete não configurado (SUPERFRETE_TOKEN ausente).');
  }
  return value;
}

async function apiBase(): Promise<string> {
  if (process.env.SUPERFRETE_API_BASE) return process.env.SUPERFRETE_API_BASE;
  const config = await getStoreConfig();
  return config.superFreteEnvironment === 'production'
    ? 'https://api.superfrete.com/api/v0'
    : 'https://sandbox.superfrete.com/api/v0';
}

/**
 * Identity SuperFrete requires on every request's `User-Agent` header
 * (`"{name} ({email})"`). Read from `StoreConfig` normally;
 * `SUPERFRETE_PLATFORM_NAME`/`SUPERFRETE_CONTACT_EMAIL` override it without touching the
 * database — mirrors `SUPERFRETE_API_BASE`'s existing override of `apiBase()` above, and
 * lets `scripts/superfrete-live-check.ts` (and the scheduled CI job that runs it)
 * exercise the real SuperFrete API without a database connection — see design.md D5/D6.
 */
async function platformIdentity(): Promise<{ name: string; email: string }> {
  if (process.env.SUPERFRETE_PLATFORM_NAME && process.env.SUPERFRETE_CONTACT_EMAIL) {
    return { name: process.env.SUPERFRETE_PLATFORM_NAME, email: process.env.SUPERFRETE_CONTACT_EMAIL };
  }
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
  return !!process.env.MOCK_SUPERFRETE;
}

const MOCKED_OPTIONS: SuperFreteQuoteOption[] = [
  { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 12.5, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6 },
  { serviceId: 2, name: 'SEDEX', carrier: 'Correios', price: 22.9, deliveryDays: 2, deliveryRangeMin: 1, deliveryRangeMax: 2 },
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

function toQuoteOption(raw: RawCalculatorOption): SuperFreteQuoteOption {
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

/** Shared request plumbing for the fulfilment methods below — see design D2. Not used by `calculate` (predates this). */
async function callApi(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  const key = token();
  const { name, email } = await platformIdentity();
  const base = await apiBase();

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
  } catch {
    throw new ExternalServiceError('Falha ao contatar a SuperFrete.');
  }

  if (!res.ok) {
    throw new ExternalServiceError('Falha ao comunicar com a SuperFrete.');
  }

  try {
    return await res.json();
  } catch {
    throw new ExternalServiceError('Resposta inválida da SuperFrete.');
  }
}

function mapOrderInfo(raw: { id: string; status: string; tracking?: string | null }): SuperFreteOrderInfo {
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
  static async calculate(input: SuperFreteCalculateInput): Promise<SuperFreteQuoteOption[]> {
    if (isMocked()) return MOCKED_OPTIONS;

    assertValidInput(input);
    const key = token(); // throws InfrastructureError — must not be caught below as a network failure
    const { name, email } = await platformIdentity();
    const base = await apiBase();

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
    } catch {
      throw new ExternalServiceError('Falha ao contatar a SuperFrete.');
    }

    if (!res.ok) {
      throw new ExternalServiceError('Falha ao consultar frete na SuperFrete.');
    }

    let options: RawCalculatorOption[];
    try {
      options = await res.json();
    } catch {
      throw new ExternalServiceError('Resposta inválida da SuperFrete.');
    }

    if (!Array.isArray(options)) {
      throw new ExternalServiceError('Resposta inválida da SuperFrete.');
    }

    return options.filter((option) => !option.error).map(toQuoteOption);
  }

  /** Adds an order to the SuperFrete cart (`pending`) via `POST /cart` — see design D2/D3. */
  static async createCart(input: SuperFreteCreateCartInput): Promise<SuperFreteCartResult> {
    if (isMocked()) {
      return { orderId: `mock-cart-${crypto.randomUUID()}`, price: 12.5, raw: { mock: true } };
    }

    assertValidCreateCartInput(input);
    const config = await getStoreConfig();

    const raw = (await callApi('POST', '/cart', {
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
    })) as { id: string; price: string | number };

    return { orderId: raw.id, price: toNumberOrNull(raw.price) ?? 0, raw };
  }

  /** Pays for cart orders from the prepaid wallet via `POST /checkout` — see design D2/D3. */
  static async checkout(orderIds: string[]): Promise<SuperFreteCheckoutResult[]> {
    if (isMocked()) {
      return orderIds.map((orderId) => ({
        orderId,
        trackingCode: MOCKED_TRACKING_CODE,
        trackingUrl: `https://superfrete.com/rastreio/${MOCKED_TRACKING_CODE}`,
        labelUrl: null,
        price: 12.5,
        raw: { mock: true },
      }));
    }

    requireNonEmptyIds(orderIds, 'É necessário informar ao menos um pedido para o checkout.');

    const raw = (await callApi('POST', '/checkout', { orders: orderIds })) as {
      purchase?: { orders?: Array<{ id: string; tracking?: string | null; price?: string | number | null }> };
    };
    const orders = raw.purchase?.orders ?? [];

    return orders.map((o) => ({
      orderId: o.id,
      trackingCode: o.tracking ?? null,
      trackingUrl: o.tracking ? `https://superfrete.com/rastreio/${o.tracking}` : null,
      labelUrl: null,
      price: toNumberOrNull(o.price),
      raw: o,
    }));
  }

  /** Generates the shipping label PDF for already-purchased orders via `POST /tag/print` — see design D2/D3. */
  static async printTag(orderIds: string[]): Promise<SuperFretePrintResult> {
    if (isMocked()) {
      return { url: MOCKED_LABEL_URL, raw: { mock: true } };
    }

    requireNonEmptyIds(orderIds, 'É necessário informar ao menos um pedido para imprimir a etiqueta.');

    const raw = (await callApi('POST', '/tag/print', { orders: orderIds })) as { url: string };
    return { url: raw.url, raw };
  }

  /** Reads a single cart/posted order's current status via `GET /order/info/:id` — see design D2. */
  static async getOrderInfo(id: string): Promise<SuperFreteOrderInfo> {
    if (isMocked()) {
      return { id, status: 'posted', trackingCode: MOCKED_TRACKING_CODE, raw: { mock: true } };
    }

    requireNonEmptyString(id, 'Identificador do pedido é obrigatório.');

    const raw = (await callApi('GET', `/order/info/${encodeURIComponent(id)}`)) as {
      id: string;
      status: string;
      tracking?: string | null;
    };
    return mapOrderInfo(raw);
  }

  /** Lists orders via `GET /orders`, optionally filtered by `status` and paginated — see design D2. */
  static async listOrders(params: SuperFreteListOrdersParams): Promise<SuperFreteOrderInfo[]> {
    if (isMocked()) return [];

    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.page !== undefined) query.set('page', String(params.page));
    const qs = query.toString();

    const raw = (await callApi('GET', `/orders${qs ? `?${qs}` : ''}`)) as {
      data?: Array<{ id: string; status: string; tracking?: string | null }>;
    };
    return (raw.data ?? []).map(mapOrderInfo);
  }

  /** Cancels a not-yet-posted order via `POST /order/cancel` — see design D2/D3. */
  static async cancelOrder(id: string, description: string): Promise<SuperFreteCancelResult> {
    if (isMocked()) {
      return { ok: true, raw: { mock: true } };
    }

    requireNonEmptyString(id, 'Identificador do pedido é obrigatório.');
    requireNonEmptyString(description, 'Motivo do cancelamento é obrigatório.');

    const raw = await callApi('POST', '/order/cancel', { order: { id }, description });
    return { ok: true, raw };
  }

  /** Reads the prepaid wallet balance and concurrent-label headroom via `GET /user` — see design D2/D3. */
  static async getUser(): Promise<SuperFreteUser> {
    if (isMocked()) {
      return { balance: 999.99, limits: { shipmentsAvailable: 5 } };
    }

    const raw = (await callApi('GET', '/user')) as {
      balance: string | number;
      limits?: { shipments_available?: number };
    };
    return {
      balance: toNumberOrNull(raw.balance) ?? 0,
      limits: { shipmentsAvailable: raw.limits?.shipments_available ?? 0 },
    };
  }

  /** Registers this store's tracking-webhook URL with SuperFrete — a one-time operator step (see `DEVENVIRONMENT.md`). */
  static async registerWebhook(url: string, events: string[]): Promise<SuperFreteWebhookResult> {
    if (isMocked()) {
      return { ok: true, raw: { mock: true } };
    }

    if (!/^https:\/\//.test(url)) {
      throw new ValidationError('URL do webhook deve usar HTTPS.');
    }
    if (events.length === 0) {
      throw new ValidationError('É necessário informar ao menos um evento.');
    }

    const raw = await callApi('POST', '/webhook', { url, events });
    return { ok: true, raw };
  }
}
