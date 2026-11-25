import { AuthenticationError, InfrastructureError } from './errors';
import { requireCronAuth } from './cronAuth';

const SECRET = 'cron-secret-value-at-least-32-chars-long';
const original = process.env.CRON_SECRET;

/**
 * Only the headers matter to the guard. `path` documents what the caller sent: a `?secret=` in it is
 * ignored by design, so the request that carries the secret only there has no Authorization header.
 */
function req(_path = '/api/cron/x', headers: Record<string, string> = {}): { headers: Headers } {
  return { headers: new Headers(headers) };
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
});

afterAll(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

describe('requireCronAuth (fix-env-secret-hardening)', () => {
  it('accepts the secret in the Authorization: Bearer header', () => {
    expect(() => requireCronAuth(req('/api/cron/x', { authorization: `Bearer ${SECRET}` }))).not.toThrow();
  });

  it('a wrong bearer carries the log-only reason cron-secret-mismatch (fix-webhook-ignore-logging)', () => {
    let thrown: unknown;
    try {
      requireCronAuth(req('/api/cron/x', { authorization: 'Bearer wrong' }));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AuthenticationError);
    expect((thrown as AuthenticationError).logReason).toBe('cron-secret-mismatch');
  });

  it('rejects the secret when it only travels in the query string', () => {
    expect(() => requireCronAuth(req(`/api/cron/x?secret=${SECRET}`))).toThrow(AuthenticationError);
  });

  it('rejects a wrong header even when the query string carries the right secret', () => {
    expect(() =>
      requireCronAuth(req(`/api/cron/x?secret=${SECRET}`, { authorization: 'Bearer not-the-secret' })),
    ).toThrow(AuthenticationError);
  });

  it.each([
    ['no credential', {}],
    ['a wrong Bearer token', { authorization: 'Bearer nope' }],
    ['a Bearer token of the same length', { authorization: `Bearer ${'x'.repeat(SECRET.length)}` }],
    ['a non-Bearer scheme', { authorization: `Basic ${SECRET}` }],
    ['an empty Bearer token', { authorization: 'Bearer ' }],
  ])('rejects %s', (_label, headers) => {
    expect(() => requireCronAuth(req('/api/cron/x', headers))).toThrow(AuthenticationError);
  });

  it('fails as an infrastructure error when CRON_SECRET is not configured, whatever the request carries', () => {
    delete process.env.CRON_SECRET;
    expect(() => requireCronAuth(req('/api/cron/x', { authorization: 'Bearer anything' }))).toThrow(InfrastructureError);
  });
});
