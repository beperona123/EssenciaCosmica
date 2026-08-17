import { render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { AuthProvider, useAuth } from './AuthProvider';
import React from 'react';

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
  it('should initially be unauthenticated', () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );
    
    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
    expect(screen.getByTestId('user-name').textContent).toBe('None');
    expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
  });

  it('should handle login correctly', async () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    const loginButton = screen.getByText('Login');
    
    // Inicia o login
    act(() => {
      loginButton.click();
    });
    
    expect(screen.getByTestId('loading-status').textContent).toBe('Loading');
    
    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged In');
      expect(screen.getByTestId('user-name').textContent).toBe('Usuário'); // Mock name
      expect(screen.getByTestId('loading-status').textContent).toBe('Idle');
    });
  });

  it('should handle logout correctly', async () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    const loginButton = screen.getByText('Login');
    const logoutButton = screen.getByText('Logout');
    
    // Login primeiro
    act(() => {
      loginButton.click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').textContent).toBe('Logged In');
    });

    // Logout
    act(() => {
      logoutButton.click();
    });

    expect(screen.getByTestId('auth-status').textContent).toBe('Logged Out');
    expect(screen.getByTestId('user-name').textContent).toBe('None');
  });
});
