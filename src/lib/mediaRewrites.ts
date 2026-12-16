// Redireciona /media/* para MEDIA_ORIGIN_URL (R2) ou, em dev sem MEDIA_ORIGIN_URL, para o bucket S3 local
export function resolveMediaOrigin(env: Record<string, string | undefined>): string | null {
  const origin = env.MEDIA_ORIGIN_URL?.trim().replace(/\/+$/, '');
  if (origin) return origin;
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, '');
  const bucket = env.S3_MEDIA_BUCKET?.trim();
  if (env.APP_ENV !== 'dev' || !endpoint || !bucket) return null;
  return `${endpoint}/${bucket}`;
}

export function resolveMediaRewriteDestination(
  pathname: string,
  env: Record<string, string | undefined>,
): string | null {
  if (!pathname.startsWith('/media/') || pathname === '/media/') return null;
  if (pathname.includes('..') || pathname.includes('\\')) return null;
  const origin = resolveMediaOrigin(env);
  return origin ? `${origin}${pathname}` : null;
}

export function mediaRewrites(env: Record<string, string | undefined>): { source: string; destination: string }[] {
  const origin = resolveMediaOrigin(env);
  return origin ? [{ source: '/media/:path*', destination: `${origin}/media/:path*` }] : [];
}
