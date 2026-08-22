import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { SecuritySection } from '../SecuritySection';

describe('SecuritySection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders initial state correctly', () => {
    render(<SecuritySection />);
    
    expect(screen.getByText('Deseja redefinir sua senha?')).toBeInTheDocument();
    expect(screen.getByText('Redefinir senha')).toBeInTheDocument();
  });

  it('progresses to step 1 (current password) when clicking reset', () => {
    render(<SecuritySection />);
    
    fireEvent.click(screen.getByText('Redefinir senha'));
    
    expect(screen.getByText('Digite sua senha atual')).toBeInTheDocument();
    expect(screen.getByText('Continuar')).toBeInTheDocument();
  });

  it('progresses to step 2 (new password) after entering current password', async () => {
    render(<SecuritySection />);
    
    fireEvent.click(screen.getByText('Redefinir senha'));
    
    const currentPasswordInput = screen.getByPlaceholderText('Sua senha atual');
    fireEvent.change(currentPasswordInput, { target: { value: 'Senha@123' } });
    
    fireEvent.submit(screen.getByText('Continuar').closest('form')!);
    
    await waitFor(() => {
      expect(screen.getByText('Digite sua nova senha')).toBeInTheDocument();
      expect(screen.getByText('Alterar senha')).toBeInTheDocument();
    });
  });

  it('opens confirmation modal on submitting new password', async () => {
    render(<SecuritySection />);
    
    // Step 0
    fireEvent.click(screen.getByText('Redefinir senha'));
    
    // Step 1
    const currentPasswordInput = screen.getByPlaceholderText('Sua senha atual');
    fireEvent.change(currentPasswordInput, { target: { value: 'Senha@123' } });
    fireEvent.submit(screen.getByText('Continuar').closest('form')!);
    
    // Step 2
    await waitFor(() => {
      expect(screen.getByText('Digite sua nova senha')).toBeInTheDocument();
    });
    
    const newPasswordInput = screen.getByPlaceholderText('Sua nova senha');
    const confirmPasswordInput = screen.getByPlaceholderText('Confirme a nova senha');
    
    fireEvent.change(newPasswordInput, { target: { value: 'NovaSenha@123' } });
    fireEvent.change(confirmPasswordInput, { target: { value: 'NovaSenha@123' } });
    
    fireEvent.submit(screen.getByText('Alterar senha').closest('form')!);
    
    await waitFor(() => {
      expect(screen.getByText('Alterar senha?')).toBeInTheDocument();
    });
  });
});
