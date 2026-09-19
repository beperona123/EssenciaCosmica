import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { StorefrontProduct } from '../hooks/useProducts';

jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/reusable/layout/Footer', () => ({ Footer: () => null }));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  // Test-only mock standing in for framer-motion's `motion.img`, not real UI —
  // `next/image` optimization doesn't apply here.
  // eslint-disable-next-line @next/next/no-img-element
  const Img = (props: React.ComponentPropsWithoutRef<'img'>) => <img {...props} alt={props.alt ?? ''} />;
  return {
    motion: new Proxy({}, { get: (_t, prop) => (prop === 'img' ? Img : Div) }),
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

const fetchStorefrontProducts = jest.fn();
jest.mock('../hooks/useProducts', () => ({
  fetchStorefrontProducts: (...args: unknown[]) => fetchStorefrontProducts(...args),
}));

import { ProductsPage } from './ProductsPage';

const product = (over: Partial<StorefrontProduct>): StorefrontProduct => ({
  id: over.id ?? 'p1',
  name: over.name ?? 'Desejo',
  category: over.category ?? 'Blend',
  aromaNotesJson: over.aromaNotesJson ?? [{ name: 'Baunilha', description: 'doce' }],
  media: over.media ?? { cardImage: 'a.jpg', cardHoverGif: 'a.gif', galleryImages: [] },
  saleState: over.saleState ?? 'AVAILABLE',
  availableQuantity: over.availableQuantity ?? 10,
  pricing: over.pricing ?? { basePrice: 100, finalPrice: 100, isDiscounted: false },
});

beforeEach(() => {
  fetchStorefrontProducts.mockReset();
});

describe('ProductsPage — live data', () => {
  it('fetches and renders the live product list', async () => {
    fetchStorefrontProducts.mockResolvedValue([
      product({ id: 'p1', name: 'Desejo', category: 'Blend' }),
      product({ id: 'p2', name: 'Calma', category: 'Óleo' }),
    ]);
    render(<ProductsPage />);

    await waitFor(() => expect(screen.getByText('Desejo')).toBeInTheDocument());
    expect(screen.getByText('Calma')).toBeInTheDocument();
  });

  it('filters by search query against name, category, and aroma names', async () => {
    fetchStorefrontProducts.mockResolvedValue([
      product({ id: 'p1', name: 'Desejo', category: 'Blend', aromaNotesJson: [{ name: 'Baunilha', description: '' }] }),
      product({ id: 'p2', name: 'Calma', category: 'Óleo', aromaNotesJson: [{ name: 'Camomila', description: '' }] }),
    ]);
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText('Desejo')).toBeInTheDocument());

    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'camomila' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(screen.queryByText('Desejo')).not.toBeInTheDocument());
    expect(screen.getByText('Calma')).toBeInTheDocument();
  });

  it('shows the empty state when no product matches', async () => {
    fetchStorefrontProducts.mockResolvedValue([product({ id: 'p1', name: 'Desejo' })]);
    render(<ProductsPage />);
    await waitFor(() => expect(screen.getByText('Desejo')).toBeInTheDocument());

    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'nada-encontra-isso' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(screen.getByText('Nenhum produto encontrado.')).toBeInTheDocument());
  });
});
