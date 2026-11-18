import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

import { HeroProductCta, heroStockCopy } from './HeroProductCta';
import type { FeaturedProduct } from '@/services/products/featured-product.service';

const featured = (over: Partial<FeaturedProduct> = {}): FeaturedProduct => ({
  id: 'p1',
  slug: 'desejo',
  name: 'Desejo',
  saleState: 'AVAILABLE',
  availableQuantity: 12,
  ...over,
});

// home-featured-product-hero H1/H2.
describe('HeroProductCta', () => {
  it('links "Adquirir Desejo" to the featured product, as a link (no button inside it)', () => {
    const { container } = render(<HeroProductCta featured={featured()} />);
    expect(screen.getByRole('link', { name: 'Adquirir Desejo' })).toHaveAttribute('href', '/produtos/desejo');
    expect(container.querySelector('a button')).toBeNull();
  });

  it('leads to the catalog when there is no featured product', () => {
    render(<HeroProductCta featured={null} />);
    expect(screen.getByRole('link', { name: 'Adquirir Desejo' })).toHaveAttribute('href', '/produtos');
    expect(screen.queryByTestId('hero-stock')).not.toBeInTheDocument();
  });

  it('shows the remaining units of the current batch', () => {
    render(<HeroProductCta featured={featured()} />);
    expect(screen.getByTestId('hero-stock')).toHaveTextContent('Restam 12 frascos do lote atual');
  });
});

describe('heroStockCopy', () => {
  it('uses the singular for one unit', () => {
    expect(heroStockCopy(featured({ availableQuantity: 1 }))).toBe('Resta 1 frasco do lote atual');
  });

  it('says the batch is sold out', () => {
    expect(heroStockCopy(featured({ saleState: 'OUT_OF_STOCK', availableQuantity: null }))).toBe('Lote esgotado');
  });

  it('shows the pre-sale message', () => {
    expect(heroStockCopy(featured({ saleState: 'PRE_SALE', availableQuantity: 30 }))).toBe('Pré-venda: garanta o seu antes do lançamento');
  });

  it('says nothing without a product', () => {
    expect(heroStockCopy(null)).toBeNull();
  });
});
