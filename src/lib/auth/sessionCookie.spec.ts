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

describe('session hint cookie (fix-home-guest-no-server-action)', () => {
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
  afterEach(() => {
    (process.env as { NODE_ENV: string }).NODE_ENV = ORIGINAL_NODE_ENV ?? 'test';
  });

  it('exports SESSION_HINT_COOKIE = hasSession and non-httpOnly Lax options with path=/', async () => {
    const { SESSION_HINT_COOKIE, sessionHintCookieOptions } = await import('./sessionCookie');
    expect(SESSION_HINT_COOKIE).toBe('hasSession');
    expect(sessionHintCookieOptions()).toMatchObject({
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: REFRESH_TOKEN_MAX_AGE,
    });
    expect(sessionHintCookieOptions(0).maxAge).toBe(0);
    (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
    expect(sessionHintCookieOptions().secure).toBe(true);
    (process.env as { NODE_ENV: string }).NODE_ENV = 'development';
    expect(sessionHintCookieOptions().secure).toBe(false);
  });

  it('setSessionCookies sets accessToken, optional refreshToken, and hasSession=1 together', async () => {
    const { setSessionCookies, ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, SESSION_HINT_COOKIE } = await import('./sessionCookie');
    const cookieStore = { set: jest.fn() };

    setSessionCookies(cookieStore, { accessToken: 'at-1', refreshToken: 'rt-1' });
    expect(cookieStore.set).toHaveBeenCalledTimes(3);
    expect(cookieStore.set).toHaveBeenNthCalledWith(1, ACCESS_TOKEN_COOKIE, 'at-1', expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: ACCESS_TOKEN_MAX_AGE }));
    expect(cookieStore.set).toHaveBeenNthCalledWith(2, REFRESH_TOKEN_COOKIE, 'rt-1', expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: REFRESH_TOKEN_MAX_AGE }));
    expect(cookieStore.set).toHaveBeenNthCalledWith(3, SESSION_HINT_COOKIE, '1', expect.objectContaining({ httpOnly: false, sameSite: 'lax', path: '/', maxAge: REFRESH_TOKEN_MAX_AGE }));

    cookieStore.set.mockClear();
    setSessionCookies(cookieStore, { accessToken: 'at-2' });
    expect(cookieStore.set).toHaveBeenCalledTimes(2);
    expect(cookieStore.set).toHaveBeenNthCalledWith(1, ACCESS_TOKEN_COOKIE, 'at-2', expect.objectContaining({ httpOnly: true, sameSite: 'lax' }));
    expect(cookieStore.set).toHaveBeenNthCalledWith(2, SESSION_HINT_COOKIE, '1', expect.objectContaining({ httpOnly: false, sameSite: 'lax', path: '/' }));
  });

  it('clearSessionCookies deletes accessToken, refreshToken, and hasSession', async () => {
    const { clearSessionCookies, ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, SESSION_HINT_COOKIE } = await import('./sessionCookie');
    const cookieStore = { delete: jest.fn() };

    clearSessionCookies(cookieStore);
    expect(cookieStore.delete).toHaveBeenCalledWith(ACCESS_TOKEN_COOKIE);
    expect(cookieStore.delete).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE);
    expect(cookieStore.delete).toHaveBeenCalledWith(SESSION_HINT_COOKIE);
  });

  it('setSessionCookies honors custom refreshMaxAge for both refreshToken and hasSession', async () => {
    const { setSessionCookies, ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, SESSION_HINT_COOKIE, ACCESS_TOKEN_MAX_AGE } =
      await import('./sessionCookie');
    const cookieStore = { set: jest.fn() };

    setSessionCookies(cookieStore, { accessToken: 'acc', refreshToken: 'ref', refreshMaxAge: 172_800 });

    expect(cookieStore.set).toHaveBeenCalledWith(
      ACCESS_TOKEN_COOKIE,
      'acc',
      expect.objectContaining({ maxAge: ACCESS_TOKEN_MAX_AGE, httpOnly: true }),
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      'ref',
      expect.objectContaining({ maxAge: 172_800, httpOnly: true }),
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      SESSION_HINT_COOKIE,
      '1',
      expect.objectContaining({ maxAge: 172_800, httpOnly: false }),
    );
  });

  it('hasSessionHint parses cookie strings accurately and handles edge cases', async () => {
    const { hasSessionHint } = await import('./sessionCookie');
    expect(hasSessionHint('hasSession=1')).toBe(true);
    expect(hasSessionHint('foo=bar; hasSession=1; baz=qux')).toBe(true);
    expect(hasSessionHint('  hasSession=1  ')).toBe(true);
    expect(hasSessionHint('')).toBe(false);
    expect(hasSessionHint('hasSession=0')).toBe(false);
    expect(hasSessionHint('hasSession=')).toBe(false);
    expect(hasSessionHint('hasSession=12')).toBe(false);
    expect(hasSessionHint('other_hasSession=1')).toBe(false);
  });
});
