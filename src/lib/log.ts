import { redact, serializeError } from './redact';

export function logWarn(prefix: string, message: string): void {
  console.warn(`[${prefix}] ${redact(message)}`);
}

/**
 * Variante de `logWarn` que nunca lança, para caminhos de erro ou webhooks onde falha de log não pode alterar a resposta.
 * Em falha de escrita/redação, emite apenas uma linha constante no stderr para evitar vazar o dado que quebrou o log.
 */
export function logWarnSafe(prefix: string, message: string): void {
  try {
    logWarn(prefix, message);
  } catch {
    try {
      console.error('[Log] failed to write a warning');
    } catch {
      // Sem destino disponível para log; preserva a resposta do chamador
    }
  }
}

export function logError(prefix: string, message: string, error?: unknown): void {
  const redactedMessage = redact(message);
  const header = `[${prefix}] ${redactedMessage}`;
  if (error !== undefined) {
    const serialized = serializeError(error);
    console.error(header, serialized);
  } else {
    console.error(header);
  }
}
