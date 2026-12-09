jest.mock('next/server', () => ({ connection: jest.fn().mockResolvedValue(undefined) }));

import robots from './robots';

describe('robots', () => {
  const originalAppEnv = process.env.APP_ENV;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://loja.example';
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (originalAppEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = originalAppEnv;
    }
    if (originalAppUrl === undefined) {
      delete process.env.NEXT_PUBLIC_APP_URL;
    } else {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  it('allows the storefront, disallows admin and api, and points to sitemap in production', async () => {
    process.env.APP_ENV = 'production';
    const result = await robots();
    expect(result).toEqual({
      rules: {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/api'],
      },
      sitemap: 'https://loja.example/sitemap.xml',
    });
  });

  it('disallows everything and omits sitemap and allow in staging', async () => {
    process.env.APP_ENV = 'staging';
    const result = await robots();
    expect(result).toEqual({
      rules: {
        userAgent: '*',
        disallow: '/',
      },
    });
    expect(result.sitemap).toBeUndefined();
    expect(result.rules).not.toHaveProperty('allow');
  });
});
