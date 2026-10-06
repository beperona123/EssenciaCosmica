import '@testing-library/jest-dom';
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { ProfileShell } from './ProfileShell';

/**
 * `profile-field-edit-state` D7: the proxy sends a complete profile away from
 * `/completar-perfil`, so `/perfil/*` must not send one there on a stale
 * in-memory flag (e.g. the profile was completed in another tab) — the two
 * redirects would bounce forever. The shell re-reads the session first.
 * `profile-routes-and-order-payment` D1: both redirects carry the current path
 * as `returnTo`, so the buyer comes back to the section they asked for.
 */

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/perfil/pedidos/abc',
  useSearchParams: () => new URLSearchParams('page=2'),
}));

let mockIsAuthenticated = true;
let mockFreshIsComplete = true;
const mockRefreshUser = jest.fn();
jest.mock('@/features/auth/providers/AuthProvider', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useState } = require('react');
  return {
    useAuth: () => {
      const [user, setUser] = useState({ firstName: 'Marina', isProfileComplete: false, authProvider: 'LOCAL' });
      return {
        user: mockIsAuthenticated ? user : null,
        isAuthenticated: mockIsAuthenticated,
        isLoading: false,
        logout: jest.fn(),
        refreshUser: async () => {
          mockRefreshUser();
          setUser({ firstName: 'Marina', isProfileComplete: mockFreshIsComplete, authProvider: 'LOCAL' });
        },
      };
    },
  };
});
jest.mock('@/reusable/layout/PublicHeader', () => ({ PublicHeader: () => null }));

const RETURN_TO = encodeURIComponent('/perfil/pedidos/abc?page=2');

describe('ProfileShell — redirects', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockRefreshUser.mockClear();
    mockIsAuthenticated = true;
  });

  it('sends a signed-out visitor to login, returning to the same section', async () => {
    mockIsAuthenticated = false;
    render(<ProfileShell><div /></ProfileShell>);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/login?returnTo=${RETURN_TO}`));
  });

  it('re-reads the session first, and stays when the profile is in fact complete', async () => {
    mockFreshIsComplete = true;
    render(<ProfileShell><div /></ProfileShell>);

    await waitFor(() => expect(mockRefreshUser).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('/completar-perfil'));
  });

  it('still sends a really incomplete profile to /completar-perfil, once, returning to the same section', async () => {
    mockFreshIsComplete = false;
    render(<ProfileShell><div /></ProfileShell>);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/completar-perfil?returnTo=${RETURN_TO}`));
    expect(mockRefreshUser).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
