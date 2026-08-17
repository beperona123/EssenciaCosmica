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
    expect(screen.getByRole('button', { name: /Cadastrar meu e-mail/i })).toBeInTheDocument();
  });

  it('progresses to code confirmation step on valid email', async () => {
    setup();
    const emailInput = screen.getByPlaceholderText(/e-mail/i);
    const submitBtn = screen.getByRole('button', { name: /Cadastrar meu e-mail/i });

    await userEvent.type(emailInput, 'test@example.com');
    await userEvent.click(submitBtn);

    // After async form submission (which is mocked in component or fast enough), 
    // it should show the code confirmation screen
    await waitFor(() => {
      expect(screen.getByText('Confirme seu código')).toBeInTheDocument();
    });
  });
});
