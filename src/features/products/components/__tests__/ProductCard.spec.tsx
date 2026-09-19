import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductCard } from '../ProductCard';
import type { StorefrontProduct } from '../../hooks/useProducts';

jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  // Test-only mock standing in for framer-motion's `motion.img`, not real UI —
  // `next/image` optimization doesn't apply here.
  // eslint-disable-next-line @next/next/no-img-element
  const Img = (props: React.ComponentPropsWithoutRef<'img'>) => <img {...props} alt={props.alt ?? ''} />;
  return { motion: new Proxy({}, { get: () => Img }) };
});

const baseProduct: StorefrontProduct = {
  id: 'prod-1',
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
});
