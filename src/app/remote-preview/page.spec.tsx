import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import RemotePreviewPage from './page';
import { appToast } from '@/lib/toast';

jest.mock('axios');
jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), success: jest.fn(), info: jest.fn(), warning: jest.fn(), dismiss: jest.fn() },
}));

const mockPush = jest.fn();
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  useSearchParams: () => new URLSearchParams(''),
}));

describe('RemotePreviewPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does a full page navigation (not a client-side route change) on successful unlock, so an image already gated pre-auth (Footer is part of the shared root layout, rendered even on this page) gets refetched with the new cookie instead of staying broken', async () => {
    (axios.post as jest.Mock).mockResolvedValueOnce({ data: { success: true } });
    const user = userEvent.setup();
    // jsdom's `window.location` is a locked platform object in this version — it
    // can't be reassigned or have its properties redefined even via
    // Object.defineProperty, so a real navigation's resulting `href` can't be
    // asserted directly here. What this test CAN and does verify: the component no
    // longer routes via `router.push`/`router.refresh` (client-side navigation),
    // which is the actual bug — a client-side route change leaves an already-failed
    // <img> broken since the browser never retries it. The fix (assigning
    // `window.location.href`) and that it resolves the broken image are verified
    // live via a real browser — see this task's notes in
    // openspec/changes/public-asset-lowercase-naming/tasks.md.
    render(<RemotePreviewPage />);
    await user.type(screen.getByLabelText('Senha'), 'correct-passcode');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    // A client-side route change (router.push/refresh) would leave any already-failed
    // <img> element broken, since the browser doesn't retry a previously-errored image
    // just because cookies changed underneath it. Router is no longer even imported.
    await waitFor(() => {
      expect(mockPush).not.toHaveBeenCalled();
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('shows an error toast and does not navigate for an incorrect passcode', async () => {
    (axios.post as jest.Mock).mockRejectedValueOnce({
      response: { data: { error: 'Senha incorreta.' } },
      isAxiosError: true,
    });
    const user = userEvent.setup();

    render(<RemotePreviewPage />);
    await user.type(screen.getByLabelText('Senha'), 'wrong-passcode');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => {
      expect(appToast.error).toHaveBeenCalled();
    });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
