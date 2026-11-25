import { AMBIGUOUS_CHECKOUT_STATUSES } from './ambiguousStatuses';
import { ConflictError, ExternalServiceError, ValidationError } from './errors';

/**
 * Fixed pt-BR sentences an admin may read when a step failed (`audit-error-observability` D1/D2). None
 * interpolates error data: the provider's text, the exception message and the status stay in the log.
 */
export const ADMIN_FAILURE_SENTENCES = {
  refusedAccess:
    'A SuperFrete recusou o acesso da loja. Avise quem cuida do sistema; o detalhe técnico foi registrado.',
  refusedRequest:
    'A SuperFrete recusou o pedido. Confira os dados do pedido e da nota fiscal e tente de novo; se repetir, avise quem cuida do sistema.',
  // A payment may be pending: never tell the admin to simply try again.
  unreachable:
    'A SuperFrete não respondeu. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.',
  // The failure came after the payment may have been sent, and not from SuperFrete: do not blame it.
  unconfirmed:
    'Não foi possível confirmar o envio. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.',
  generic:
    'Não foi possível concluir. Tente de novo; se repetir, avise quem cuida do sistema. O detalhe técnico foi registrado.',
} as const;

/**
 * What the admin is told about `error`. A `ValidationError`/`ConflictError` carries our own authored copy
 * (checked: none reachable from dispatch interpolates provider text), so its message passes; everything else
 * maps to a constant by provider status.
 */
export function adminFailureText(error: unknown): string {
  if (error instanceof ValidationError || error instanceof ConflictError) {
    return error.message;
  }
  if (error instanceof ExternalServiceError) {
    const status = error.provider?.status;
    if (status === 401 || status === 403) return ADMIN_FAILURE_SENTENCES.refusedAccess;
    if (status !== undefined && (AMBIGUOUS_CHECKOUT_STATUSES.has(status) || status === 429)) return ADMIN_FAILURE_SENTENCES.unreachable;
    if (status !== undefined && status >= 400 && status < 500) return ADMIN_FAILURE_SENTENCES.refusedRequest;
    return ADMIN_FAILURE_SENTENCES.unreachable;
  }
  return ADMIN_FAILURE_SENTENCES.generic;
}
