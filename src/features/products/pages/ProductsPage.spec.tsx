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

describe('ProductsPage — server-provided data', () => {
  it('renders the product list from props on first render, without fetching', () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;
    render(<ProductsPage products={[
      product({ id: 'p1', name: 'Desejo', category: 'Blend' }),
      product({ id: 'p2', name: 'Calma', category: 'Óleo' }),
    ]} />);

    expect(screen.getByText('Desejo')).toBeInTheDocument();
    expect(screen.getByText('Calma')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 100,00')).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('filters by search query against name, category, and aroma names', async () => {
    render(<ProductsPage products={[
      product({ id: 'p1', name: 'Desejo', category: 'Blend', aromaNotesJson: [{ name: 'Baunilha', description: '' }] }),
      product({ id: 'p2', name: 'Calma', category: 'Óleo', aromaNotesJson: [{ name: 'Camomila', description: '' }] }),
    ]} />);
    expect(screen.getByText('Desejo')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'camomila' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(screen.queryByText('Desejo')).not.toBeInTheDocument());
    expect(screen.getByText('Calma')).toBeInTheDocument();
  });

  it('shows the empty state when no product matches', async () => {
    render(<ProductsPage products={[product({ id: 'p1', name: 'Desejo' })]} />);
    expect(screen.getByText('Desejo')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'nada-encontra-isso' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(screen.getByText('Nenhum produto encontrado.')).toBeInTheDocument());
  });
});

describe('ProductsPage — loading, empty and error states', () => {
  it('shows a loading state instead of the empty message when isLoading is true', () => {
    render(<ProductsPage products={[]} isLoading />);

    expect(screen.getByText(/carregando produtos/i)).toBeInTheDocument();
    expect(screen.queryByText('Nenhum produto encontrado.')).not.toBeInTheDocument();
  });

  it('shows an error state with "Tentar novamente" instead of the empty message when hasError is true', () => {
    const onRetry = jest.fn();
    render(<ProductsPage products={[]} hasError onRetry={onRetry} />);

    expect(screen.getByText(/não foi possível carregar os produtos/i)).toBeInTheDocument();
    expect(screen.queryByText('Nenhum produto encontrado.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
