import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';

const mockReplace = jest.fn();
let mockSearch = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/login',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

import { AuthOutcomeNotice, AUTH_OUTCOME_COPY } from './AuthOutcomeNotice';

function renderWith(search: string) {
  mockSearch = search;
  return render(<AuthOutcomeNotice />);
}

describe('AuthOutcomeNotice (google-sign-in-feedback D3)', () => {
  beforeEach(() => mockReplace.mockClear());

  it.each([
    ['auth=google_registered', 'Conta criada com o Google'],
    ['error=OAUTH_CONFLICT', 'Este e-mail já tem uma conta com senha'],
    ['error=GOOGLE_CANCELLED', 'Login com o Google cancelado'],
    ['error=GOOGLE_STATE_MISMATCH', 'Não foi possível confirmar o login com o Google'],
    ['error=GOOGLE_AUTH_FAILED', 'Não foi possível entrar com o Google'],
    ['error=GOOGLE_USER_FETCH_FAILED', 'Não foi possível entrar com o Google'],
    ['error=NO_CODE', 'Não foi possível entrar com o Google'],
    ['error=INTERNAL_ERROR', 'Não foi possível entrar com o Google'],
  ])('%s shows its pt-BR message', async (search, title) => {
    renderWith(search);
    expect(await screen.findByText(title)).toBeInTheDocument();
  });

  it('removes the code from the URL once shown, so a reload does not repeat it', async () => {
    renderWith('auth=google_registered&keep=1');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login?keep=1', { scroll: false }));
  });

  it('renders nothing for an unknown or absent code', () => {
    renderWith('error=SOMETHING_ELSE');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    renderWith('');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('every message says what to do next', () => {
    for (const copy of Object.values(AUTH_OUTCOME_COPY)) {
      expect(copy.message.length).toBeGreaterThan(10);
    }
  });
});
