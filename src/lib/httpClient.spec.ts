jest.unmock('axios');
import axios, { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { attachAuthRefreshInterceptor } from './httpClient';

describe('httpClient — auth refresh interceptor', () => {
  let client: AxiosInstance;
  let refreshMock: jest.Mock<Promise<void>, []>;
  let redirectMock: jest.Mock<void, [string]>;

  beforeEach(() => {
    client = axios.create();
    refreshMock = jest.fn();
    redirectMock = jest.fn();

    attachAuthRefreshInterceptor(client, {
      refreshFn: refreshMock,
      onRedirect: redirectMock,
      getCurrentPath: () => '/checkout/pix?orderId=123',
    });
  });

  it('triggers exactly one refresh and one retry on a 401 TOKEN_EXPIRED', async () => {
    let callCount = 0;
    // Mock the adapter of the client instance
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject({
          config,
          response: {
            status: 401,
            data: { error: 'Autenticação necessária.', code: 'TOKEN_EXPIRED' },
            headers: {},
            statusText: 'Unauthorized',
            config,
          },
        });
      }
      return {
        data: { success: true, count: callCount },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    refreshMock.mockResolvedValue(undefined);

    const res = await client.get('/api/orders/123');

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(callCount).toBe(2);
    expect(res.data).toEqual({ success: true, count: 2 });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('shares a single in-flight refresh across N parallel 401s', async () => {
    let callCount = 0;
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      callCount++;
      const currentCall = callCount;
      if (currentCall <= 3) {
        return Promise.reject({
          config,
          response: {
            status: 401,
            data: { error: 'Autenticação necessária.', code: 'TOKEN_EXPIRED' },
            headers: {},
            statusText: 'Unauthorized',
            config,
          },
        });
      }
      return {
        data: { success: true, url: config.url },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    let resolveRefresh!: () => void;
    const refreshPromise = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });
    refreshMock.mockReturnValue(refreshPromise);

    // Fire 3 parallel requests
    const p1 = client.get('/api/orders/1');
    const p2 = client.get('/api/orders/2');
    const p3 = client.get('/api/orders/3');

    // Wait microtask tick for all 3 to hit 401 and reach refresh
    await new Promise((r) => setTimeout(r, 10));

    expect(refreshMock).toHaveBeenCalledTimes(1);

    // Now resolve the single shared refresh
    resolveRefresh();

    const [res1, res2, res3] = await Promise.all([p1, p2, p3]);

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(res1.data.success).toBe(true);
    expect(res2.data.success).toBe(true);
    expect(res3.data.success).toBe(true);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('does not retry and redirects to login with return path when refresh fails', async () => {
    let callCount = 0;
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      callCount++;
      return Promise.reject({
        config,
        response: {
          status: 401,
          data: { error: 'Autenticação necessária.', code: 'TOKEN_EXPIRED' },
          headers: {},
          statusText: 'Unauthorized',
          config,
        },
      });
    };

    refreshMock.mockRejectedValue(new Error('Refresh token expired or revoked'));

    await expect(client.get('/api/orders/123')).rejects.toBeDefined();

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(callCount).toBe(1); // No retry attempted!
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith(expect.stringContaining('/login?'));
    expect(redirectMock.mock.calls[0][0]).toMatch(/\/login\?(returnTo|next)=%2Fcheckout%2Fpix/);
  });

  it('does not intercept /api/auth/* or /api/admin/auth/* 401s, and never uses the storefront refresh for admin calls', async () => {
    let callCount = 0;
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      callCount++;
      return Promise.reject({
        config,
        response: {
          status: 401,
          data: { error: 'Não autorizado', code: 'AUTHENTICATION_ERROR' },
          headers: {},
          statusText: 'Unauthorized',
          config,
        },
      });
    };

    await expect(client.post('/api/auth/refresh')).rejects.toBeDefined();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(callCount).toBe(1);

    await expect(client.post('/api/auth/login')).rejects.toBeDefined();
    expect(refreshMock).not.toHaveBeenCalled();

    await expect(client.post('/api/admin/auth/request-otp')).rejects.toBeDefined();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();

    await expect(client.get('/api/admin/batches')).rejects.toBeDefined();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe('httpClient — refused refresh on auth pages and concurrent 401s', () => {
  let client: AxiosInstance;
  let refreshMock: jest.Mock<Promise<void>, []>;
  let redirectMock: jest.Mock<void, [string]>;
  let callCount: number;

  // A fresh module per test: the one-redirect-per-page-load guard is module state.
  const attachFresh = (currentPath: string) => {
    let attach!: typeof attachAuthRefreshInterceptor;
    jest.isolateModules(() => {
      ({ attachAuthRefreshInterceptor: attach } = jest.requireActual<typeof import('./httpClient')>('./httpClient'));
    });
    attach(client, { refreshFn: refreshMock, onRedirect: redirectMock, getCurrentPath: () => currentPath });
  };

  beforeEach(() => {
    client = axios.create();
    refreshMock = jest.fn().mockRejectedValue(new Error('Refresh token revoked'));
    redirectMock = jest.fn();
    callCount = 0;
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      callCount++;
      return Promise.reject({
        config,
        response: {
          status: 401,
          data: { error: 'Autenticação necessária.', code: 'AUTHENTICATION_ERROR' },
          headers: {},
          statusText: 'Unauthorized',
          config,
        },
      });
    };
  });

  it.each(['/login?returnTo=%2Fperfil%2Fpedidos%2F123', '/cadastro', '/recuperar-senha?token=abc'])(
    'on %s: rejects without redirecting or retrying (no nested returnTo)',
    async (currentPath) => {
      attachFresh(currentPath);

      await expect(client.get('/api/orders/123')).rejects.toBeDefined();

      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(callCount).toBe(1);
      expect(redirectMock).not.toHaveBeenCalled();
    },
  );

  it('two concurrent 401s on a normal page trigger exactly one redirect, to a single-level returnTo', async () => {
    attachFresh('/perfil/pedidos/123');

    await Promise.all([
      expect(client.get('/api/orders/1')).rejects.toBeDefined(),
      expect(client.get('/api/orders/2')).rejects.toBeDefined(),
    ]);

    expect(redirectMock).toHaveBeenCalledTimes(1);
    const returnTo = new URL(redirectMock.mock.calls[0][0], 'http://x.invalid').searchParams.get('returnTo');
    expect(returnTo).toBe('/perfil/pedidos/123');
  });

  it('a 401 arriving after the first refused refresh does not redirect again', async () => {
    attachFresh('/carrinho');

    await expect(client.get('/api/orders/1')).rejects.toBeDefined();
    await expect(client.get('/api/orders/2')).rejects.toBeDefined();

    expect(redirectMock).toHaveBeenCalledTimes(1);
  });
});

describe('httpClient — admin session refresh (fix-admin-session-api-refresh)', () => {
  let client: AxiosInstance;
  let refreshMock: jest.Mock<Promise<void>, []>;
  let adminRefreshMock: jest.Mock<Promise<void>, []>;
  let redirectMock: jest.Mock<void, [string]>;
  let calls: string[];
  let expiredUntil: number;

  const attachFresh = (currentPath: string) => {
    let attach!: typeof attachAuthRefreshInterceptor;
    jest.isolateModules(() => {
      ({ attachAuthRefreshInterceptor: attach } = jest.requireActual<typeof import('./httpClient')>('./httpClient'));
    });
    attach(client, {
      refreshFn: refreshMock,
      adminRefreshFn: adminRefreshMock,
      onRedirect: redirectMock,
      getCurrentPath: () => currentPath,
    });
  };

  beforeEach(() => {
    client = axios.create();
    refreshMock = jest.fn().mockResolvedValue(undefined);
    adminRefreshMock = jest.fn().mockResolvedValue(undefined);
    redirectMock = jest.fn();
    calls = [];
    expiredUntil = Infinity;
    // The first `expiredUntil` calls answer like requireAdmin with an expired token.
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      calls.push(config.url ?? '');
      if (calls.length <= expiredUntil) {
        return Promise.reject({
          config,
          response: {
            status: 401,
            data: { error: 'Sessão expirada.', code: 'TOKEN_EXPIRED' },
            headers: {},
            statusText: 'Unauthorized',
            config,
          },
        });
      }
      return { data: { ok: true, url: config.url }, status: 200, statusText: 'OK', headers: {}, config };
    };
  });

  it('refreshes the admin session once and retries the admin call', async () => {
    attachFresh('/admin/products/1');
    expiredUntil = 1;

    const res = await client.put('/api/admin/products/1', { name: 'x' });

    expect(res.data).toEqual({ ok: true, url: '/api/admin/products/1' });
    expect(adminRefreshMock).toHaveBeenCalledTimes(1);
    expect(refreshMock).not.toHaveBeenCalled();
    expect(calls).toEqual(['/api/admin/products/1', '/api/admin/products/1']);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('three admin calls expiring together share one refresh and are all retried', async () => {
    attachFresh('/admin');
    expiredUntil = 3;

    const results = await Promise.all([
      client.get('/api/admin/dashboard'),
      client.get('/api/admin/tasks'),
      client.get('/api/admin/batches'),
    ]);

    expect(adminRefreshMock).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.data.ok)).toEqual([true, true, true]);
    expect(calls).toHaveLength(6);
  });

  it('retries only once: a second 401 after the refresh is returned to the caller', async () => {
    attachFresh('/admin');

    await expect(client.get('/api/admin/dashboard')).rejects.toBeDefined();

    expect(adminRefreshMock).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('sends the admin to /admin/login with the session-ended reason when the refresh fails, once', async () => {
    attachFresh('/admin/products/1');
    adminRefreshMock.mockRejectedValue(new Error('refresh refused'));

    await Promise.all([
      expect(client.get('/api/admin/products/1')).rejects.toBeDefined(),
      expect(client.get('/api/admin/categories')).rejects.toBeDefined(),
    ]);

    expect(calls).toHaveLength(2);
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith('/admin/login?reason=session-expired');
  });

  it('does not redirect when already on /admin/login', async () => {
    attachFresh('/admin/login?reason=session-expired');
    adminRefreshMock.mockRejectedValue(new Error('refresh refused'));

    await expect(client.get('/api/admin/dashboard')).rejects.toBeDefined();

    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('leaves a 403 (forbidden: IP or role) alone', async () => {
    attachFresh('/admin');
    client.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> =>
      Promise.reject({
        config,
        response: { status: 403, data: { error: 'Acesso não autorizado.', code: 'AUTHORIZATION_ERROR' }, headers: {}, statusText: 'Forbidden', config },
      });

    await expect(client.get('/api/admin/dashboard')).rejects.toBeDefined();

    expect(adminRefreshMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('never refreshes for the admin auth endpoints themselves', async () => {
    attachFresh('/admin/login');

    await expect(client.post('/api/admin/auth/refresh')).rejects.toBeDefined();
    await expect(client.post('/api/admin/auth/verify-otp')).rejects.toBeDefined();

    expect(adminRefreshMock).not.toHaveBeenCalled();
  });
});
