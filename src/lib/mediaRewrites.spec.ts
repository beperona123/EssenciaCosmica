import { mediaRewrites, resolveMediaOrigin, resolveMediaRewriteDestination } from './mediaRewrites';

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

describe('resolveMediaOrigin & resolveMediaRewriteDestination', () => {
  const HASH_JPG = `/media/${'a'.repeat(64)}.jpg`;

  it('resolves MEDIA_ORIGIN_URL without trailing slashes across tiers', () => {
    expect(
      resolveMediaOrigin({
        APP_ENV: 'production',
        MEDIA_ORIGIN_URL: 'https://media.lojaessenciacosmica.com.br///',
      }),
    ).toBe('https://media.lojaessenciacosmica.com.br');
  });

  it('falls back to the local S3 bucket origin only in dev', () => {
    expect(resolveMediaOrigin(DEV)).toBe('http://localhost:9000/essencia-media-dev');
    expect(resolveMediaOrigin({ ...DEV, APP_ENV: 'staging' })).toBeNull();
    expect(resolveMediaOrigin({ ...DEV, APP_ENV: 'production' })).toBeNull();
  });

  it('computes runtime rewrite destination for /media/<sha256>.<ext> when MEDIA_ORIGIN_URL is set', () => {
    expect(
      resolveMediaRewriteDestination(HASH_JPG, {
        APP_ENV: 'production',
        MEDIA_ORIGIN_URL: 'https://media.lojaessenciacosmica.com.br/',
      }),
    ).toBe(`https://media.lojaessenciacosmica.com.br${HASH_JPG}`);
  });

  it('computes dev bucket destination without dropping the bucket path segment', () => {
    expect(resolveMediaRewriteDestination(HASH_JPG, DEV)).toBe(
      `http://localhost:9000/essencia-media-dev${HASH_JPG}`,
    );
  });

  it('returns null for non-media, empty, or traversal paths, or when no media origin is configured', () => {
    const prodEnv = { APP_ENV: 'production', MEDIA_ORIGIN_URL: 'https://media.lojaessenciacosmica.com.br' };
    expect(resolveMediaRewriteDestination('/images/hero_desejo_desktop.webp', prodEnv)).toBeNull();
    expect(resolveMediaRewriteDestination('/media', prodEnv)).toBeNull();
    expect(resolveMediaRewriteDestination('/media/', prodEnv)).toBeNull();
    expect(resolveMediaRewriteDestination('/media/../secret.jpg', prodEnv)).toBeNull();
    expect(resolveMediaRewriteDestination(HASH_JPG, { APP_ENV: 'production' })).toBeNull();
  });
});
