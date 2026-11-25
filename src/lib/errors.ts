import { logError } from './log';

/**
 * Generic pt-BR copy a client sees for a server-side failure that declares no
 * `userMessage` of its own, keyed by `code` (`user-safe-error-messages` D1).
 * `INTERNAL_SERVER_ERROR` also covers untyped throws and unknown codes.
 */
export const GENERIC_USER_MESSAGES: Record<string, string> = {
  EXTERNAL_SERVICE_ERROR: 'Não foi possível concluir agora. Tente novamente em instantes.',
  INFRASTRUCTURE_ERROR: 'Não foi possível concluir agora. Tente novamente em instantes.',
  SERVICE_UNAVAILABLE: 'Serviço temporariamente indisponível. Tente novamente.',
  INTERNAL_SERVER_ERROR: 'Erro interno no servidor.',
};

export const MAX_PROVIDER_BODY_CHARS = 2000;

/**
 * Structured diagnostic context captured on an `ExternalServiceError`
 * (`provider-failure-diagnostics` D1). Logged server-side after `redact()`,
 * never sent to the client.
 */
export type ProviderFailureContext = {
  provider: string;
  operation: string;
  status?: number;
  body?: string;
  cause?: unknown;
};

/** Options for a server-side failure: safe client copy, a more specific code, the underlying cause, or provider diagnostics. */
export type ServerErrorOptions = {
  userMessage?: string;
  code?: string;
  cause?: unknown;
  provider?: ProviderFailureContext;
};

/**
 * Base Application Error. `message` is for the server log; `userMessage` is
 * the only text a client may see. A client error (4xx) is written for the
 * user, so its `userMessage` defaults to `message`; a server-side failure
 * (5xx) has none unless it declares one, and gets generic copy instead.
 */
export class ApplicationError extends Error {
  public userMessage?: string;

  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public details?: Record<string, unknown>,
    options: { userMessage?: string; cause?: unknown } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = this.constructor.name;
    this.userMessage = options.userMessage ?? (statusCode < 500 ? message : undefined);
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * 400 - Validation Error (Zod or payload issues)
 */
export class ValidationError extends ApplicationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

/**
 * 401 - Authentication Error (Invalid password, unverified OTP). `code` names
 * the specific failure (`OTP_EXPIRED`, …) for clients that branch on it.
 */
export class AuthenticationError extends ApplicationError {
  /**
   * Log-only reason for a refused webhook or cron call (`fix-webhook-ignore-logging`). It tells the owner
   * which check failed without changing what the caller sees: `toClientError` never reads it, and the
   * refused-call log writes it instead of `message`.
   */
  public readonly logReason?: AuthenticationLogReason;

  constructor(
    message: string = 'Autenticação falhou',
    code: string = 'AUTHENTICATION_ERROR',
    logReason?: AuthenticationLogReason,
  ) {
    super(message, code, 401);
    this.logReason = logReason;
  }
}

/** The fixed, non-secret reasons an `AuthenticationError` may carry for the log only. */
export type AuthenticationLogReason = 'secret-mismatch' | 'signature-mismatch' | 'cron-secret-mismatch';

/**
 * 403 - Authorization Error (Forbidden role/access, stale flow token)
 */
export class AuthorizationError extends ApplicationError {
  constructor(message: string = 'Acesso Negado', code: string = 'AUTHORIZATION_ERROR') {
    super(message, code, 403);
  }
}

/**
 * 404 - Not Found Error
 */
export class NotFoundError extends ApplicationError {
  constructor(message: string = 'Recurso não encontrado') {
    super(message, 'NOT_FOUND', 404);
  }
}

/**
 * 409 - Conflict Error (Duplicate emails, database constraints)
 */
export class ConflictError extends ApplicationError {
  constructor(message: string, code: string = 'CONFLICT_ERROR') {
    super(message, code, 409);
  }
}

/**
 * 422 - More units of one product than the per-product ceiling allows
 * (`fix-cart-reservation-hoarding`). Nothing was written.
 */
export class ProductLimitExceededError extends ApplicationError {
  constructor(maxPerProduct: number) {
    super(
      `O limite é de ${maxPerProduct} unidades por produto em cada pedido. Ajuste a quantidade e tente novamente.`,
      'PRODUCT_LIMIT_EXCEEDED',
      422,
      { maxPerProduct },
    );
  }
}

/**
 * 422 - A checkout input is over its bound (too many lines or coupon codes, a coupon code too long;
 * `fix-api-abuse-limits`). Refused before any database or carrier call.
 */
export class InputLimitExceededError extends ApplicationError {
  constructor(message: string) {
    super(message, 'INPUT_LIMIT_EXCEEDED', 422);
  }
}

/**
 * 413 - A JSON request body is over the size cap (`fix-api-abuse-limits`). Refused before it is parsed.
 */
export class RequestTooLargeError extends ApplicationError {
  constructor() {
    super(
      'A requisição é grande demais. Reduza o conteúdo e tente novamente.',
      'REQUEST_TOO_LARGE',
      413,
    );
  }
}

/**
 * 409 - The buyer already has an order awaiting payment (one per account,
 * `fix-one-pending-order-and-buyer-cancel`). Nothing was written; `details`
 * names that order so the checkout can offer to pay or cancel it. Only these
 * three fields ever reach the client.
 */
export class PendingOrderExistsError extends ApplicationError {
  constructor(pending: { orderId: string; total: number; payBy: string | null }) {
    super(
      'Você já tem um pedido aguardando pagamento. Pague ou cancele esse pedido para fazer outro.',
      'PENDING_ORDER_EXISTS',
      409,
      { orderId: pending.orderId, total: pending.total, payBy: pending.payBy },
    );
  }
}

/**
 * 409 - The total the buyer confirmed is not what the server now computes
 * (e.g. a batch moved from pre-sale to active price). Nothing was written;
 * `details.quote` carries the refreshed quote so the checkout can show it for
 * a new confirmation (`fix-cart-reprices-after-batch-launch`).
 */
export class PriceChangedError extends ApplicationError {
  constructor(quote: unknown) {
    super('O preço mudou. Confira o novo total antes de pagar.', 'PRICE_CHANGED', 409, { quote });
  }
}

/**
 * 429 - Rate Limit Error (Too many attempts)
 */
export class RateLimitError extends ApplicationError {
  constructor(message: string = 'Muitas requisições. Tente novamente mais tarde.') {
    super(message, 'TOO_MANY_REQUESTS', 429);
  }
}

/**
 * 502 - External Service Error (Brevo, AbacatePay, SuperFrete, …). `message`
 * and `provider` may carry provider detail: they are logged, never sent.
 */
export class ExternalServiceError extends ApplicationError {
  public provider?: ProviderFailureContext;

  constructor(message: string = 'Serviço externo indisponível', options: ServerErrorOptions = {}) {
    const cause = options.cause ?? options.provider?.cause;
    super(message, options.code ?? 'EXTERNAL_SERVICE_ERROR', 502, undefined, {
      ...options,
      cause,
    });
    if (options.provider !== undefined) {
      this.provider = {
        ...options.provider,
        ...(options.provider.body !== undefined
          ? { body: options.provider.body.slice(0, MAX_PROVIDER_BODY_CHARS) }
          : {}),
      };
    }
  }
}

export type ProviderResponseLike = {
  ok?: boolean;
  status?: number;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
};

export type ProviderFailureOptions = Omit<ServerErrorOptions, 'provider'> & {
  message?: string;
  body?: string;
};

function isProviderResponseLike(value: unknown): value is ProviderResponseLike {
  if (typeof value !== 'object' || value === null || value instanceof Error) {
    return false;
  }
  const candidate = value as { ok?: unknown; status?: unknown };
  return typeof candidate.status === 'number' || typeof candidate.ok === 'boolean';
}

async function readResponseExcerpt(res: ProviderResponseLike, preReadBody?: string): Promise<string> {
  if (preReadBody !== undefined) {
    return preReadBody.slice(0, MAX_PROVIDER_BODY_CHARS);
  }
  if (typeof res.text === 'function') {
    try {
      const raw = await res.text();
      return raw.slice(0, MAX_PROVIDER_BODY_CHARS);
    } catch {
      // Fall through to json() if text() fails
    }
  }
  if (typeof res.json === 'function') {
    try {
      const parsed = await res.json();
      const raw = typeof parsed === 'string' ? parsed : JSON.stringify(parsed ?? '');
      return raw.slice(0, MAX_PROVIDER_BODY_CHARS);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Builds an `ExternalServiceError` with structured `provider` context from
 * either a non-OK HTTP response or a thrown network/SDK error
 * (`provider-failure-diagnostics` D2).
 */
export async function providerFailure(
  provider: string,
  operation: string,
  resOrError: ProviderResponseLike | unknown,
  options: ProviderFailureOptions = {}
): Promise<ExternalServiceError> {
  if (isProviderResponseLike(resOrError)) {
    const body = await readResponseExcerpt(resOrError, options.body);
    const context: ProviderFailureContext = {
      provider,
      operation,
      ...(typeof resOrError.status === 'number' ? { status: resOrError.status } : {}),
      body,
      ...(options.cause !== undefined ? { cause: options.cause } : {}),
    };
    const message = options.message ?? `${provider}.${operation} HTTP ${resOrError.status ?? 'error'}`;
    return new ExternalServiceError(message, {
      userMessage: options.userMessage,
      code: options.code,
      cause: options.cause,
      provider: context,
    });
  }

  const cause = options.cause ?? resOrError;
  const context: ProviderFailureContext = {
    provider,
    operation,
    ...(cause !== undefined ? { cause } : {}),
  };
  const message = options.message ?? `${provider}.${operation} failed`;
  return new ExternalServiceError(message, {
    userMessage: options.userMessage,
    code: options.code,
    cause,
    provider: context,
  });
}

/**
 * 500 - Infrastructure Error (missing/invalid required configuration, e.g. an
 * unset signing secret). Fails closed rather than falling through to the
 * generic unhandled-exception branch, so misconfiguration is a deliberate,
 * logged 500 rather than an accident. `message` may name settings: it is
 * logged, never sent.
 */
export class InfrastructureError extends ApplicationError {
  constructor(message: string = 'Erro de configuração do servidor.', options: ServerErrorOptions = {}) {
    super(message, options.code ?? 'INFRASTRUCTURE_ERROR', 500, undefined, options);
  }
}

/**
 * 503 - Service Unavailable. A backing store the request needs (e.g. the Redis
 * reservation store) could not be reached. Distinct from `InfrastructureError`
 * (500, misconfiguration): the deployment is correct but a dependency is down,
 * and the caller should retry. Reservation writes fail closed on this rather
 * than granting unverified stock.
 */
export class ServiceUnavailableError extends ApplicationError {
  constructor(message: string = 'Serviço temporariamente indisponível. Tente novamente.', options: ServerErrorOptions = {}) {
    super(message, options.code ?? 'SERVICE_UNAVAILABLE', 503, undefined, options);
  }
}

/**
 * Gives a server-side failure from `promise` the user-facing message its
 * route's audience should see, keyed by `code` — e.g. supplier-free copy on a
 * storefront route, a provider-naming message on an admin one. A service
 * shared by both audiences doesn't guess its caller; the route decides
 * (`user-safe-error-messages` D5). Client errors and failures that already
 * declare a `userMessage` pass through untouched.
 */
export async function withUserMessages<T>(promise: Promise<T>, byCode: Partial<Record<string, string>>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApplicationError && error.statusCode >= 500 && error.userMessage === undefined) {
      error.userMessage = byCode[error.code];
    }
    throw error;
  }
}

export type ClientErrorBody = { error: string; code: string; details?: Record<string, unknown> };

/**
 * What a client may be told about `error`: its user-facing message (or the
 * generic copy for its code), its `code`, and `details` for validation
 * failures only. The single rule `apiHandler` and `toActionError` share.
 */
export function toClientError(error: unknown): { status: number; body: ClientErrorBody; isServerSide: boolean } {
  if (!(error instanceof ApplicationError)) {
    return {
      status: 500,
      body: { error: GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR, code: 'INTERNAL_SERVER_ERROR' },
      isServerSide: true,
    };
  }
  const message =
    error.userMessage ?? GENERIC_USER_MESSAGES[error.code] ?? GENERIC_USER_MESSAGES.INTERNAL_SERVER_ERROR;
  const body: ClientErrorBody = { error: message, code: error.code };
  if (
    (error instanceof ValidationError || error instanceof PriceChangedError || error instanceof PendingOrderExistsError) &&
    error.details !== undefined
  ) {
    body.details = error.details;
  }
  return { status: error.statusCode, body, isServerSide: error.statusCode >= 500 };
}

/**
 * Logs a server-side failure before its sanitized response leaves: where it
 * happened, its code and internal message, redacted provider context (when
 * present), through `logError` (`log-hygiene` D2).
 */
export function logServerError(prefix: string, where: string, error: unknown): void {
  const code = error instanceof ApplicationError ? error.code : 'INTERNAL_SERVER_ERROR';
  const message = error instanceof Error ? error.message : String(error);
  logError(prefix, `${where} ${code}: ${message}`, error);
}

