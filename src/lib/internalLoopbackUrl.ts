const DEFAULT_PORT = 3000;

function resolveLoopbackPort(rawPort: string | undefined = process.env.PORT): number {
  const trimmed = rawPort?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return DEFAULT_PORT;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) return DEFAULT_PORT;
  return parsed;
}

// Usa HTTP local em vez de request.url (https:// atrás do Cloudflare) para evitar ERR_SSL_WRONG_VERSION_NUMBER em self-fetches
export function buildInternalLoopbackUrl(pathname: string): string {
  const port = resolveLoopbackPort();
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `http://127.0.0.1:${port}${normalizedPath}`;
}
