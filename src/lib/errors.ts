/**
 * Base Application Error
 */
export class ApplicationError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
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
 * 401 - Authentication Error (Invalid password, unverified OTP)
 */
export class AuthenticationError extends ApplicationError {
  constructor(message: string = 'Autenticação falhou') {
    super(message, 'AUTHENTICATION_ERROR', 401);
  }
}

/**
 * 403 - Authorization Error (Forbidden role/access)
 */
export class AuthorizationError extends ApplicationError {
  constructor(message: string = 'Acesso Negado') {
    super(message, 'AUTHORIZATION_ERROR', 403);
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
 * 429 - Rate Limit Error (Too many attempts)
 */
export class RateLimitError extends ApplicationError {
  constructor(message: string = 'Muitas requisições. Tente novamente mais tarde.') {
    super(message, 'TOO_MANY_REQUESTS', 429);
  }
}

/**
 * 502/503 - External Service Error (Brevo, Stripe, etc)
 */
export class ExternalServiceError extends ApplicationError {
  constructor(message: string = 'Serviço externo indisponível') {
    super(message, 'EXTERNAL_SERVICE_ERROR', 502);
  }
}

/**
 * 500 - Infrastructure Error (missing/invalid required configuration, e.g. an
 * unset signing secret). Fails closed rather than falling through to the
 * generic unhandled-exception branch, so misconfiguration is a deliberate,
 * logged 500 rather than an accident.
 */
export class InfrastructureError extends ApplicationError {
  constructor(message: string = 'Erro de configuração do servidor.') {
    super(message, 'INFRASTRUCTURE_ERROR', 500);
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
  constructor(message: string = 'Serviço temporariamente indisponível. Tente novamente.') {
    super(message, 'SERVICE_UNAVAILABLE', 503);
  }
}
