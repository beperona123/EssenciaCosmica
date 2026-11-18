import { mediaRewrites } from './mediaRewrites';

/**
 * The app never serves `/media/*` directly. When `MEDIA_ORIGIN_URL` (the R2 custom domain)
 * is configured, `/media/*` is rewritten to `${MEDIA_ORIGIN_URL}/media/*` in every tier;
 * in `dev` without `MEDIA_ORIGIN_URL`, it falls back to the local S3 media bucket.
 */

const DEV = { APP_ENV: 'dev', S3_ENDPOINT: 'http://localhost:9000', S3_MEDIA_BUCKET: 'essencia-media-dev' };

describe('mediaRewrites', () => {
  it.each(['dev', 'test', 'staging', 'production'])(
    'rewrites /media/* to MEDIA_ORIGIN_URL in the %s tier when MEDIA_ORIGIN_URL is set',
    (tier) => {
      expect(
        mediaRewrites({
          ...DEV,
          APP_ENV: tier,
          MEDIA_ORIGIN_URL: 'https://media.lojaessenciacosmica.com.br',
        }),
      ).toEqual([
        {
          source: '/media/:path*',
          destination: 'https://media.lojaessenciacosmica.com.br/media/:path*',
        },
      ]);
    },
  );

  it('tolerates trailing slashes on MEDIA_ORIGIN_URL', () => {
    expect(
      mediaRewrites({
        APP_ENV: 'production',
        MEDIA_ORIGIN_URL: 'https://media.lojaessenciacosmica.com.br///',
      }),
    ).toEqual([
      {
        source: '/media/:path*',
        destination: 'https://media.lojaessenciacosmica.com.br/media/:path*',
      },
    ]);
  });

  it('falls back to the local S3 bucket in dev when MEDIA_ORIGIN_URL is unset or blank', () => {
    expect(mediaRewrites(DEV)).toEqual([
      { source: '/media/:path*', destination: 'http://localhost:9000/essencia-media-dev/media/:path*' },
    ]);
    expect(mediaRewrites({ ...DEV, MEDIA_ORIGIN_URL: '  ' })).toEqual([
      { source: '/media/:path*', destination: 'http://localhost:9000/essencia-media-dev/media/:path*' },
    ]);
  });

  it('tolerates a trailing slash on the dev S3_ENDPOINT fallback', () => {
    expect(mediaRewrites({ ...DEV, S3_ENDPOINT: 'http://localhost:9000/' })[0]?.destination).toBe(
      'http://localhost:9000/essencia-media-dev/media/:path*',
    );
  });

  it.each(['test', 'staging', 'production'])('adds nothing in the %s tier when MEDIA_ORIGIN_URL is unset', (tier) => {
    expect(mediaRewrites({ ...DEV, APP_ENV: tier })).toEqual([]);
    expect(mediaRewrites({ ...DEV, APP_ENV: tier, MEDIA_ORIGIN_URL: '' })).toEqual([]);
  });

  it.each(['S3_ENDPOINT', 'S3_MEDIA_BUCKET'])(
    'adds nothing in dev without %s when MEDIA_ORIGIN_URL is unset',
    (name) => {
      expect(mediaRewrites({ ...DEV, [name]: '' })).toEqual([]);
      const source: Record<string, string | undefined> = { ...DEV };
      delete source[name];
      expect(mediaRewrites(source)).toEqual([]);
    },
  );
});
