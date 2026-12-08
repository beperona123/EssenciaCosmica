import { createAttemptKeyStore } from './idempotencyKey';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('createAttemptKeyStore', () => {
  it('generates a UUID v4 and reuses it across retries with the same body fingerprint', () => {
    const store = createAttemptKeyStore();
    const first = store.getKey('{"addressId":"a1","total":100}');
    const retry = store.getKey('{"addressId":"a1","total":100}');

    expect(first).toMatch(UUID_REGEX);
    expect(retry).toBe(first);
  });

  it('generates a new key when the body fingerprint changes', () => {
    const store = createAttemptKeyStore();
    const first = store.getKey('{"addressId":"a1","total":100}');
    const changed = store.getKey('{"addressId":"a1","total":120}');

    expect(changed).toMatch(UUID_REGEX);
    expect(changed).not.toBe(first);
  });

  it('generates a fresh key after reset() (after a successful attempt)', () => {
    const store = createAttemptKeyStore();
    const first = store.getKey('{"addressId":"a1","total":100}');
    store.reset();
    const next = store.getKey('{"addressId":"a1","total":100}');

    expect(next).toMatch(UUID_REGEX);
    expect(next).not.toBe(first);
  });
});
