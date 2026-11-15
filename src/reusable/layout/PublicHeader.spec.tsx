import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { PublicHeader } from './PublicHeader';
import { useCartStore } from '@/store/useCartStore';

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

  it('keeps the header visible when the transition overlay is active', () => {
    mockShowOverlay = true;
    render(<PublicHeader animateIntro={false} />);
    const header = document.querySelector('header');
    expect(header).not.toBeNull();
    expect(header).toHaveStyle({ opacity: '1' });
  });
});
