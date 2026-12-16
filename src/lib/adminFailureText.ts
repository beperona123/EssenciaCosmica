import { AMBIGUOUS_CHECKOUT_STATUSES } from './ambiguousStatuses';
import { ConflictError, ExternalServiceError, ValidationError } from './errors';

// Mensagens fixas exibidas ao admin sem interpolar texto do provedor nem exceções (detalhes ficam no log)
export const ADMIN_FAILURE_SENTENCES = {
  refusedAccess:
    'A SuperFrete recusou o acesso da loja. Avise quem cuida do sistema; o detalhe técnico foi registrado.',
  refusedRequest:
    'A SuperFrete recusou o pedido. Confira os dados do pedido e da nota fiscal e tente de novo; se repetir, avise quem cuida do sistema.',
  // Pagamento pode estar pendente, então evita orientar retentativa imediata
  unreachable:
    'A SuperFrete não respondeu. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.',
  // Falha ocorreu após possível envio do pagamento fora da SuperFrete, sem atribuir culpa ao provedor
  unconfirmed:
    'Não foi possível confirmar o envio. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.',
  generic:
    'Não foi possível concluir. Tente de novo; se repetir, avise quem cuida do sistema. O detalhe técnico foi registrado.',
} as const;

// ValidationError e ConflictError já carregam copy interna segura; demais erros viram mensagens fixas por status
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
