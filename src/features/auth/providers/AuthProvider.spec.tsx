import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { act } from 'react';
import { AuthProvider, useAuth } from './AuthProvider';
import React from 'react';
import { getUserAction } from '@/actions/authActions';

// Componente de teste para consumir o contexto
const TestComponent = () => {
  const { user, isAuthenticated, isLoading, login, logout } = useAuth();

  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'Logged In' : 'Logged Out'}</div>
      <div data-testid="user-name">{user?.firstName || 'None'}</div>
      <div data-testid="loading-status">{isLoading ? 'Loading' : 'Idle'}</div>
      
      <button onClick={() => login('test@example.com', 'password123')}>Login</button>
      <button onClick={() => logout()}>Logout</button>
    </div>
  );
};

describe('AuthProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should initially be unauthenticated (loading state)', async () => {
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
