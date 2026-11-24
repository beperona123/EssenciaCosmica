import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import * as Sentry from '@sentry/nextjs';
import AdminMonitoringPage from './page';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(() => 'browser-evt-1'),
  getClient: jest.fn(() => undefined),
}));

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

  it('triggers browser verification tagged with check=true', async () => {
    render(<AdminMonitoringPage />);

    fireEvent.click(screen.getByRole('button', { name: /testar erro no navegador/i }));

    await waitFor(() => {
      expect(Sentry.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ tags: expect.objectContaining({ check: 'true' }) }),
      );
    });
  });
});
