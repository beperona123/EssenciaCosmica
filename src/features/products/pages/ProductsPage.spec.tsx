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
  slug: over.slug ?? 'desejo',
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

describe('ProductsPage — robust search (storefront-live-data "Robust catalog search")', () => {
  // The older search tests only used lower-case, unaccented words that matched exactly one
  // product, so accent handling and match ordering were never exercised.
  const catalog = [
    product({ id: 'out', name: 'Lavanda', saleState: 'OUT_OF_STOCK', availableQuantity: 0 }),
    product({ id: 'contains', name: 'Óleo de Lavanda' }),
    product({ id: 'starts', name: 'Lavanda Cósmica' }),
  ];

  it('Scenario: an unaccented query finds accented text and orders by availability then relevance', () => {
    render(<ProductsPage products={catalog} />);
    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'oleo' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByText('Óleo de Lavanda')).toBeInTheDocument();
    expect(screen.queryByText('Lavanda Cósmica')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'lavanda' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Lavanda Cósmica')).toBeLessThan(text.indexOf('Óleo de Lavanda'));
    expect(text.indexOf('Óleo de Lavanda')).toBeLessThan(text.lastIndexOf('Lavanda'));
  });

  it('Scenario: emptying the field restores the whole list without pressing Enter', () => {
    render(<ProductsPage products={catalog} />);
    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    fireEvent.change(input, { target: { value: 'cosmica' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.queryByText('Óleo de Lavanda')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '' } });

    expect(screen.getByText('Óleo de Lavanda')).toBeInTheDocument();
    expect(screen.getByText('Lavanda Cósmica')).toBeInTheDocument();
  });

  it('rapid repeated submits settle on the last query', () => {
    render(<ProductsPage products={catalog} />);
    const input = screen.getByPlaceholderText(/Pesquisar produtos/i);
    for (const value of ['o', 'ol', 'oleo', 'cosmica']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.click(screen.getByLabelText('Pesquisar'));
    }
    expect(screen.getByText('Lavanda Cósmica')).toBeInTheDocument();
    expect(screen.queryByText('Óleo de Lavanda')).not.toBeInTheDocument();
  });

  it('keeps the incoming browse order when no query is set', () => {
    render(<ProductsPage products={catalog} />);
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Lavanda Cósmica')).toBeGreaterThan(text.indexOf('Óleo de Lavanda'));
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
