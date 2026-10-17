/**
 * `admin-access-hardening` — `requireAdmin` enforces the admin IP allowlist
 * ahead of the token/role check, in every environment (no `NODE_ENV`-based
 * bypass returning a synthetic admin identity).
 */

const verifyAccessToken = jest.fn();
jest.mock('@/lib/auth/jwt', () => ({
  verifyAccessToken: (...args: unknown[]) => verifyAccessToken(...args),
}));

import { requireAdmin } from './adminGuard';
import { AuthorizationError } from './errors';

const ALLOWED_IP = '1.2.3.4';
const DISALLOWED_IP = '9.9.9.9';

function makeRequest(cookies: Record<string, string> = {}, ip: string = ALLOWED_IP) {
  return {
    cookies: { get: (name: string) => (cookies[name] ? { value: cookies[name] } : undefined) },
    headers: { get: (name: string) => (name === 'x-forwarded-for' ? ip : '') },
  } as unknown as Parameters<typeof requireAdmin>[0];
}

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_ALLOWLIST = process.env.ADMIN_IP_ALLOWLIST;

beforeEach(() => {
  verifyAccessToken.mockReset();
  process.env.ADMIN_IP_ALLOWLIST = ALLOWED_IP;
});

afterAll(() => {
  (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_NODE_ENV ?? 'test';
  if (ORIGINAL_ALLOWLIST === undefined) {
    delete process.env.ADMIN_IP_ALLOWLIST;
  } else {
    process.env.ADMIN_IP_ALLOWLIST = ORIGINAL_ALLOWLIST;
  }
});

describe('requireAdmin', () => {
  it('throws AuthorizationError for a disallowed IP even with a valid admin token', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, DISALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('proceeds to the existing token/role checks for an allowed IP', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    const result = await requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP));
    expect(result).toEqual({ userId: 'u1' });
    expect(verifyAccessToken).toHaveBeenCalledWith('t', { audience: 'admin' });
  });

  it('rejects a storefront accessToken cookie (only adminAccessToken is accepted)', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    await expect(requireAdmin(makeRequest({ accessToken: 't' }, ALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects a storefront-audience token placed in adminAccessToken', async () => {
    verifyAccessToken.mockResolvedValue(null);
    await expect(requireAdmin(makeRequest({ adminAccessToken: 'storefront-token' }, ALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
    expect(verifyAccessToken).toHaveBeenCalledWith('storefront-token', { audience: 'admin' });
  });

  it('throws for a missing token even when NODE_ENV=development (no synthetic admin identity)', async () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    await expect(requireAdmin(makeRequest({}, ALLOWED_IP))).rejects.toThrow(AuthorizationError);
  });

  it('throws for an invalid token even when NODE_ENV=development', async () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    verifyAccessToken.mockResolvedValue(null);
    await expect(requireAdmin(makeRequest({ adminAccessToken: 'bad' }, ALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
  });

  it('denies an allowed-otherwise admin request when ADMIN_IP_ALLOWLIST is unset', async () => {
    delete process.env.ADMIN_IP_ALLOWLIST;
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
  });
});
