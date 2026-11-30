import '@testing-library/jest-dom';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PublicHeader } from './PublicHeader';
import { useCartStore } from '@/store/useCartStore';
import { DeferredCartDrawer } from '@/features/checkout/components/DeferredCartDrawer';

jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: false, user: null }),
}));

let mockShowOverlay = false;
jest.mock('@/reusable/providers/TransitionProvider', () => ({
  useTransition: () => ({ showOverlay: mockShowOverlay }),
  useOptionalTransition: () => ({ showOverlay: mockShowOverlay, pendingHref: null }),
}));

jest.mock('./HeaderDropdownWindow', () => ({
  HeaderDropdownWindow: ({ activeMenu }: { activeMenu: string }) => (
    <div data-testid="mock-dropdown" data-active-menu={activeMenu} />
  ),
}));

// perf-home-startup-js: the cart drawer's code loads after the page load; touching or pointing at
// the cart icon starts it early, so the first open does not wait for the download.
describe('PublicHeader warms the deferred cart', () => {
  it('starts loading the cart drawer when the cart icon is touched, pointed at or focused', () => {
    const preload = jest.spyOn(DeferredCartDrawer, 'preload').mockResolvedValue(undefined);
    render(<PublicHeader />);
    const cartButton = screen.getAllByRole('button', { name: 'Abrir carrinho' })[0];

    fireEvent.pointerEnter(cartButton);
    fireEvent.pointerDown(cartButton);
    fireEvent.focus(cartButton);

    expect(preload).toHaveBeenCalledTimes(3);
    preload.mockRestore();
  });
});

describe('PublicHeader cart drawer sync', () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], isCartDrawerOpen: false });
  });

  it('syncs activeMenu with useCartStore isCartDrawerOpen', () => {
    render(<PublicHeader />);
    expect(screen.getAllByTestId('mock-dropdown')[0]).toHaveAttribute('data-active-menu', 'none');

    act(() => {
      useCartStore.getState().openCartDrawer();
    });

    expect(screen.getAllByTestId('mock-dropdown')[0]).toHaveAttribute('data-active-menu', 'cart');

    act(() => {
      useCartStore.getState().closeCartDrawer();
    });

    expect(screen.getAllByTestId('mock-dropdown')[0]).toHaveAttribute('data-active-menu', 'none');
  });
});

// fix-e2e-desktop-cart-drawer-flake: on desktop, hovering opened the menu and a
// click 500 ms or more later toggled it closed again, so a buyer (or Playwright,
// which hovers before it clicks) saw the drawer open and vanish. Menus now open
// and close on click only (the owner's C3 decision in storefront-header-seams-and-menus).
describe('PublicHeader desktop menus open on click only', () => {
  const originalWidth = window.innerWidth;
  beforeEach(() => {
    useCartStore.setState({ items: [], isCartDrawerOpen: false });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
  });

  it.each([
    ['cart', 'header-cart-trigger', 0],
    ['auth', 'profile-menu-trigger', 1],
  ] as const)('%s: hovering opens nothing, and a click after a long hover opens the menu and keeps it open', (menu, testId, index) => {
    render(<PublicHeader />);
    const trigger = screen.getByTestId(testId);
    const dropdown = () => screen.getAllByTestId('mock-dropdown')[index];

    fireEvent.mouseEnter(trigger.parentElement!);
    expect(dropdown()).toHaveAttribute('data-active-menu', 'none');

    act(() => {
      jest.advanceTimersByTime(800);
    });
    fireEvent.click(trigger);
    expect(dropdown()).toHaveAttribute('data-active-menu', menu);

    act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(dropdown()).toHaveAttribute('data-active-menu', menu);

    fireEvent.click(trigger);
    expect(dropdown()).toHaveAttribute('data-active-menu', 'none');
  });
});

// storefront-header-seams-and-menus C3: the open menu shows an active state,
// announced to assistive tech; Enter toggles it like a click. M-05: the drawer's
// paper texture is preloaded with the page so its first open is never black.
describe('PublicHeader menu state and drawer texture', () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], isCartDrawerOpen: false });
  });

  it('marks the open menu as expanded and toggles it with Enter', async () => {
    const user = userEvent.setup();
    render(<PublicHeader />);
    const cart = screen.getByTestId('header-cart-trigger');
    expect(cart).toHaveAttribute('aria-expanded', 'false');

    cart.focus();
    await user.keyboard('{Enter}');
    expect(cart).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('profile-menu-trigger')).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{Enter}');
    expect(cart).toHaveAttribute('aria-expanded', 'false');
  });

  it('fetches the drawer paper texture once the page has loaded, not alongside the first screen', () => {
    const fetched: string[] = [];
    const srcSetter = jest
      .spyOn(HTMLImageElement.prototype, 'src', 'set')
      .mockImplementation((value: string) => {
        fetched.push(value);
      });
    try {
      jest.useFakeTimers();
      render(<PublicHeader />);
      expect(document.head.querySelector('link[rel="preload"][href="/images/cloth_tile_texture.webp"]')).toBeNull();
      act(() => {
        jest.runOnlyPendingTimers();
      });
      expect(fetched).toContain('/images/cloth_tile_texture.webp');
    } finally {
      jest.useRealTimers();
      srcSetter.mockRestore();
    }
  });
});

describe('PublicHeader paper', () => {
  beforeEach(() => {
    mockShowOverlay = false;
  });

  it('draws the torn header paper at a fixed height per device, not at the window height', () => {
    render(<PublicHeader />);
    const paper = screen.getByTestId('header-paper');
    // `--header-paper-h` is set per breakpoint in globals.css. Tied to 100vh, the torn edge sank
    // lower on tall screens (169px on a 1180px tablet vs 129px on a 900px desktop) and the cart
    // panel, positioned from a fixed offset, ended up over it.
    expect(paper).toHaveClass('h-[var(--header-paper-h)]');
    expect(paper).not.toHaveClass('h-[100vh]');
  });

  // storefront-home-css-intro: the home's header intro is CSS, so the server HTML never hides it
  // until the app hydrates.
  it('server-renders the intro header without a hidden start state', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(<PublicHeader animateIntro />);
    const header = host.querySelector('header');
    expect(header).not.toBeNull();
    expect(header!.getAttribute('style') ?? '').not.toMatch(/opacity:\s*0/);
  });

  it('keeps the header visible when the transition overlay is active', () => {
    mockShowOverlay = true;
    render(<PublicHeader animateIntro={false} />);
    const header = document.querySelector('header');
    expect(header).not.toBeNull();
    expect(header).not.toHaveStyle({ opacity: '0' });
    expect(header).not.toHaveClass('header-intro');
  });
});
