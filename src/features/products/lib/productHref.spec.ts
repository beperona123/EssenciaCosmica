import { productHref } from './productHref';

describe('productHref', () => {
  it('Scenario: links by slug - /produtos/<slug>', () => {
    expect(productHref({ slug: 'desejo', id: '123e4567-e89b-12d3-a456-426614174000' })).toBe('/produtos/desejo');
  });

  it('Scenario: cart line saved before slugs existed - falls back to the id (the proxy redirects it)', () => {
    expect(productHref({ id: '123e4567-e89b-12d3-a456-426614174000' })).toBe(
      '/produtos/123e4567-e89b-12d3-a456-426614174000',
    );
  });

  it('treats an empty or missing slug as absent', () => {
    expect(productHref({ slug: '', id: 'p1' })).toBe('/produtos/p1');
    expect(productHref({ slug: undefined, id: 'p1' })).toBe('/produtos/p1');
  });
});
