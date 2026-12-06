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
const toastProductLimit = jest.fn();
jest.mock('@/lib/toast', () => ({
  appToast: { success: (m: string) => toastSuccess(m), error: (m: string) => toastError(m), productLimit: () => toastProductLimit() },
}));

import { ProductDetailPage, formatVolumeMl } from './ProductDetailPage';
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

describe('ProductDetailPage per-product limit (cart-product-limit-feedback)', () => {
  it('shows how many units are already in the cart on the add button', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 2 }];
    await renderLoaded(baseProduct());
    const add = screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0];
    expect(add).toHaveTextContent('2 no carrinho');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows no count while the cart has none of this product', async () => {
    cartItems = [{ productId: 'other', quantity: 3 }];
    await renderLoaded(baseProduct());
    expect(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]).not.toHaveTextContent('no carrinho');
  });

  it('at the limit reads "Limite atingido", shows the notice, and is marked unavailable', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 5 }];
    render(<ProductDetailPage product={baseProduct()} />);

    const add = screen.getAllByRole('button', { name: /limite atingido/i })[0];
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Você chegou no limite de 5 unidades deste produto');
    expect(screen.queryByRole('button', { name: /adicionar ao carrinho/i })).not.toBeInTheDocument();
  });

  it('a tap at the limit shows the limit toast, sends no request and adds nothing', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 5 }];
    render(<ProductDetailPage product={baseProduct()} />);

    fireEvent.click(screen.getAllByRole('button', { name: /limite atingido/i })[0]);

    expect(toastProductLimit).toHaveBeenCalledTimes(1);
    expect(reserve).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('"Comprar agora" at the limit refreshes the hold on the 5 it has, adds nothing and shows no toast', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 5 }];
    reserve.mockResolvedValue({ batchId: 'b1', granted: 5, requested: 5, expiresAt: 'x', shortfall: 0 });
    render(<ProductDetailPage product={baseProduct()} />);

    fireEvent.click(screen.getAllByRole('button', { name: /comprar agora/i })[0]);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/carrinho'));
    expect(reserve).toHaveBeenCalledWith({ productId: 'prod-1', quantity: 5 });
    expect(addItem).not.toHaveBeenCalled();
    expect(toastProductLimit).not.toHaveBeenCalled();
  });

  it('a sixth unit the server refuses for the limit (another tab) shows the limit toast, not the stock sentence', async () => {
    cartItems = [{ productId: 'prod-1', quantity: 4 }];
    reserve.mockResolvedValue({ batchId: 'b1', granted: 4, requested: 5, expiresAt: 'x', shortfall: 1, limitReached: true });
    await renderLoaded(baseProduct());

    fireEvent.click(screen.getAllByRole('button', { name: /adicionar ao carrinho/i })[0]);

    await waitFor(() => expect(toastProductLimit).toHaveBeenCalledTimes(1));
    expect(toastError).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
    expect(updateQuantity).not.toHaveBeenCalled();
  });
});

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

describe('ProductDetailPage heading semantics (fix-heading-semantics)', () => {
  it('renders the product name as an h1', async () => {
    await renderLoaded(baseProduct({ name: 'Desejo' }));
    expect(screen.getAllByRole('heading', { level: 1, name: 'Desejo' }).length).toBeGreaterThanOrEqual(1);
  });
});

describe('ProductDetailPage content section', () => {
  it('shows the volume as "<number> ml" and no net weight', () => {
    render(<ProductDetailPage product={baseProduct({ volume: '10ml', netWeight: '9g' })} />);
    expect(screen.getAllByText('10 ml').length).toBeGreaterThan(0);
    expect(screen.queryByText('Peso líquido')).not.toBeInTheDocument();
    expect(screen.queryByText('9g')).not.toBeInTheDocument();
  });

  it('formats a bare number and keeps text without a number as is', () => {
    expect(formatVolumeMl('30')).toBe('30 ml');
    expect(formatVolumeMl('7,5 ml')).toBe('7,5 ml');
    expect(formatVolumeMl('sob consulta')).toBe('sob consulta');
  });
});
