/**
 * Design D3 (`product-media-cdn`, `railway-object-storage-r2`): the app never serves `/media/*`
 * from disk. When `MEDIA_ORIGIN_URL` (the R2 custom domain) is set, `/media/*` rewrites to
 * `${MEDIA_ORIGIN_URL}/media/*` in every tier; in `dev` without `MEDIA_ORIGIN_URL`,
 * it falls back to the local S3 media bucket so site-relative `/media/<sha256>.<ext>` URLs work
 * against RustFS (`s3-local`).
 */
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
