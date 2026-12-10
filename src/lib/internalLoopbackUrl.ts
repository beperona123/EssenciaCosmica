const DEFAULT_PORT = 3000;

function resolveLoopbackPort(rawPort: string | undefined = process.env.PORT): number {
  const trimmed = rawPort?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return DEFAULT_PORT;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) return DEFAULT_PORT;
  return parsed;
}

/**
 * Builds a plain-HTTP loopback URL targeting this Next.js server process.
 *
 * Behind Cloudflare HTTPS -> Railway plain HTTP, `request.url` carries `https://`
 * while the container listens on plain HTTP (`127.0.0.1:${PORT}`). Self-fetching
 * `new URL(path, request.url)` triggers `ERR_SSL_WRONG_VERSION_NUMBER`. Every
 * server-side self-fetch MUST go through this helper.
 */
export function buildInternalLoopbackUrl(pathname: string): string {
  const port = resolveLoopbackPort();
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `http://127.0.0.1:${port}${normalizedPath}`;
}
