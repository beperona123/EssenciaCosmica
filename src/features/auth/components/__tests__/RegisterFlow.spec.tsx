import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { RegisterFlow } from '../RegisterFlow';
import { useRegisterStore } from '@/store/useRegisterStore';
import axios from 'axios';

jest.mock('axios');

// Radix Checkbox (password step) measures itself; jsdom has no ResizeObserver.
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
const mockedAxios = axios as jest.Mocked<typeof axios>;

// Mock AuthLayout context
jest.mock('../AuthLayout', () => ({
  useAuthLayout: () => ({
    setSteps: jest.fn(),
    setCurrentStep: jest.fn(),
  }),
}));

describe('RegisterFlow OTP & Store Sync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRegisterStore.getState().clearState();
  });

  it('submits email and transitions to CodeForm with store cleared for code', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'OTP enviado' } });

    render(<RegisterFlow />);

    const emailInput = screen.getByPlaceholderText('Seu e-mail');
    fireEvent.change(emailInput, { target: { value: 'user@example.com' } });

    const submitBtn = screen.getByRole('button', { name: /cadastrar email/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/auth/register-otp', {
        email: 'user@example.com',
      });
    });

    expect(useRegisterStore.getState().email).toBe('user@example.com');
    expect(useRegisterStore.getState().code).toBe('');
  });

  it('verifies OTP passing email (not code) to /api/auth/verify-otp', async () => {
    render(<RegisterFlow />);

    // Fast forward to step 1 (CodeForm) by submitting email in step 0
    const emailInput = screen.getByPlaceholderText('Seu e-mail');
    fireEvent.change(emailInput, { target: { value: 'user@example.com' } });

    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'OTP enviado' } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));

    // Confirm modal
    await waitFor(() => {
      expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument();
    });
    // Confirm modal - click OK button inside modal
    const okBtn = screen.getByRole('button', { name: 'OK' });
    fireEvent.click(okBtn);

    // Now in step 1 (Insira o código)
    await waitFor(() => {
      expect(screen.getByText('Insira o código')).toBeInTheDocument();
    });

    const digitInputs = document.querySelectorAll('input[autocomplete="one-time-code"]');
    fireEvent.change(digitInputs[0], { target: { value: '654321' } });

    mockedAxios.post.mockResolvedValueOnce({
      data: { registerToken: 'mock-reg-token' },
    });

    const confirmCodeBtn = screen.getByRole('button', { name: /confirmar código/i });
    fireEvent.click(confirmCodeBtn);

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/auth/verify-otp', {
        email: 'user@example.com',
        code: '654321',
      });
    });

    expect(useRegisterStore.getState().registerToken).toBe('mock-reg-token');
  });

  it('keeps the step mounted across a modal open/close (no remount, no focus loss)', async () => {
    mockedAxios.post.mockRejectedValueOnce({ response: { data: { error: 'falha' } } });
    render(<RegisterFlow />);

    const emailInput = screen.getByPlaceholderText('Seu e-mail');
    fireEvent.change(emailInput, { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));

    await waitFor(() => expect(screen.getByText('Erro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.queryByText('Erro')).not.toBeInTheDocument());

    // Same DOM node — the step form was not remounted by the modal render.
    expect(screen.getByPlaceholderText('Seu e-mail')).toBe(emailInput);
    expect(emailInput).toHaveValue('user@example.com');
  });

  it('single-fires the OTP resend: three rapid clicks send one register-otp', async () => {
    render(<RegisterFlow />);

    // Advance to the code step.
    fireEvent.change(screen.getByPlaceholderText('Seu e-mail'), { target: { value: 'user@example.com' } });
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));
    await waitFor(() => expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.getByText('Insira o código')).toBeInTheDocument());

    mockedAxios.post.mockClear();
    mockedAxios.post.mockImplementation(() => new Promise(() => {})); // resend hangs

    const resend = screen.getByRole('button', { name: /gerar novamente/i });
    fireEvent.click(resend);
    fireEvent.click(resend);
    fireEvent.click(resend);

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(mockedAxios.post).toHaveBeenCalledWith('/api/auth/register-otp', { email: 'user@example.com' });
    await waitFor(() => expect(resend).toBeDisabled());
  });
});

// user-facing-errors "Clients render only the user-facing message and branch on code".
describe('RegisterFlow error copy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRegisterStore.getState().clearState();
  });

  async function advanceToCodeStep() {
    fireEvent.change(screen.getByPlaceholderText('Seu e-mail'), { target: { value: 'user@example.com' } });
    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));
    await waitFor(() => expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.getByText('Insira o código')).toBeInTheDocument());
  }

  async function submitCode(rejection: unknown) {
    const digitInputs = document.querySelectorAll('input[autocomplete="one-time-code"]');
    fireEvent.change(digitInputs[0], { target: { value: '654321' } });
    mockedAxios.post.mockRejectedValueOnce(rejection);
    fireEvent.click(screen.getByRole('button', { name: /confirmar código/i }));
  }

  it('shows the "Código expirado" title and the server copy for OTP_EXPIRED', async () => {
    render(<RegisterFlow />);
    await advanceToCodeStep();

    await submitCode({ response: { status: 401, data: { error: 'Seu código expirou. Solicite um novo.', code: 'OTP_EXPIRED' } } });

    await waitFor(() => expect(screen.getByText('Código expirado')).toBeInTheDocument());
    expect(screen.getByText('Seu código expirou. Solicite um novo.')).toBeInTheDocument();
  });

  it('never renders a raw code, even when the body carries no message', async () => {
    render(<RegisterFlow />);
    await advanceToCodeStep();

    await submitCode({ response: { status: 401, data: { code: 'OTP_EXPIRED' } } });

    await waitFor(() => expect(screen.getByText('Código expirado')).toBeInTheDocument());
    expect(screen.queryByText(/OTP_EXPIRED/)).not.toBeInTheDocument();
  });

  it('a failed sign-up email shows the server\'s neutral copy', async () => {
    mockedAxios.post.mockRejectedValueOnce({
      response: {
        status: 502,
        data: { error: 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.', code: 'EMAIL_DELIVERY_FAILED' },
      },
    });
    render(<RegisterFlow />);

    fireEvent.change(screen.getByPlaceholderText('Seu e-mail'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));

    await waitFor(() =>
      expect(screen.getByText('Não foi possível enviar o e-mail agora. Tente novamente em instantes.')).toBeInTheDocument(),
    );
  });
});

describe('RegisterFlow terms acceptance and links (auth-terms-and-entry-fixes)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRegisterStore.getState().clearState();
  });

  async function advanceToPasswordStep() {
    useRegisterStore.getState().updateState({
      email: 'user@example.com',
      registerToken: 'reg-token-123',
      firstName: 'Maria',
      lastName: 'Silva',
      phone: '(11) 99999-9999',
      cpf: '529.982.247-25',
      cep: '01001-000',
      street: 'Praça da Sé',
      number: '100',
      neighborhood: 'Sé',
      city: 'São Paulo',
      state: 'SP',
    });

    render(<RegisterFlow />);

    // Step 0 -> Step 1
    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    fireEvent.click(screen.getByRole('button', { name: /cadastrar email/i }));
    await waitFor(() => expect(screen.getByText('Verifique seu e-mail')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.getByText('Insira o código')).toBeInTheDocument());

    // Step 1 -> Step 2
    const digitInputs = document.querySelectorAll('input[autocomplete="one-time-code"]');
    fireEvent.change(digitInputs[0], { target: { value: '123456' } });
    mockedAxios.post.mockResolvedValueOnce({ data: { registerToken: 'reg-token-123' } });
    fireEvent.click(screen.getByRole('button', { name: /confirmar código/i }));
    await waitFor(() => expect(screen.getByText('Código confirmado')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.getByText('Insira suas informações')).toBeInTheDocument());

    // Step 2 -> Step 3
    fireEvent.click(screen.getByRole('button', { name: /continuar/i }));
    await waitFor(() => expect(screen.getByText('Crie uma senha')).toBeInTheDocument());
  }

  it('renders "Termos de Uso" and "Política de Privacidade" as new-tab links with no placeholder modal', async () => {
    await advanceToPasswordStep();

    const termsLink = screen.getByRole('link', { name: 'Termos de Uso' });
    expect(termsLink).toHaveAttribute('href', '/termos');
    expect(termsLink).toHaveAttribute('target', '_blank');
    expect(termsLink).toHaveAttribute('rel', expect.stringContaining('noopener'));

    const privacyLink = screen.getByRole('link', { name: 'Política de Privacidade' });
    expect(privacyLink).toHaveAttribute('href', '/privacidade');
    expect(privacyLink).toHaveAttribute('target', '_blank');
    expect(privacyLink).toHaveAttribute('rel', expect.stringContaining('noopener'));

    expect(screen.queryByRole('button', { name: /termos de uso/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/texto longo dos termos/i)).not.toBeInTheDocument();
  });

  it('blocks submission without checking terms and sends agreeToTerms: true once checked', async () => {
    await advanceToPasswordStep();

    const passwordInput = screen.getByPlaceholderText('Sua senha');
    const confirmInput = screen.getByPlaceholderText('Repita a senha');
    fireEvent.change(passwordInput, { target: { value: 'Abcdef1#' } });
    fireEvent.change(confirmInput, { target: { value: 'Abcdef1#' } });

    mockedAxios.post.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /concluir cadastro/i }));

    await waitFor(() => {
      expect(screen.getByText(/você deve aceitar/i)).toBeInTheDocument();
    });
    expect(mockedAxios.post).not.toHaveBeenCalled();

    // Form state is preserved; check the box and submit
    expect(passwordInput).toHaveValue('Abcdef1#');
    fireEvent.click(screen.getByRole('checkbox'));
    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    fireEvent.click(screen.getByRole('button', { name: /concluir cadastro/i }));

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith(
        '/api/auth/register',
        expect.objectContaining({ agreeToTerms: true }),
      );
    });
  });
});
