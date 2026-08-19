import '@testing-library/jest-dom';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React, { act } from 'react';
import { AuthProvider, useAuth } from '@/features/auth/providers/AuthProvider';
import { PublicHeader } from './PublicHeader';

// Helper mock para realizar login durante os testes
const LoginHelper = () => {
  const { login } = useAuth();
  return (
    <button onClick={() => login('test@example.com', 'password')} data-testid="login-helper">
      Force Login
    </button>
  );
};

// Mock para navegação do next/link
jest.mock('next/link', () => {
  return ({ children, href }: any) => <a href={href}>{children}</a>;
});

// Mock the canvas stitched image hooks to avoid WebGL errors in jsdom
jest.mock('@/hooks/useStitchedImage', () => ({
  useStitchedImage: () => null
}));

describe('PublicHeader Integration', () => {
  it('should render correct options when user is logged out', () => {
    render(
      <AuthProvider>
        <PublicHeader />
      </AuthProvider>
    );

    // Deve mostrar o botão de perfil
    const profileBtn = screen.getByTestId('profile-menu-trigger');
    expect(profileBtn).toBeInTheDocument();
    
    // Clica no perfil
    fireEvent.click(profileBtn);

    // Deve exibir o menu com Entrar e Criar uma conta
    expect(screen.getByText('Entrar')).toBeInTheDocument();
    expect(screen.getByText('Criar uma conta')).toBeInTheDocument();
    // Não deve exibir "Sair"
    expect(screen.queryByText('Sair')).not.toBeInTheDocument();
  });

  it('should render correct options when user is logged in', async () => {
    render(
      <AuthProvider>
        <PublicHeader />
        <LoginHelper />
      </AuthProvider>
    );

    // Faz o login
    const loginBtn = screen.getByTestId('login-helper');
    act(() => {
      loginBtn.click();
    });

    // Espera o mock do login resolver
    await waitFor(() => {
      // O nome do usuário (Usuário) deve estar visível no desktop (ou no menu)
      expect(screen.getByText(/Usuário/i)).toBeInTheDocument();
    });

    // Clica no perfil (que agora contém o ícone e o nome juntos)
    const profileBtn = screen.getByTestId('profile-menu-trigger');
    fireEvent.click(profileBtn);

    // Deve exibir o menu de usuário logado
    await waitFor(() => {
      expect(screen.getByText('Acesso à conta')).toBeInTheDocument();
      expect(screen.getByText('Sair')).toBeInTheDocument();
      expect(screen.queryByText('Entrar')).not.toBeInTheDocument();
    });
  });
});
