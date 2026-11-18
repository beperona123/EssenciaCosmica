import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ProductCard } from '../ProductCard';
import type { StorefrontProduct } from '../../hooks/useProducts';

let mockPendingHref: string | null = null;
jest.mock('@/reusable/providers/TransitionProvider', () => ({
  useOptionalTransition: () => ({ navigate: jest.fn(), showOverlay: false, pendingHref: mockPendingHref }),
}));

jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  // Test-only mock standing in for framer-motion's `motion.img` / `motion.div`, not real UI —
  // `next/image` optimization doesn't apply here.
  // eslint-disable-next-line @next/next/no-img-element
  const Img = (props: React.ComponentPropsWithoutRef<'img'>) => <img {...props} alt={props.alt ?? ''} />;
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return {
    motion: new Proxy({}, { get: (_target, prop) => (prop === 'img' ? Img : Div) }),
  };
});

const baseProduct: StorefrontProduct = {
  id: 'prod-1',
  slug: 'desejo',
  name: 'Desejo',
  category: 'Blend de Óleos Essenciais',
  aromaNotesJson: [
    { name: 'Baunilha', description: 'doce' },
    { name: 'Rosa', description: 'floral' },
  ],
  media: { cardImage: 'card.jpg', cardHoverGif: 'hover.gif', galleryImages: [] },
  saleState: 'AVAILABLE',
  availableQuantity: 10,
  pricing: { basePrice: 100, finalPrice: 100, isDiscounted: false },
};

describe('ProductCard', () => {
  it('shows the regular price with no pre-sale badge when AVAILABLE', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByText(/100,00/)).toBeInTheDocument();
    expect(screen.queryByText('Pré-venda')).not.toBeInTheDocument();
  });

  it('shows the pre-sale badge and pre-sale price when PRE_SALE', () => {
    const product: StorefrontProduct = {
      ...baseProduct,
      saleState: 'PRE_SALE',
      pricing: { basePrice: 100, finalPrice: 80, isDiscounted: true, discountPercentage: 20 },
    };
    render(<ProductCard product={product} />);
    expect(screen.getByText('Pré-venda')).toBeInTheDocument();
    expect(screen.getByText(/80,00/)).toBeInTheDocument();
  });

  it('shows the out-of-stock treatment and no price when OUT_OF_STOCK', () => {
    const product: StorefrontProduct = {
      ...baseProduct,
      saleState: 'OUT_OF_STOCK',
      availableQuantity: null,
      pricing: null,
    };
    render(<ProductCard product={product} />);
    expect(screen.getByText('Esgotado')).toBeInTheDocument();
    expect(screen.queryByText(/100,00/)).not.toBeInTheDocument();
  });

  it('renders the aroma names from aromaNotesJson', () => {
    render(<ProductCard product={baseProduct} />);
    expect(screen.getByText('Baunilha • Rosa')).toBeInTheDocument();
  });

  // storefront-links-and-cards U-12: the CTA is the link itself (no <button>
  // inside <a>), and it still shows pending feedback while its href navigates.
  it('shows immediate pending feedback on the CTA link when its href is navigating', () => {
    mockPendingHref = '/produtos/desejo';
    render(<ProductCard product={baseProduct} />);
    const cta = screen.getByRole('link', { name: /conhecer o produto/i });
    expect(cta).toHaveAttribute('href', '/produtos/desejo');
    expect(cta).toHaveAttribute('aria-busy', 'true');
    mockPendingHref = null;
  });

  it('shows the brand placeholder when the product has no card image (C4)', () => {
    const product: StorefrontProduct = { ...baseProduct, media: { cardImage: null, cardHoverGif: null, galleryImages: [] } };
    const { container } = render(<ProductCard product={product} />);
    expect(screen.getByTestId('product-image-placeholder')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('links the name and the image to the product (U-18)', () => {
    render(<ProductCard product={baseProduct} />);
    const links = screen.getAllByRole('link', { name: 'Desejo' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/produtos/desejo');
  });

  it('keeps the card image on hover when the product has no GIF (U-09)', () => {
    const product: StorefrontProduct = { ...baseProduct, media: { ...baseProduct.media, cardHoverGif: null } };
    const { container } = render(<ProductCard product={product} />);
    fireEvent.mouseEnter(container.firstElementChild!);
    expect(screen.getByRole('img', { name: 'Desejo' })).toHaveAttribute('src', 'card.jpg');
  });

  it('plays the GIF on hover when there is one', () => {
    const { container } = render(<ProductCard product={baseProduct} />);
    fireEvent.mouseEnter(container.firstElementChild!);
    expect(screen.getByRole('img', { name: 'Desejo' })).toHaveAttribute('src', 'hover.gif');
  });

  it('nests no button inside a link', () => {
    const { container } = render(<ProductCard product={baseProduct} />);
    expect(container.querySelector('a button, a [role="button"]')).toBeNull();
  });

  it('an out-of-stock card shows "Indisponível" as plain text, not a link (U-08)', () => {
    const product: StorefrontProduct = { ...baseProduct, saleState: 'OUT_OF_STOCK', availableQuantity: null, pricing: null };
    render(<ProductCard product={product} />);
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Indisponível' })).not.toBeInTheDocument();
    expect(screen.getByText('Indisponível').closest('a')).toBeNull();
  });
});

