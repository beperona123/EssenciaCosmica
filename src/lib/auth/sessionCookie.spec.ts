import { ACCESS_TOKEN_MAX_AGE, REFRESH_TOKEN_MAX_AGE, sessionCookieOptions } from './sessionCookie';

describe('sessionCookieOptions (google-login-session-handoff D1)', () => {
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
  afterEach(() => {
    (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_NODE_ENV ?? 'test';
  });

  it('is httpOnly and SameSite=Lax, so a navigation arriving from Google still carries it', () => {
    expect(sessionCookieOptions(ACCESS_TOKEN_MAX_AGE)).toMatchObject({ httpOnly: true, sameSite: 'lax' });
  });

  it('uses the given lifetime', () => {
    expect(sessionCookieOptions(ACCESS_TOKEN_MAX_AGE).maxAge).toBe(15 * 60);
    expect(sessionCookieOptions(REFRESH_TOKEN_MAX_AGE).maxAge).toBe(7 * 24 * 60 * 60);
  });

  it('is Secure only in a production build', () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
    expect(sessionCookieOptions(ACCESS_TOKEN_MAX_AGE).secure).toBe(true);
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    expect(sessionCookieOptions(ACCESS_TOKEN_MAX_AGE).secure).toBe(false);
  });
});

describe('adminSessionCookieOptions and admin cookie names', () => {
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
  afterEach(() => {
    (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_NODE_ENV ?? 'test';
  });

  it('exports distinct cookie names for admin', async () => {
    const { ADMIN_ACCESS_TOKEN_COOKIE, ADMIN_REFRESH_TOKEN_COOKIE } = await import('./sessionCookie');
    expect(ADMIN_ACCESS_TOKEN_COOKIE).toBe('adminAccessToken');
    expect(ADMIN_REFRESH_TOKEN_COOKIE).toBe('adminRefreshToken');
  });

  it('is httpOnly, SameSite=Strict, and path=/ for admin session cookies', async () => {
    const { adminSessionCookieOptions } = await import('./sessionCookie');
    expect(adminSessionCookieOptions(ACCESS_TOKEN_MAX_AGE)).toMatchObject({
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 15 * 60,
    });
    expect(adminSessionCookieOptions(REFRESH_TOKEN_MAX_AGE)).toMatchObject({
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
  });

  it('is Secure only in a production build for admin cookies', async () => {
    const { adminSessionCookieOptions } = await import('./sessionCookie');
    (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
    expect(adminSessionCookieOptions(ACCESS_TOKEN_MAX_AGE).secure).toBe(true);
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    expect(adminSessionCookieOptions(ACCESS_TOKEN_MAX_AGE).secure).toBe(false);
  });
});
