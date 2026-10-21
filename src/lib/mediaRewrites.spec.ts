import { mediaRewrites } from './mediaRewrites';

/**
 * Design D3: in dev, `/media/*` is rewritten to the local S3 media bucket so the same
 * site-relative URLs work without CloudFront. No other tier gets a rewrite: the app never
 * serves media.
 */

const DEV = { APP_ENV: 'dev', S3_ENDPOINT: 'http://localhost:9000', S3_MEDIA_BUCKET: 'essencia-media-dev' };

describe('mediaRewrites', () => {
  it('rewrites /media/* to the local bucket in dev', () => {
    expect(mediaRewrites(DEV)).toEqual([
      { source: '/media/:path*', destination: 'http://localhost:9000/essencia-media-dev/media/:path*' },
    ]);
  });

  it('tolerates a trailing slash on the endpoint', () => {
    expect(mediaRewrites({ ...DEV, S3_ENDPOINT: 'http://localhost:9000/' })[0]?.destination).toBe(
      'http://localhost:9000/essencia-media-dev/media/:path*',
    );
  });

  it.each(['test', 'staging', 'production'])('adds nothing in the %s tier', (tier) => {
    expect(mediaRewrites({ ...DEV, APP_ENV: tier })).toEqual([]);
  });

  it.each(['S3_ENDPOINT', 'S3_MEDIA_BUCKET'])('adds nothing in dev without %s', (name) => {
    expect(mediaRewrites({ ...DEV, [name]: '' })).toEqual([]);
    const source: Record<string, string | undefined> = { ...DEV };
    delete source[name];
    expect(mediaRewrites(source)).toEqual([]);
  });
});
