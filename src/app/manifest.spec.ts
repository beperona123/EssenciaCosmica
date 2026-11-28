import manifest from './manifest';
import { SITE_DESCRIPTION } from '@/lib/seo/site';

describe('manifest', () => {
  it('returns web app manifest with pt-BR name, description and brand icons', () => {
    const result = manifest();

    expect(result.name).toBe('Essência Cósmica');
    expect(result.short_name).toBe('Essência Cósmica');
    expect(result.description).toBe(SITE_DESCRIPTION);
    expect(result.start_url).toBe('/');
    expect(result.display).toBe('standalone');
    expect(result.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: '/brand/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
        }),
        expect.objectContaining({
          src: '/brand/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
        }),
        expect.objectContaining({
          src: '/apple-icon.png',
          sizes: '180x180',
          type: 'image/png',
        }),
      ]),
    );
  });
});
