import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthProvider';
import React from 'react';
import { getUserAction } from '@/actions/authActions';

// Componente de teste para consumir o contexto
const TestComponent = () => {
  const { user, isAuthenticated, isLoading, login, logout, refreshUser } = useAuth();

  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'Logged In' : 'Logged Out'}</div>
      <div data-testid="user-name">{user?.firstName || 'None'}</div>
      <div data-testid="loading-status">{isLoading ? 'Loading' : 'Idle'}</div>
      
      <button onClick={() => login('test@example.com', 'password123')}>Login</button>
      <button onClick={() => logout()}>Logout</button>
      <button onClick={() => void refreshUser()}>Refresh</button>
    </div>
  );
};

describe('AuthProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.cookie = 'hasSession=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('does not call getUserAction on mount or pathname navigation when hasSession=1 is absent', async () => {
    const navigation = jest.requireMock('next/navigation') as { usePathname: () => string };
    const originalUsePathname = navigation.usePathname;
    let pathname = '/';
    navigation.usePathname = () => pathname;

    try {
      const { rerender } = render(
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
      });
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
      expect(getUserAction).not.toHaveBeenCalled();

      pathname = '/produtos';
      rerender(
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      );
      await act(async () => {});

      expect(getUserAction).not.toHaveBeenCalled();
    } finally {
      navigation.usePathname = originalUsePathname;
    }
  });

  it('calls getUserAction once on mount when hasSession=1 is present', async () => {
    document.cookie = 'hasSession=1; path=/';
    (getUserAction as jest.Mock).mockResolvedValueOnce({ userId: 'u1', firstName: 'Maria', role: 'CUSTOMER' });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    expect(screen.getByTestId('loading-status').textContent).toBe('Loading');

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged In');
      expect(screen.getByTestId('user-name').textContent).toBe('Maria');
      expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
    });
    expect(getUserAction).toHaveBeenCalledTimes(1);
  });

  it('should initially be unauthenticated (loading state)', async () => {
    document.cookie = 'hasSession=1; path=/';
    (getUserAction as jest.Mock).mockResolvedValueOnce(null);
    
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // It starts as Loading now because it fetches the session on mount
    expect(screen.getByTestId('loading-status').textContent).toBe('Loading');
    
    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
      expect(screen.getByTestId('user-name').textContent).toBe('None');
      expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
    });
  });

  it('should handle login correctly', async () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
    });

    const loginButton = screen.getByText('Login');
    fireEvent.click(loginButton);

    expect(screen.getByTestId('loading-status').textContent).toBe('Loading');

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged In');
      expect(screen.getByTestId('user-name').textContent).toBe('User'); // Mock name in actions mock is "User"
      expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
    });
  });

  it('should handle logout correctly', async () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Simulate login first
    const loginButton = screen.getByText('Login');
    fireEvent.click(loginButton);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged In');
    });

    // Logout
    const logoutButton = screen.getByText('Logout');
    fireEvent.click(logoutButton);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
      expect(screen.getByTestId('user-name').textContent).toBe('None');
    });
  });
});

// `session-state-consistency` D6: the proxy can refresh the session on any
// navigation; a provider that believes the visitor is signed out re-reads it.
describe('AuthProvider — re-reads the session after navigation while signed out', () => {
  const navigation = jest.requireMock('next/navigation') as { usePathname: () => string };
  const originalUsePathname = navigation.usePathname;
  let pathname = '/';

  beforeEach(() => {
    jest.clearAllMocks();
    document.cookie = 'hasSession=1; path=/';
    pathname = '/';
    navigation.usePathname = () => pathname;
  });
  afterEach(() => {
    document.cookie = 'hasSession=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });
  afterAll(() => {
    navigation.usePathname = originalUsePathname;
  });

  const tree = () => (
    <AuthProvider>
      <TestComponent />
    </AuthProvider>
  );

  it('picks up a session the proxy refreshed during the navigation', async () => {
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount: the access token had expired
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' });
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));
    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');

    pathname = '/produtos';
    rerender(tree());

    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));
    expect(getUserAction).toHaveBeenCalledTimes(2);
  });

  it('a slow guest re-read that finds no session never signs out a buyer who just logged in', async () => {
    let resolveReRead: (payload: null) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveReRead = resolve; })) // navigation re-read, in flight
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }); // login()
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    pathname = '/login';
    rerender(tree());
    fireEvent.click(screen.getByText('Login'));
    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));

    await act(async () => resolveReRead(null));
    expect(screen.getByTestId('user-name').textContent).toBe('Bernardo');
  });

  it('a failing re-read (e.g. a stale Server Action) is swallowed, leaving the guest state', async () => {
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('Failed to find Server Action'));
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    pathname = '/produtos';
    rerender(tree());

    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it('a failing first read still finishes loading, so later navigations can re-sync', async () => {
    (getUserAction as jest.Mock)
      .mockRejectedValueOnce(new Error('network blip')) // mount
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' });
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    pathname = '/produtos';
    rerender(tree());

    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));
  });

  it('a re-read still in flight when the buyer logs out never signs them back in', async () => {
    let resolveReRead: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveReRead = resolve; }));
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    pathname = '/produtos';
    rerender(tree());
    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Logout'));
    await act(async () => {});

    await act(async () => resolveReRead({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }));
    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it('a re-read that starts while the logout request is still in flight is discarded too', async () => {
    const axios = (jest.requireMock('axios') as { default: { post: jest.Mock } }).default;
    let finishLogoutPost: () => void = () => {};
    axios.post.mockReturnValueOnce(new Promise((resolve) => { finishLogoutPost = () => resolve({ data: {} }); }));
    let resolveReRead: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveReRead = resolve; }));
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    fireEvent.click(screen.getByText('Logout')); // POST pending
    pathname = '/produtos';
    rerender(tree()); // a navigation starts a re-read under the post-bump generation
    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(2));
    await act(async () => finishLogoutPost());
    await act(async () => resolveReRead({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }));

    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it('a refreshUser() still in flight at logout does not sign the buyer back in', async () => {
    let resolveRefresh: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve; }));
    render(tree());
    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));

    fireEvent.click(screen.getByText('Refresh'));
    fireEvent.click(screen.getByText('Logout'));
    await waitFor(() => expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out'));
    await act(async () => resolveRefresh({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }));

    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it('a slow mount read that lands mid-login does not end the login\'s loading state', async () => {
    const axios = (jest.requireMock('axios') as { default: { post: jest.Mock } }).default;
    let finishLoginPost: () => void = () => {};
    axios.post.mockReturnValueOnce(new Promise((resolve) => { finishLoginPost = () => resolve({ data: {} }); }));
    let resolveMount: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockReturnValueOnce(new Promise((resolve) => { resolveMount = resolve; }))
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' });
    render(tree());

    fireEvent.click(screen.getByText('Login'));
    await act(async () => resolveMount(null));
    expect(screen.getByTestId('loading-status').textContent).toBe('Loading');

    await act(async () => finishLoginPost());
    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));
    expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
  });

  it('a logout during the slow mount read still ends loading', async () => {
    let resolveMount: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { resolveMount = resolve; }));
    render(tree());

    fireEvent.click(screen.getByText('Logout'));
    await act(async () => resolveMount({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }));

    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));
    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it("a login's own read is discarded if the buyer logged out while it was in flight", async () => {
    let resolveLoginRead: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveLoginRead = resolve; }));
    render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    fireEvent.click(screen.getByText('Login'));
    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Logout'));
    await act(async () => {});
    await act(async () => resolveLoginRead({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }));

    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
  });

  it('a navigation after a logout starts a fresh re-read rather than reusing a stale in-flight one', async () => {
    let resolveStale: (payload: unknown) => void = () => {};
    (getUserAction as jest.Mock)
      .mockResolvedValueOnce(null) // mount
      .mockReturnValueOnce(new Promise((resolve) => { resolveStale = resolve; })) // re-read #1, stale after logout
      .mockResolvedValueOnce({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' }); // re-read #2
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('loading-status').textContent).toBe('Idle'));

    pathname = '/produtos';
    rerender(tree());
    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Logout'));
    await act(async () => {});

    pathname = '/login';
    rerender(tree());

    await waitFor(() => expect(getUserAction).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));
    await act(async () => resolveStale(null));
  });

  it('does not re-read the session on navigation while signed in', async () => {
    (getUserAction as jest.Mock).mockResolvedValue({ userId: 'u1', firstName: 'Bernardo', role: 'CUSTOMER' });
    const { rerender } = render(tree());
    await waitFor(() => expect(screen.getByTestId('user-name').textContent).toBe('Bernardo'));

    pathname = '/produtos';
    rerender(tree());

    await waitFor(() => expect(screen.getByTestId('auth-status').textContent).toBe('Logged In'));
    expect(getUserAction).toHaveBeenCalledTimes(1);
  });
});
