/**
 * Design D3 (`product-media-cdn`): the app never serves `/media/*`. In production CloudFront
 * reads the media bucket; in dev `next.config.ts` rewrites the same path to the local S3
 * store, so stored `/media/<sha256>.<ext>` URLs work in both tiers. No other tier gets one.
 */
export function mediaRewrites(env: Record<string, string | undefined>): { source: string; destination: string }[] {
  const endpoint = env.S3_ENDPOINT?.replace(/\/+$/, '');
  const bucket = env.S3_MEDIA_BUCKET;
  if (env.APP_ENV !== 'dev' || !endpoint || !bucket) return [];
  return [{ source: '/media/:path*', destination: `${endpoint}/${bucket}/media/:path*` }];
}
