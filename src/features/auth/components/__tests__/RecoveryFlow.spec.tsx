/**
 * `user-safe-error-messages` — password recovery never reveals whether an
 * email has an account, and code failures are titled by `code`.
 */
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import axios from 'axios';
import { RecoveryFlow } from '../RecoveryFlow';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

async function requestCode(email: string) {
  fireEvent.change(screen.getByPlaceholderText('Seu e-mail'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: /enviar código/i }));
}

async function advanceToCodeStep() {
  mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
  await requestCode('user@example.com');
  await waitFor(() => expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  await waitFor(() => expect(screen.getByText('Confirme seu código')).toBeInTheDocument());
}

async function submitCode(rejection: unknown) {
  const digitInputs = document.querySelectorAll('input[autocomplete="one-time-code"]');
  fireEvent.change(digitInputs[0], { target: { value: '654321' } });
  mockedAxios.post.mockRejectedValueOnce(rejection);
  fireEvent.click(screen.getByRole('button', { name: /confirmar código/i }));
}

describe('RecoveryFlow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('step 0 offers a back control that leads to /login (auth-terms-and-entry-fixes)', () => {
    render(<RecoveryFlow />);

    const back = screen.getByRole('link', { name: 'Voltar ao login' });
    expect(back).toHaveAttribute('href', '/login');
  });

  it('an unknown email gets the neutral "Se este e-mail estiver cadastrado…" message', async () => {
    // The server answers an unknown email exactly as a known one.
    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    render(<RecoveryFlow />);

    await requestCode('nobody@example.com');

    await waitFor(() =>
      expect(
        screen.getByText('Se este e-mail estiver cadastrado, enviaremos um código para redefinir sua senha.'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument();
  });

  it('titles an expired code "Código expirado" with the server copy', async () => {
    render(<RecoveryFlow />);
    await advanceToCodeStep();

    await submitCode({ response: { status: 401, data: { error: 'Seu código expirou. Solicite um novo.', code: 'OTP_EXPIRED' } } });

    await waitFor(() => expect(screen.getByText('Código expirado')).toBeInTheDocument());
    expect(screen.getByText('Seu código expirou. Solicite um novo.')).toBeInTheDocument();
  });

  it('titles a wrong code "Código inválido"', async () => {
    render(<RecoveryFlow />);
    await advanceToCodeStep();

    await submitCode({ response: { status: 401, data: { error: 'Código incorreto. Confira e tente novamente.', code: 'OTP_INVALID' } } });

    await waitFor(() => expect(screen.getByText('Código inválido')).toBeInTheDocument());
    expect(screen.getByText('Código incorreto. Confira e tente novamente.')).toBeInTheDocument();
  });
});
