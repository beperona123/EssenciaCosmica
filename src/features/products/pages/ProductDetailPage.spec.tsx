import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { StorefrontProductDetail } from '../hooks/useProducts';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

const navigate = jest.fn().mockResolvedValue(undefined);
jest.mock('@/reusable/providers/TransitionProvider', () => ({
  useOptionalTransition: () => ({ navigate, showOverlay: false, pendingHref: null }),
  useTransitionReady: jest.fn(),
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

import { ProductDetailPage } from './ProductDetailPage';
import { ProductNotFound } from './ProductNotFound';

const baseProduct = (over: Partial<StorefrontProductDetail> = {}): StorefrontProductDetail => ({
  id: over.id ?? 'prod-1',
  slug: over.slug ?? 'desejo',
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
});

async function renderLoaded(product: StorefrontProductDetail) {
  render(<ProductDetailPage product={product} />);
  expect(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]).toBeInTheDocument();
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

  it('routes to the cart through TransitionProvider after "Comprar agora" when something is reserved', async () => {
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /comprar agora/i })[0]);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/carrinho'));
    expect(push).not.toHaveBeenCalled();
  });

  it('keeps "Comprar agora" in pending state until cart navigation settles, and double-click makes one reservation', async () => {
    let resolveNav!: () => void;
    navigate.mockImplementation(() => new Promise<void>((r) => { resolveNav = r; }));
    reserve.mockResolvedValue({ batchId: 'b1', granted: 1, requested: 1, expiresAt: 'x', shortfall: 0 });
    await renderLoaded(baseProduct());

    const buyButtons = screen.getAllByRole('button', { name: /comprar agora/i });
    fireEvent.click(buyButtons[0]);
    fireEvent.click(buyButtons[0]);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/carrinho'));
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(buyButtons[0]).toBeDisabled();
    expect(buyButtons[0]).toHaveAttribute('aria-busy', 'true');

    fireEvent.click(buyButtons[0]);
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);

    resolveNav();
    await waitFor(() => expect(buyButtons[0]).not.toBeDisabled());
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

describe('ProductDetailPage server-provided content', () => {
  it('renders name, price and description from props on first render, without fetching', () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;
    render(
      <ProductDetailPage
        product={baseProduct({
          name: 'Desejo',
          description: 'Descrição única do blend.',
          pricing: { basePrice: 120, finalPrice: 99.9, isDiscounted: true, discountPercentage: 17 },
        })}
      />,
    );

    expect(screen.getAllByText('Desejo').length).toBeGreaterThan(0);
    expect(screen.getByText('Descrição única do blend.')).toBeInTheDocument();
    expect(screen.getByText('R$ 99,90')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('ProductNotFound', () => {
  it('renders the not-found state with a link back to the catalog', () => {
    render(<ProductNotFound />);

    expect(screen.getByText('Produto não encontrado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ver todos os produtos/i })).toHaveAttribute('href', '/produtos');
  });
});
