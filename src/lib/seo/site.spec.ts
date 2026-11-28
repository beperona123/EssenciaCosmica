import { SITE_DESCRIPTION, SITE_NAME, siteMetadata } from './site';

describe('siteMetadata', () => {
  const original = process.env.NEXT_PUBLIC_APP_URL;
  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = original;
  });

  it('keeps the plain brand title (pages already suffix it) and pt_BR Open Graph defaults', () => {
    const md = siteMetadata();
    expect(md.title).toBe(SITE_NAME);
    expect(md.description).toBe(SITE_DESCRIPTION);
    expect(md.openGraph).toMatchObject({ locale: 'pt_BR', siteName: SITE_NAME, type: 'website' });
  });

  it('uses the public app URL as metadataBase', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://loja.example/';
    expect(siteMetadata().metadataBase?.toString()).toBe('https://loja.example/');
  });

  it('drops only metadataBase when the public app URL is missing', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const md = siteMetadata();
    expect(md.metadataBase).toBeUndefined();
    expect(md.description).toBe(SITE_DESCRIPTION);
  });
});
