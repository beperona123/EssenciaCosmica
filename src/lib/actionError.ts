import { logServerError, toClientError } from './errors';
import { reportError } from './monitoring/reportError';

// Converte erros de Server Action para o mesmo contrato seguro do apiHandler, logando e reportando falhas 5xx
export function toActionError(error: unknown, context: string): { error: string; code: string } {
  const { body, isServerSide } = toClientError(error);
  if (isServerSide) {
    logServerError('Action Error', context, error);
    reportError(error, { surface: 'action', where: context });
  }
  return { error: body.error, code: body.code };
}
