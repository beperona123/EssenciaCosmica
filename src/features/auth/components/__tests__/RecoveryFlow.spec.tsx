import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { RecoveryFlow } from '../RecoveryFlow';

describe('RecoveryFlow', () => {
  const setup = () => {
    return render(<RecoveryFlow />);
  };

  it('renders the initial email step', () => {
    setup();
    expect(screen.getByText('Esqueci minha senha')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/seu e-mail/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /enviar código/i })).toBeInTheDocument();
  });

  it('progresses to code step and can go back', async () => {
    setup();
    const emailInput = screen.getByPlaceholderText(/seu e-mail/i);
    const submitBtn = screen.getByRole('button', { name: /enviar código/i });

    await userEvent.type(emailInput, 'test@example.com');
    await userEvent.click(submitBtn);

    // Modal
    await waitFor(() => {
      expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument();
    });

    const confirmBtn = screen.getByRole('button', { name: /ok/i });
    await userEvent.click(confirmBtn);

    // Code step
    await waitFor(() => {
      expect(screen.getByText('Confirme seu código')).toBeInTheDocument();
    });

    // Back button
    const backBtn = screen.getByRole('button', { name: /voltar/i });
    expect(backBtn).toBeInTheDocument();

    await userEvent.click(backBtn);

    // Email step
    await waitFor(() => {
      expect(screen.getByText('Esqueci minha senha')).toBeInTheDocument();
    });
  });
});
