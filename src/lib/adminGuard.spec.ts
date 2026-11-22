/**
 * `admin-access-hardening` — `requireAdmin` enforces the admin IP allowlist
 * ahead of the token/role check, in every environment (no `NODE_ENV`-based
 * bypass returning a synthetic admin identity).
 */

const verifyAccessToken = jest.fn();
jest.mock('@/lib/auth/jwt', () => ({
  verifyAccessToken: (...args: unknown[]) => verifyAccessToken(...args),
}));

const isStoreLaunched = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  isStoreLaunched: () => isStoreLaunched(),
}));

// The account's stored role (`admin-auth-mfa` "Admin requests re-check the account's role").
const mockStoredAccount = jest.fn();
jest.mock('@/prisma/db', () => ({
  db: { orm: { public: { User: { where: () => ({ select: () => ({ first: () => mockStoredAccount() }) }) } } } },
}));

import { requireAdmin, assertStoreLaunched } from './adminGuard';
import { AuthenticationError, AuthorizationError } from './errors';

/** A missing or unusable admin token is a session problem (401 + TOKEN_EXPIRED), not a permission one. */
const sessionError = expect.objectContaining({ statusCode: 401, code: 'TOKEN_EXPIRED' });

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
  isStoreLaunched.mockReset();
  mockStoredAccount.mockReset();
  mockStoredAccount.mockResolvedValue({ role: 'ADMIN' });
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
      AuthenticationError,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects a storefront-audience token placed in adminAccessToken', async () => {
    verifyAccessToken.mockResolvedValue(null);
    await expect(requireAdmin(makeRequest({ adminAccessToken: 'storefront-token' }, ALLOWED_IP))).rejects.toEqual(
      sessionError,
    );
    expect(verifyAccessToken).toHaveBeenCalledWith('storefront-token', { audience: 'admin' });
  });

  it('throws for a missing token even when NODE_ENV=development (no synthetic admin identity)', async () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    await expect(requireAdmin(makeRequest({}, ALLOWED_IP))).rejects.toEqual(sessionError);
  });

  it('throws for an invalid token even when NODE_ENV=development', async () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    verifyAccessToken.mockResolvedValue(null);
    await expect(requireAdmin(makeRequest({ adminAccessToken: 'bad' }, ALLOWED_IP))).rejects.toEqual(
      sessionError,
    );
  });

  it('answers 403 (not the session code) for a valid admin-audience token whose role is not ADMIN', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'CUSTOMER' });
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP))).rejects.toEqual(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('answers 403 for a disallowed IP, never the session code', async () => {
    await expect(requireAdmin(makeRequest({}, DISALLOWED_IP))).rejects.toEqual(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('denies an allowed-otherwise admin request when ADMIN_IP_ALLOWLIST is unset', async () => {
    delete process.env.ADMIN_IP_ALLOWLIST;
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP))).rejects.toThrow(
      AuthorizationError,
    );
  });

  it('answers 403 for a valid admin token whose account was demoted since sign-in', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'u1', role: 'ADMIN' });
    mockStoredAccount.mockResolvedValue({ role: 'CUSTOMER' });
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP))).rejects.toEqual(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('answers 403 for a valid admin token naming no account', async () => {
    verifyAccessToken.mockResolvedValue({ userId: 'ghost', role: 'ADMIN' });
    mockStoredAccount.mockResolvedValue(null);
    await expect(requireAdmin(makeRequest({ adminAccessToken: 't' }, ALLOWED_IP))).rejects.toEqual(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});

describe('assertStoreLaunched', () => {
  it('allows access without error when the store is launched', async () => {
    isStoreLaunched.mockResolvedValue(true);
    await expect(assertStoreLaunched(makeRequest({}, DISALLOWED_IP))).resolves.toBeUndefined();
  });

  it('allows access before launch if the request IP is in the admin allowlist', async () => {
    isStoreLaunched.mockResolvedValue(false);
    await expect(assertStoreLaunched(makeRequest({}, ALLOWED_IP))).resolves.toBeUndefined();
    expect(isStoreLaunched).not.toHaveBeenCalled();
  });

  it('allows access before launch if a valid admin session is present', async () => {
    isStoreLaunched.mockResolvedValue(false);
    verifyAccessToken.mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' });
    await expect(
      assertStoreLaunched(makeRequest({ adminAccessToken: 'valid-admin' }, DISALLOWED_IP)),
    ).resolves.toBeUndefined();
  });

  it('before launch, a valid admin token whose account was demoted since sign-in does not pass', async () => {
    isStoreLaunched.mockResolvedValue(false);
    verifyAccessToken.mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' });
    mockStoredAccount.mockResolvedValue({ role: 'CUSTOMER' });
    await expect(
      assertStoreLaunched(makeRequest({ adminAccessToken: 'valid-admin' }, DISALLOWED_IP)),
    ).rejects.toThrow(AuthorizationError);
  });

  it('throws AuthorizationError before launch for non-allowlisted IP and no admin token', async () => {
    isStoreLaunched.mockResolvedValue(false);
    await expect(assertStoreLaunched(makeRequest({}, DISALLOWED_IP))).rejects.toThrow(AuthorizationError);
  });

  it('throws AuthorizationError before launch for non-allowlisted IP and storefront token', async () => {
    isStoreLaunched.mockResolvedValue(false);
    verifyAccessToken.mockResolvedValue(null);
    await expect(
      assertStoreLaunched(makeRequest({ accessToken: 'customer-token' }, DISALLOWED_IP)),
    ).rejects.toThrow(AuthorizationError);
  });
});
