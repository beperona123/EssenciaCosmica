import axios, { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { withReturnTo } from '@/lib/auth/returnTo';

export interface AuthRefreshOptions {
  refreshFn?: () => Promise<void>;
  adminRefreshFn?: () => Promise<void>;
  onRedirect?: (url: string) => void;
  getCurrentPath?: () => string;
}

// Instância isolada sem interceptors para evitar loop recursivo durante o refresh
const refreshClient: AxiosInstance =
  typeof axios.create === 'function' ? axios.create() : (axios as unknown as AxiosInstance);

// Páginas públicas de auth nunca viram returnTo nem sofrem redirecionamento ao falhar o refresh
const AUTH_PAGE_PATHS = ['/login', '/cadastro', '/recuperar-senha'];

function isAuthPage(path: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(path, 'http://same-site.invalid').pathname;
  } catch {
    return false;
  }
  return AUTH_PAGE_PATHS.some((authPath) => pathname === authPath || pathname.startsWith(`${authPath}/`));
}

// Evita empilhar redirecionamentos para /login quando vários 401 chegam em paralelo
let isRedirectingToLogin = false;

export const ADMIN_SESSION_EXPIRED_LOGIN_URL = '/admin/login?reason=session-expired';

async function defaultRefresh(): Promise<void> {
  if (typeof refreshClient.post === 'function') {
    await refreshClient.post('/api/auth/refresh');
  }
}

async function defaultAdminRefresh(): Promise<void> {
  if (typeof refreshClient.post === 'function') {
    await refreshClient.post('/api/admin/auth/refresh');
  }
}

function isAdminLoginPage(path: string): boolean {
  try {
    const { pathname } = new URL(path, 'http://same-site.invalid');
    return pathname === '/admin/login' || pathname.startsWith('/admin/login/');
  } catch {
    return false;
  }
}

/**
 * Intercepta respostas 401 para renovar a sessão uma única vez (compartilhando o refresh entre chamadas concorrentes) e repetir a requisição.
 * Separa o realm admin (`/api/admin/*`, apenas `TOKEN_EXPIRED`, sem tentar refresh em 403) do realm da loja e limita o redirect de falha a um por carregamento.
 */
export function attachAuthRefreshInterceptor(
  instance: AxiosInstance = axios,
  options: AuthRefreshOptions = {},
): AxiosInstance {
  if (!instance?.interceptors?.response?.use) {
    return instance;
  }

  const refreshFn = options.refreshFn ?? defaultRefresh;
  const adminRefreshFn = options.adminRefreshFn ?? defaultAdminRefresh;
  const onRedirect = options.onRedirect;
  const getCurrentPath = options.getCurrentPath;

  let refreshPromise: Promise<void> | null = null;
  let adminRefreshPromise: Promise<void> | null = null;

  const currentPathOf = (): string =>
    getCurrentPath
      ? getCurrentPath()
      : typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';

  const redirect = (url: string) => {
    if (onRedirect) {
      onRedirect(url);
    } else if (typeof window !== 'undefined') {
      window.location.href = url;
    }
  };

  instance.interceptors.response.use(
    (response: AxiosResponse) => response,
    async (error: unknown) => {
      const axiosErr = error as {
        config?: InternalAxiosRequestConfig & { _retry?: boolean };
        response?: { status?: number; data?: { code?: string; error?: string } };
      };

      const config = axiosErr?.config;
      const response = axiosErr?.response;

      if (!config || !response) {
        return Promise.reject(error);
      }

      const url = config.url || '';
      const status = response.status;
      const code = response.data?.code;

      // Endpoints de auth gerenciam o próprio fluxo e nunca disparam refresh automático
      if (url.includes('/api/auth/') || url.includes('/api/admin/auth/')) {
        return Promise.reject(error);
      }

      if (url.includes('/api/admin/')) {
        if (status !== 401 || code !== 'TOKEN_EXPIRED' || config._retry) {
          return Promise.reject(error);
        }
        config._retry = true;

        if (!adminRefreshPromise) {
          adminRefreshPromise = adminRefreshFn().finally(() => {
            adminRefreshPromise = null;
          });
        }

        try {
          await adminRefreshPromise;
        } catch {
          if (!isAdminLoginPage(currentPathOf()) && !isRedirectingToLogin) {
            isRedirectingToLogin = true;
            redirect(ADMIN_SESSION_EXPIRED_LOGIN_URL);
          }
          return Promise.reject(error);
        }
        return instance(config);
      }
      const isAuthFailure =
        status === 401 && (code === 'TOKEN_EXPIRED' || code === 'AUTHENTICATION_ERROR' || !code);

      if (!isAuthFailure || config._retry) {
        return Promise.reject(error);
      }

      config._retry = true;

      if (!refreshPromise) {
        refreshPromise = refreshFn().finally(() => {
          refreshPromise = null;
        });
      }

      try {
        await refreshPromise;
        return instance(config);
      } catch {
        const currentPath = currentPathOf();

        // Evita loop de /login?returnTo=/login quando um poll em background falha na página de auth
        if (isAuthPage(currentPath) || isRedirectingToLogin) {
          return Promise.reject(error);
        }
        isRedirectingToLogin = true;

        redirect(withReturnTo('/login', currentPath));

        return Promise.reject(error);
      }
    },
  );

  return instance;
}

if (typeof window !== 'undefined') {
  attachAuthRefreshInterceptor(axios);
}

export const httpClient = axios;
