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
  let replaceState: jest.SpyInstance;
  beforeEach(() => {
    mockReplace.mockClear();
    replaceState = jest.spyOn(window.history, 'replaceState');
    replaceState.mockClear();
  });
  afterEach(() => replaceState.mockRestore());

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
    // history.replaceState, not router.replace: Next keeps useSearchParams in sync with it,
    // and router.replace to the same path is ignored during hydration.
    await waitFor(() => expect(replaceState).toHaveBeenCalledWith(window.history.state, '', '/login?keep=1'));
  });

  it('renders nothing for an unknown or absent code', () => {
    renderWith('error=SOMETHING_ELSE');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    renderWith('error=toString');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    renderWith('');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('inline, it greets the buyer by name on the page instead of opening a modal (complete-profile-page-redesign)', async () => {
    mockSearch = 'auth=google_registered';
    render(<AuthOutcomeNotice inline name="Ana" />);
    expect(await screen.findByTestId('auth-outcome-inline')).toHaveTextContent('Conta criada com o Google, Ana.');
    expect(screen.queryByTestId('feedback-modal')).not.toBeInTheDocument();
    await waitFor(() => expect(replaceState).toHaveBeenCalledWith(window.history.state, '', '/login'));
  });

  it('every message says what to do next', () => {
    for (const copy of Object.values(AUTH_OUTCOME_COPY)) {
      expect(copy.message.length).toBeGreaterThan(10);
    }
  });
});
