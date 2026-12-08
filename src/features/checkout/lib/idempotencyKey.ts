/**
 * Generates a RFC 4122 UUID v4 suitable for `Idempotency-Key` headers.
 */
export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface AttemptKeyStore {
  /** Returns the current key if `fingerprint` matches, or generates a new UUID v4 when it changes. */
  getKey(fingerprint: string): string;
  /** Clears the stored key after an attempt succeeds so the next attempt gets a fresh key. */
  reset(): void;
}

/**
 * Holds one `Idempotency-Key` per checkout submission attempt:
 * - retries of the same payload reuse the same key;
 * - any change to cart, address, shipping or confirmed total rotates to a new key;
 * - `reset()` clears the key once the order is placed.
 */
export function createAttemptKeyStore(): AttemptKeyStore {
  let current: { fingerprint: string; key: string } | null = null;
  return {
    getKey(fingerprint: string): string {
      if (current && current.fingerprint === fingerprint) {
        return current.key;
      }
      const key = generateIdempotencyKey();
      current = { fingerprint, key };
      return key;
    },
    reset(): void {
      current = null;
    },
  };
}
