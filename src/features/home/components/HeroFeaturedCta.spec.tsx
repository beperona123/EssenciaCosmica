import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';

const mockConnection = jest.fn(async () => undefined);
const mockGetFeaturedProduct = jest.fn();

jest.mock('next/server', () => ({ connection: () => mockConnection() }));
jest.mock('@/services/products/featured-product.service', () => ({
  getFeaturedProduct: (slugs: readonly string[]) => mockGetFeaturedProduct(slugs),
}));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

import { HeroFeaturedCta, HeroCtaPlaceholder } from './HeroFeaturedCta';

// home-hero "The hero is visible in the first paint": only the CTA waits for the request.
describe('HeroFeaturedCta', () => {
  beforeEach(() => jest.clearAllMocks());

  it('resolves the featured product per request and links to it', async () => {
    mockGetFeaturedProduct.mockResolvedValue({ id: 'p1', slug: 'desejo', name: 'Desejo', saleState: 'AVAILABLE', availableQuantity: 3 });

    render(await HeroFeaturedCta());

    expect(mockConnection).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Adquirir Desejo' })).toHaveAttribute('href', '/produtos/desejo');
    expect(screen.getByTestId('hero-stock')).toBeInTheDocument();
  });

  it('placeholder keeps the space but offers no link before the product arrives', () => {
    const { container } = render(<HeroCtaPlaceholder />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  });
});
