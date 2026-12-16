/**
 * Throttle em memória (1 linha por chave por janela) para logs disparáveis por chamadores não autenticados.
 * Limita o mapa a `maxKeys` usando uma chave compartilhada de overflow e evita round-trip no Redis por réplica.
 */

const MAX_KEY_LENGTH = 200;
const OVERFLOW_KEY = '\u0000overflow';

export type ThrottleVerdict = { emit: false } | { emit: true; suppressed: number };

interface Entry {
  windowStart: number;
  suppressed: number;
}

export interface LogThrottle {
  admit(key: string, now?: number): ThrottleVerdict;
  size(): number;
  reset(): void;
}

export function createLogThrottle({ windowMs, maxKeys }: { windowMs: number; maxKeys: number }): LogThrottle {
  const entries = new Map<string, Entry>();
  // Acumula contagens suprimidas de entradas expiradas/descartadas para reportar na próxima linha emitida
  let carried = 0;

  const isExpired = (entry: Entry, now: number) => now < entry.windowStart || now - entry.windowStart >= windowMs;

  function purgeExpired(now: number): void {
    for (const [key, entry] of entries) {
      if (!isExpired(entry, now)) continue;
      carried += entry.suppressed;
      entries.delete(key);
    }
  }

  return {
    admit(rawKey, now = Date.now()) {
      let key = rawKey.slice(0, MAX_KEY_LENGTH);
      let entry = entries.get(key);
      // Reserva um slot para OVERFLOW_KEY garantindo que o mapa nunca ultrapasse maxKeys
      if (!entry && entries.size >= maxKeys - 1) {
        purgeExpired(now);
        if (entries.size >= maxKeys - 1) {
          key = OVERFLOW_KEY;
          entry = entries.get(key);
        }
      }
      if (!entry || isExpired(entry, now)) {
        const suppressed = (entry?.suppressed ?? 0) + carried;
        carried = 0;
        entries.set(key, { windowStart: now, suppressed: 0 });
        return { emit: true, suppressed };
      }
      entry.suppressed += 1;
      return { emit: false };
    },
    size: () => entries.size,
    reset: () => {
      entries.clear();
      carried = 0;
    },
  };
}
