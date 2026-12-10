import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { appToast } from '@/lib/toast';
import AdminLogin from './page';

const mockPush = jest.fn();
const mockRefresh = jest.fn();
let currentSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  useSearchParams: () => currentSearchParams,
}));

jest.mock('@/lib/httpClient', () => ({}));

jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), info: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));

jest.mock('@/reusable/ui/RoughCard', () => ({
  RoughCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AdminLogin OTP isolation and session-expired banner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentSearchParams = new URLSearchParams();
  });

  async function submitStep1() {
    mockedAxios.post.mockResolvedValueOnce({ data: { ok: true } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'admin@lojaessenciacosmica.com.br' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen.getByLabelText('Código MFA (E-mail)')).toBeInTheDocument());
  }

  it('renders the session-expired banner when reason=session-expired', () => {
    currentSearchParams = new URLSearchParams('reason=session-expired');
    render(<AdminLogin />);
    expect(screen.getByText('Sua sessão terminou. Entre novamente.')).toBeInTheDocument();
  });

  it('sets autoComplete="one-time-code" and name="one-time-code" on #admin-mfa-code', async () => {
    render(<AdminLogin />);
    await submitStep1();

    const otpInput = screen.getByLabelText('Código MFA (E-mail)') as HTMLInputElement;
    expect(otpInput).toHaveAttribute('autocomplete', 'one-time-code');
    expect(otpInput).toHaveAttribute('name', 'one-time-code');
    expect(otpInput.value).toBe('');
  });

  it('clears the OTP code when navigating back to step 1 and re-entering step 2', async () => {
    render(<AdminLogin />);
    await submitStep1();

    const otpInput = screen.getByLabelText('Código MFA (E-mail)') as HTMLInputElement;
    fireEvent.change(otpInput, { target: { value: '123456' } });
    expect(otpInput.value).toBe('123456');

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.getByLabelText('E-mail')).toBeInTheDocument());

    mockedAxios.post.mockResolvedValueOnce({ data: { ok: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(screen.getByLabelText('Código MFA (E-mail)')).toBeInTheDocument());

    expect((screen.getByLabelText('Código MFA (E-mail)') as HTMLInputElement).value).toBe('');
  });

  it('clears the OTP code after a failed verify-otp attempt', async () => {
    render(<AdminLogin />);
    await submitStep1();

    const otpInput = screen.getByLabelText('Código MFA (E-mail)') as HTMLInputElement;
    fireEvent.change(otpInput, { target: { value: '654321' } });
    expect(otpInput.value).toBe('654321');

    mockedAxios.post.mockRejectedValueOnce({
      response: { status: 400, data: { message: 'Código inválido ou expirado.' } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Acessar' }));

    await waitFor(() => expect(appToast.error).toHaveBeenCalledWith('Código inválido ou expirado.'));
    expect((screen.getByLabelText('Código MFA (E-mail)') as HTMLInputElement).value).toBe('');
  });
});
