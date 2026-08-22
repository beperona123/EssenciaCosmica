import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { RegisterFlow } from '../RegisterFlow';
import { AuthProvider } from '@/features/auth/providers/AuthProvider';

describe('RegisterFlow', () => {
  const setup = () => {
    return render(
      <AuthProvider>
        <RegisterFlow />
      </AuthProvider>
    );
  };

  it('renders the initial email step', () => {
    setup();
    expect(screen.getByText('Crie sua conta')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/e-mail/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cadastrar Email/i })).toBeInTheDocument();
  });

  it('progresses to code confirmation step on valid email and can go back', async () => {
    setup();
    const emailInput = screen.getByPlaceholderText(/e-mail/i);
    const submitBtn = screen.getByRole('button', { name: /Cadastrar Email/i });

    await userEvent.type(emailInput, 'test@example.com');
    await userEvent.click(submitBtn);

    // After async form submission, it should show success modal
    await waitFor(() => {
      expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument();
    });

    const confirmBtn = screen.getByRole('button', { name: /ok/i });
    await userEvent.click(confirmBtn);

    // Should be on code step
    await waitFor(() => {
      expect(screen.getByText('Insira o Código')).toBeInTheDocument();
    });

    // Should have a back button
    const backBtn = screen.getByRole('button', { name: /voltar/i });
    expect(backBtn).toBeInTheDocument();

    await userEvent.click(backBtn);

    // Should be back to email step
    await waitFor(() => {
      expect(screen.getByText('Crie sua conta')).toBeInTheDocument();
    });
  });
});
