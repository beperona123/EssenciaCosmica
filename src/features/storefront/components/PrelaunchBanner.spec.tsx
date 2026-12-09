import '@testing-library/jest-dom';
import { usePathname } from 'next/navigation';
import { render, screen } from '@testing-library/react';
import { PrelaunchBanner } from './PrelaunchBanner';

const mockIsStoreLaunched = jest.fn();

jest.mock('next/server', () => ({
  connection: async () => undefined,
}));

jest.mock('@/services/config/store-config.service', () => ({
  isStoreLaunched: () => mockIsStoreLaunched(),
}));

jest.mock('next/navigation', () => ({
  usePathname: jest.fn(() => '/'),
}));

const mockUsePathname = usePathname as jest.Mock;

describe('PrelaunchBanner (AD34)', () => {
  beforeEach(() => {
    mockIsStoreLaunched.mockReset();
    mockUsePathname.mockReturnValue('/');
  });

  it('tells a pre-launch viewer that only they see the store', async () => {
    mockIsStoreLaunched.mockResolvedValueOnce(false);
    const ui = await PrelaunchBanner();
    render(ui);
    expect(screen.getByRole('status')).toHaveTextContent('Pré-lançamento: só você vê a loja');
  });

  it('shows nothing on /em-breve since anyone can view the coming-soon page', async () => {
    mockUsePathname.mockReturnValue('/em-breve');
    mockIsStoreLaunched.mockResolvedValueOnce(false);
    const ui = await PrelaunchBanner();
    render(ui);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows nothing once the store is launched, or when the status cannot be read', async () => {
    mockIsStoreLaunched.mockResolvedValueOnce(true);
    expect(await PrelaunchBanner()).toBeNull();

    mockIsStoreLaunched.mockRejectedValueOnce(new Error('offline'));
    expect(await PrelaunchBanner()).toBeNull();
  });
});
