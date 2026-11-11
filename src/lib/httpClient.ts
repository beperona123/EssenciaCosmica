import axios, { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { withReturnTo } from '@/lib/auth/returnTo';

export interface AuthRefreshOptions {
  refreshFn?: () => Promise<void>;
  onRedirect?: (url: string) => void;
  getCurrentPath?: () => string;
}

// Standalone unintercepted instance for auth refresh to prevent recursive loops
const refreshClient: AxiosInstance =
  typeof axios.create === 'function' ? axios.create() : (axios as unknown as AxiosInstance);

/** Public authentication pages under `src/app/(customer)`: never a `returnTo` target, never redirected away from. */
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

// One redirect per page load: concurrent 401s (or ones arriving after the first
// refused refresh) must not stack navigations to `/login`.
let isRedirectingToLogin = false;

async function defaultRefresh(): Promise<void> {
  if (typeof refreshClient.post === 'function') {
    await refreshClient.post('/api/auth/refresh');
  }
}

/**
 * Attaches a 401 response interceptor to the given Axios instance.
 *
 * When an authenticated API call receives a 401 with `TOKEN_EXPIRED` (or `AUTHENTICATION_ERROR`),
 * it refreshes the session once and retries the call. Concurrent calls that fail together
 * share a single in-flight refresh.
 *
 * When the refresh is refused, the user is redirected to `/login` with the return path,
 * and the request is not retried. No redirect happens when the current page already is an
 * authentication page, and at most one redirect happens per page load.
 */
export function attachAuthRefreshInterceptor(
  instance: AxiosInstance = axios,
  options: AuthRefreshOptions = {},
): AxiosInstance {
  if (!instance?.interceptors?.response?.use) {
    return instance;
  }

  const refreshFn = options.refreshFn ?? defaultRefresh;
  const onRedirect = options.onRedirect;
  const getCurrentPath = options.getCurrentPath;

  let refreshPromise: Promise<void> | null = null;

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
      // Never intercept admin requests or auth endpoints (they manage their own credentials/session flows)
      if (url.includes('/api/admin/') || url.includes('/api/auth/')) {
        return Promise.reject(error);
      }

      const status = response.status;
      const code = response.data?.code;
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
        const currentPath = getCurrentPath
          ? getCurrentPath()
          : typeof window !== 'undefined'
            ? `${window.location.pathname}${window.location.search}`
            : '/';

        // Already on an auth page (e.g. a background poll fired on `/login`):
        // redirecting would nest `/login?returnTo=/login?...` forever.
        if (isAuthPage(currentPath) || isRedirectingToLogin) {
          return Promise.reject(error);
        }
        isRedirectingToLogin = true;

        const redirectUrl = withReturnTo('/login', currentPath);

        if (onRedirect) {
          onRedirect(redirectUrl);
        } else if (typeof window !== 'undefined') {
          window.location.href = redirectUrl;
        }

        return Promise.reject(error);
      }
    },
  );

  return instance;
}

// Auto-register on the global axios instance when loaded in the browser
if (typeof window !== 'undefined') {
  attachAuthRefreshInterceptor(axios);
}

export const httpClient = axios;
