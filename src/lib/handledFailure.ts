import { ApplicationError, logServerError } from './errors';
import { logWarnSafe } from './log';
import { isReportable, reportError } from './monitoring/reportError';

/**
 * Registra falhas convertidas em resultado pelo chamador: erros inesperados geram log redigido + report ao tracker, e 4xx esperados geram apenas warning.
 * Nunca lança nem aguarda rede para não alterar o resultado do fluxo chamador.
 */
export function recordHandledFailure(prefix: string, where: string, error: unknown): void {
  try {
    if (isReportable(error)) {
      try {
        logServerError(prefix, where, error);
      } catch {
        // Não lança para garantir que o reportError abaixo ainda execute
        logWarnSafe(prefix, 'failed to write a handled failure');
      }
      reportError(error, { surface: 'service', where: `${prefix} ${where}` });
      return;
    }
    const code = error instanceof ApplicationError ? error.code : 'ERROR';
    const message = error instanceof Error ? error.message : String(error);
    logWarnSafe(prefix, `${where} ${code}: ${message}`);
  } catch {
    // Falha de log não pode alterar o retorno do chamador
  }
}
