import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { StorefrontProductDetail } from '../hooks/useProducts';

const push = jest.fn();
let paramId = 'prod-1';
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: paramId }),
  useRouter: () => ({ push }),
}));

jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/reusable/ui/RoughCard', () => ({
  RoughCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/reusable/ui/TransitionLink', () => ({
  TransitionLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
jest.mock('framer-motion', () => {
  const Div = (props: React.ComponentPropsWithoutRef<'div'>) => <div {...props} />;
  return { motion: new Proxy({}, { get: () => Div }) };
});
jest.mock('next/image', () => ({
  __esModule: true,
  // This mock IS the `next/image` replacement for jsdom — the plain `<img>` is
  // the point, not something to swap for `next/image`.
  // eslint-disable-next-line @next/next/no-img-element
  default: (props: React.ComponentPropsWithoutRef<'img'>) => <img {...props} alt={props.alt ?? ''} />,
}));

const addItem = jest.fn();
const updateQuantity = jest.fn();
const openCartDrawer = jest.fn();
let cartItems: Array<{ productId: string; quantity: number }> = [];
jest.mock('@/store/useCartStore', () => ({
  useCartStore: () => ({ addItem, updateQuantity, openCartDrawer, items: cartItems }),
}));

const reserve = jest.fn();
jest.mock('@/features/checkout/hooks/useCartReservations', () => ({
  useCartReservations: () => ({ reserve }),
}));

const toastSuccess = jest.fn();
const toastError = jest.fn();
jest.mock('@/lib/toast', () => ({ appToast: { success: (m: string) => toastSuccess(m), error: (m: string) => toastError(m) } }));

const fetchStorefrontProduct = jest.fn();
jest.mock('../hooks/useProducts', () => ({
  fetchStorefrontProduct: (...args: unknown[]) => fetchStorefrontProduct(...args),
}));

import { ProductDetailPage } from './ProductDetailPage';

const baseProduct = (over: Partial<StorefrontProductDetail> = {}): StorefrontProductDetail => ({
  id: over.id ?? 'prod-1',
  name: over.name ?? 'Desejo',
  category: over.category ?? 'Blend de Óleos Essenciais',
  aromaNotesJson: over.aromaNotesJson ?? [{ name: 'Lavanda', description: 'Calmante.' }],
  media: over.media ?? { cardImage: 'a.jpg', cardHoverGif: 'a.gif', galleryImages: ['a.jpg', 'b.jpg'] },
  saleState: over.saleState ?? 'AVAILABLE',
  availableQuantity: over.availableQuantity ?? 10,
  pricing: over.pricing ?? { basePrice: 100, finalPrice: 100, isDiscounted: false },
  description: over.description ?? 'Uma descrição de teste.',
  volume: over.volume ?? '10ml',
  netWeight: over.netWeight ?? '9g',
  ritualGuidance: over.ritualGuidance ?? 'Aplique respirando fundo.',
  ingredients: over.ingredients ?? 'Óleos vegetais e essenciais.',
  compositionInci: over.compositionInci ?? 'Lavandula angustifolia oil',
  precautions: over.precautions ?? 'Evite contato com os olhos.',
  ritualPrePhrase: over.ritualPrePhrase ?? 'Antes de aplicar,',
  ritualPhrase: over.ritualPhrase ?? 'respire fundo.',
  ritualComplementaryText: over.ritualComplementaryText ?? 'Que seja.',
});

beforeEach(() => {
  jest.clearAllMocks();
  cartItems = [];
  paramId = 'prod-1';
});

async function renderLoaded(product: StorefrontProductDetail) {
  fetchStorefrontProduct.mockResolvedValue(product);
  render(<ProductDetailPage />);
  await waitFor(() => expect(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]).toBeInTheDocument());
}

describe('ProductDetailPage add-to-cart reservation', () => {
  it('reserves one unit and adds it on a full grant', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() =>
      expect(reserve).toHaveBeenCalledWith({ productId: 'prod-1', quantity: 1 }),
    );
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({ productId: 'prod-1', quantity: 1 }));
    expect(toastSuccess).toHaveBeenCalledWith('Produto adicionado ao carrinho!');
    expect(openCartDrawer).toHaveBeenCalled();
  });

  it('shows "Apenas N unidades disponíveis" and does not add when the grant is 0', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 0, requested: 1, expiresAt: null, shortfall: 1 });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Apenas 0 unidades disponíveis'));
    expect(addItem).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('caps an existing line at the granted amount instead of adding more', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 2 }];
    reserve.mockResolvedValue({ batchId: 'b1', granted: 2, requested: 3, expiresAt: 'x', shortfall: 1 });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() =>
      expect(reserve).toHaveBeenCalledWith({ productId: 'prod-1', quantity: 3 }),
    );
    expect(toastError).toHaveBeenCalledWith('Apenas 2 unidades disponíveis');
    expect(addItem).not.toHaveBeenCalled();
    expect(updateQuantity).not.toHaveBeenCalled();
  });

  it('routes to the cart after "Comprar agora" when something is reserved', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /comprar agora/i })[0]);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/carrinho'));
  });

  it('single-fires: a double-tap while the reservation is in flight issues one reserve and one add', async () => {
    let resolveReserve!: (v: unknown) => void;
    reserve.mockImplementation(
      () => new Promise((r) => { resolveReserve = r; }),
    );
    await renderLoaded(baseProduct());

    const btn = screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0];
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);

    expect(reserve).toHaveBeenCalledTimes(1);

    resolveReserve({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(1));
    expect(reserve).toHaveBeenCalledTimes(1);
  });
});

describe('ProductDetailPage unknown id', () => {
  it('renders a not-found state, not another product', async () => {
    paramId = 'nope-does-not-exist';
    fetchStorefrontProduct.mockResolvedValue(null);
    render(<ProductDetailPage />);

    await waitFor(() => expect(screen.getByText('Produto não encontrado')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /ver todos os produtos/i })).toHaveAttribute('href', '/produtos');
    expect(screen.queryByRole('button', { name: /adicionar ao carrinho/i })).not.toBeInTheDocument();
  });
});

describe('ProductDetailPage — descriptive content always renders (product-content-completeness)', () => {
  it('renders every descriptive block for a fully-populated product', async () => {
    await renderLoaded(baseProduct());

    expect(screen.getAllByText('Aplique respirando fundo.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Óleos vegetais e essenciais.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Lavandula angustifolia oil').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Evite contato com os olhos.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Lavanda').length).toBeGreaterThan(0);
    expect(screen.getByText('Calmante.')).toBeInTheDocument();
    expect(screen.getByText('Antes de aplicar,')).toBeInTheDocument();
    expect(screen.getByText('respire fundo.')).toBeInTheDocument();
    expect(screen.getByText('Que seja.')).toBeInTheDocument();
    expect(screen.getAllByText('Notas de aroma').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ritual').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Conteúdo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Modo de Uso').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Precauções').length).toBeGreaterThan(0);
  });

  it('always renders the desktop bottom info card (Conteúdo/Modo de Uso/Precauções section)', async () => {
    await renderLoaded(baseProduct());
    // Two renders of "Conteúdo" are expected: the mobile-only block and the
    // desktop bottom info card — both always present now that the fields
    // that used to gate them can no longer be null through the real API.
    expect(screen.getAllByText('Conteúdo').length).toBe(2);
  });

  it('renders both volume and net weight in the Conteúdo block, and never the shipping weight', async () => {
    await renderLoaded(baseProduct({ volume: '30ml', netWeight: '50g' }));
    // Both fields render (mobile + desktop copies of the block).
    expect(screen.getAllByText('30ml').length).toBe(2);
    expect(screen.getAllByText('50g').length).toBe(2);
    expect(screen.getAllByText('Peso líquido').length).toBe(2);
    // `weightGrams` (packaged shipping weight) is not part of the storefront
    // type and must never surface — assert none of its admin-only wording leaks in.
    expect(screen.queryByText(/peso \(g\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/peso bruto/i)).not.toBeInTheDocument();
  });
});
