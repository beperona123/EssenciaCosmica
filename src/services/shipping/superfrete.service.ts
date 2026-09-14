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

/**
 * Thin client for SuperFrete's freight API — quote-only for now (the
 * fulfilment endpoints land in `superfrete-shipment-dispatch`). Mirrors
 * `AbacatePayService`'s shape: base URL + platform identity from
 * `StoreConfig`, Bearer token from `SUPERFRETE_TOKEN` (fail closed), network
 * errors wrapped as `ExternalServiceError`. See design.md D1.
 */
export class SuperFreteService {
  /** Quotes freight for a single package via `POST /calculator`. */
  static async calculate(input: SuperFreteCalculateInput): Promise<SuperFreteQuoteOption[]> {
    if (isMocked()) return MOCKED_OPTIONS;

    assertValidInput(input);
    const key = token(); // throws InfrastructureError — must not be caught below as a network failure
    const config = await getStoreConfig();
    const base = await apiBase();

    let res: Response;
    try {
      res = await fetch(`${base}/calculator`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'User-Agent': `${config.superFretePlatformName} (${config.superFreteContactEmail})`,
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
}
