import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: jest.fn() }),
  usePathname: () => '/login',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
let mockIsAuthenticated = false;
jest.mock('@/features/auth/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: mockIsAuthenticated }),
}));
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));
jest.mock('@/features/auth/components/AuthOutcomeNotice', () => ({ AuthOutcomeNotice: () => null }));
jest.mock('@/features/auth/components/AuthLayout', () => ({
  AuthLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/features/auth/components/LoginForm', () => ({
  LoginForm: ({ onSuccess }: { onSuccess: () => void }) => <button onClick={onSuccess}>entrar</button>,
}));

import LoginPage from './page';

const ORDER = '/perfil/pedidos/order-1';

/** auth "Login returns to the page that required it". */
describe('LoginPage — returnTo', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockReplace.mockClear();
    mockIsAuthenticated = false;
    window.history.replaceState(null, '', `/login?returnTo=${encodeURIComponent(ORDER)}`);
  });
  afterAll(() => window.history.replaceState(null, '', '/'));

  it('a password login lands on the page that asked for it', () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'entrar' }));
    expect(mockPush).toHaveBeenCalledWith(ORDER);
  });

  it('the Google button carries the same destination', () => {
    render(<LoginPage />);
    expect(screen.getByRole('link', { name: /continuar com o google/i })).toHaveAttribute(
      'href',
      `/api/auth/google?returnTo=${encodeURIComponent(ORDER)}`,
    );
  });

  it('a session that resolves after render also goes there, not home', () => {
    mockIsAuthenticated = true;
    render(<LoginPage />);
    expect(mockReplace).toHaveBeenCalledWith(ORDER);
  });

  it('without a returnTo, still goes home', () => {
    window.history.replaceState(null, '', '/login');
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'entrar' }));
    expect(mockPush).toHaveBeenCalledWith('/');
  });
});
