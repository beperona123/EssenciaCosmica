import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { act } from '@testing-library/react';
import { appToast } from '@/lib/toast';
import {
  BROWSER_CHECK_REQUEST_EVENT,
  BROWSER_CHECK_RESULT_EVENT,
  type BrowserCheckRequestDetail,
} from '@/lib/browserCheck';
import AdminMonitoringPage from './page';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('@/lib/toast', () => ({
  appToast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('AdminMonitoringPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders server and browser test buttons and triggers server verification', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: { data: { ok: true, kind: 'exception', reported: false, eventId: null } },
    });

    render(<AdminMonitoringPage />);

    const serverBtn = screen.getByRole('button', { name: /testar erro no servidor/i });
    const browserBtn = screen.getByRole('button', { name: /testar erro no navegador/i });
    expect(serverBtn).toBeInTheDocument();
    expect(browserBtn).toBeInTheDocument();

    fireEvent.click(serverBtn);

    await waitFor(() => {
      expect(mockedAxios.get).toHaveBeenCalledWith('/api/admin/monitoring/sentry-check?kind=exception');
    });
  });

  describe('browser verification (answered by instrumentation-client through window events)', () => {
    let requests: BrowserCheckRequestDetail[];
    const onRequest = (event: Event) => {
      requests.push((event as CustomEvent<BrowserCheckRequestDetail>).detail);
    };
    const answer = (detail: Record<string, unknown>) =>
      act(() => {
        window.dispatchEvent(new CustomEvent(BROWSER_CHECK_RESULT_EVENT, { detail }));
      });
    const clickBrowser = () => fireEvent.click(screen.getByRole('button', { name: /testar erro no navegador/i }));

    beforeEach(() => {
      requests = [];
      window.addEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
    });
    afterEach(() => {
      window.removeEventListener(BROWSER_CHECK_REQUEST_EVENT, onRequest);
      jest.useRealTimers();
    });

    it('asks for the browser check with a request id and shows the answer', async () => {
      render(<AdminMonitoringPage />);
      clickBrowser();

      expect(requests).toHaveLength(1);
      expect(screen.getByRole('button', { name: /testando navegador/i })).toBeDisabled();

      answer({ requestId: requests[0].requestId, reported: true, eventId: 'browser-evt-1', failed: false });

      expect(await screen.findByRole('status')).toHaveTextContent('enviada ao Sentry · ID browser-evt-1');
      expect(appToast.success).toHaveBeenCalledWith(expect.stringContaining('enviado pelo navegador'));
      expect(screen.getByRole('button', { name: /testar erro no navegador/i })).toBeEnabled();
    });

    it('reports an inactive SDK exactly like before', async () => {
      render(<AdminMonitoringPage />);
      clickBrowser();
      answer({ requestId: requests[0].requestId, reported: false, eventId: null, failed: false });

      expect(await screen.findByRole('status')).toHaveTextContent('executada com SDK inativo');
      expect(appToast.success).toHaveBeenCalledWith(expect.stringContaining('Sentry inativo'));
    });

    it('shows the failure toast when the handler reports a failure', async () => {
      render(<AdminMonitoringPage />);
      clickBrowser();
      answer({ requestId: requests[0].requestId, reported: false, eventId: null, failed: true });

      await waitFor(() => expect(appToast.error).toHaveBeenCalledWith('Falha ao executar verificação no navegador.'));
      expect(screen.getByRole('button', { name: /testar erro no navegador/i })).toBeEnabled();
    });

    it('never hangs: with no answer it falls back to the inactive-SDK result after the timeout', () => {
      jest.useFakeTimers();
      render(<AdminMonitoringPage />);
      clickBrowser();
      expect(screen.getByRole('button', { name: /testando navegador/i })).toBeDisabled();

      act(() => {
        jest.advanceTimersByTime(5000);
      });

      expect(screen.getByRole('status')).toHaveTextContent('executada com SDK inativo');
      expect(screen.getByRole('button', { name: /testar erro no navegador/i })).toBeEnabled();
    });

    it('ignores a double click while a check is pending (one request only)', () => {
      render(<AdminMonitoringPage />);
      const button = screen.getByRole('button', { name: /testar erro no navegador/i });
      fireEvent.click(button);
      fireEvent.click(button);
      expect(requests).toHaveLength(1);
    });

    it('ignores an answer for another request id', async () => {
      render(<AdminMonitoringPage />);
      clickBrowser();
      answer({ requestId: 'stale-request', reported: true, eventId: 'stale', failed: false });

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /testando navegador/i })).toBeDisabled();

      answer({ requestId: requests[0].requestId, reported: false, eventId: null, failed: false });
      expect(await screen.findByRole('status')).not.toHaveTextContent('stale');
    });

    it('removes its listener after the answer and when unmounted mid-request', () => {
      const removeSpy = jest.spyOn(window, 'removeEventListener');
      const first = render(<AdminMonitoringPage />);
      clickBrowser();
      answer({ requestId: requests[0].requestId, reported: false, eventId: null, failed: false });
      expect(removeSpy).toHaveBeenCalledWith(BROWSER_CHECK_RESULT_EVENT, expect.any(Function));
      first.unmount();

      removeSpy.mockClear();
      const second = render(<AdminMonitoringPage />);
      clickBrowser();
      second.unmount();
      expect(removeSpy).toHaveBeenCalledWith(BROWSER_CHECK_RESULT_EVENT, expect.any(Function));
      removeSpy.mockRestore();
    });
  });
});
