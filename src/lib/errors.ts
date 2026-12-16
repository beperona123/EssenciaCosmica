import { logError } from './log';

// Copy genérica para falhas 5xx sem userMessage próprio e exceções não tipadas
export const GENERIC_USER_MESSAGES: Record<string, string> = {
  EXTERNAL_SERVICE_ERROR: 'Não foi possível concluir agora. Tente novamente em instantes.',
  INFRASTRUCTURE_ERROR: 'Não foi possível concluir agora. Tente novamente em instantes.',
  SERVICE_UNAVAILABLE: 'Serviço temporariamente indisponível. Tente novamente.',
  INTERNAL_SERVER_ERROR: 'Erro interno no servidor.',
};

export const MAX_PROVIDER_BODY_CHARS = 2000;

export type ProviderFailureContext = {
  provider: string;
  operation: string;
  status?: number;
  body?: string;
  cause?: unknown;
};

export type ServerErrorOptions = {
  userMessage?: string;
  code?: string;
  cause?: unknown;
  provider?: ProviderFailureContext;
};

/**
 * Erro base da aplicação: `message` vai para o log do servidor e `userMessage` é o único texto exposto ao cliente.
 * Erros 4xx herdam `message` como `userMessage`; erros 5xx caem em `GENERIC_USER_MESSAGES` salvo override explícito.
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

export class ValidationError extends ApplicationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class AuthenticationError extends ApplicationError {
  // Motivo interno apenas para log em recusas de webhook/cron, nunca lido por toClientError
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

export type AuthenticationLogReason = 'secret-mismatch' | 'signature-mismatch' | 'cron-secret-mismatch';

export class AuthorizationError extends ApplicationError {
  constructor(message: string = 'Acesso Negado', code: string = 'AUTHORIZATION_ERROR') {
    super(message, code, 403);
  }
}

export class NotFoundError extends ApplicationError {
  constructor(message: string = 'Recurso não encontrado') {
    super(message, 'NOT_FOUND', 404);
  }
}

export class ConflictError extends ApplicationError {
  constructor(message: string, code: string = 'CONFLICT_ERROR') {
    super(message, code, 409);
  }
}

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

export class InputLimitExceededError extends ApplicationError {
  constructor(message: string) {
    super(message, 'INPUT_LIMIT_EXCEEDED', 422);
  }
}

export class RequestTooLargeError extends ApplicationError {
  constructor() {
    super(
      'A requisição é grande demais. Reduza o conteúdo e tente novamente.',
      'REQUEST_TOO_LARGE',
      413,
    );
  }
}

// Details expõe apenas orderId, total e payBy para o checkout oferecer pagamento ou cancelamento do pedido pendente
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

// Details carrega a cotação atualizada quando o preço mudou entre a tela e o submit para nova confirmação
export class PriceChangedError extends ApplicationError {
  constructor(quote: unknown) {
    super('O preço mudou. Confira o novo total antes de pagar.', 'PRICE_CHANGED', 409, { quote });
  }
}

export class RateLimitError extends ApplicationError {
  constructor(message: string = 'Muitas requisições. Tente novamente mais tarde.') {
    super(message, 'TOO_MANY_REQUESTS', 429);
  }
}

// Falha 502 em provedor externo; message e provider ficam só no log redigido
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
      // Tenta json() quando text() falha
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

// 500 por configuração ausente ou inválida (fail-closed); message pode citar variáveis porque nunca vai ao cliente
export class InfrastructureError extends ApplicationError {
  constructor(message: string = 'Erro de configuração do servidor.', options: ServerErrorOptions = {}) {
    super(message, options.code ?? 'INFRASTRUCTURE_ERROR', 500, undefined, options);
  }
}

// 503 por dependência indisponível (ex.: Redis de reservas), distinto de InfrastructureError (500 de configuração)
export class ServiceUnavailableError extends ApplicationError {
  constructor(message: string = 'Serviço temporariamente indisponível. Tente novamente.', options: ServerErrorOptions = {}) {
    super(message, options.code ?? 'SERVICE_UNAVAILABLE', 503, undefined, options);
  }
}

// Permite à rota definir copy segura por audiência (loja vs admin) em falhas 5xx sem userMessage próprio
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

// Converte qualquer erro no payload público compartilhado por apiHandler e toActionError, restringindo details a erros permitidos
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

export function logServerError(prefix: string, where: string, error: unknown): void {
  const code = error instanceof ApplicationError ? error.code : 'INTERNAL_SERVER_ERROR';
  const message = error instanceof Error ? error.message : String(error);
  logError(prefix, `${where} ${code}: ${message}`, error);
}

