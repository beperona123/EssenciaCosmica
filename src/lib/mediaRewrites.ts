/**
 * Design D3 (`product-media-cdn`, `railway-object-storage-r2`): the app never serves `/media/*`
 * from disk. When `MEDIA_ORIGIN_URL` (the R2 custom domain) is set, `next.config.ts` rewrites
 * `/media/*` to `${MEDIA_ORIGIN_URL}/media/*` in every tier; in `dev` without `MEDIA_ORIGIN_URL`,
 * it falls back to the local S3 media bucket so site-relative `/media/<sha256>.<ext>` URLs work
 * against RustFS (`s3-local`).
 */
export function mediaRewrites(env: Record<string, string | undefined>): { source: string; destination: string }[] {
  const origin = env.MEDIA_ORIGIN_URL?.trim().replace(/\/+$/, '');
  if (origin) {
    return [{ source: '/media/:path*', destination: `${origin}/media/:path*` }];
  }
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, '');
  const bucket = env.S3_MEDIA_BUCKET?.trim();
  if (env.APP_ENV !== 'dev' || !endpoint || !bucket) return [];
  return [{ source: '/media/:path*', destination: `${endpoint}/${bucket}/media/:path*` }];
}
