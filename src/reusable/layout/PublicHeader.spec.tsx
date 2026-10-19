import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { PublicHeader } from './PublicHeader';
import { useCartStore } from '@/store/useCartStore';

jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: false, user: null }),
}));

jest.mock('@/reusable/providers/TransitionProvider', () => ({
  useTransition: () => ({ showOverlay: false }),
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
