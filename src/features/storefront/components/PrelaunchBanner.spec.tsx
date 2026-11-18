import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor } from '@testing-library/react';
import { PrelaunchBanner } from './PrelaunchBanner';

const mockGet = axios.get as jest.Mock;

describe('PrelaunchBanner (AD34)', () => {
  beforeEach(() => mockGet.mockReset());

  it('tells a pre-launch viewer that only they see the store', async () => {
    mockGet.mockResolvedValueOnce({ data: { data: { isLaunched: false } } });
    render(<PrelaunchBanner />);
    expect(await screen.findByRole('status')).toHaveTextContent('Pré-lançamento: só você vê a loja');
    expect(mockGet).toHaveBeenCalledWith('/api/store/status');
  });

  it('shows nothing once the store is launched, or when the status cannot be read', async () => {
    mockGet.mockResolvedValueOnce({ data: { data: { isLaunched: true } } });
    const { unmount } = render(<PrelaunchBanner />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    unmount();

    mockGet.mockRejectedValueOnce(new Error('offline'));
    render(<PrelaunchBanner />);
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
