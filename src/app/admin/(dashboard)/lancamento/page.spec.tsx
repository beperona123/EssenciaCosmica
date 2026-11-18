import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import AdminLaunchPage from './page';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('@/lib/toast', () => ({
  appToast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('AdminLaunchPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders loading state initially', () => {
    mockedAxios.get.mockReturnValue(new Promise(() => {}));
    render(<AdminLaunchPage />);
    expect(screen.getByText(/carregando checklist de lançamento/i)).toBeInTheDocument();
  });

  it('renders checklist items with pending status and disabled launch button when criteria not met', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        data: {
          isReady: false,
          isLaunched: false,
          launchedAt: null,
          checks: {
            config: false,
            product: false,
            category: true,
            packaging: false,
            contact: false,
          },
        },
      },
    });

    render(<AdminLaunchPage />);

    await waitFor(() => {
      expect(screen.getByText('Loja em Pré-Lançamento')).toBeInTheDocument();
    });

    expect(screen.getByText('Configurações da Loja')).toBeInTheDocument();
    // product-media-required-to-sell: the product item now asks for complete media
    // and fiscal fields, and the store's contact is a new item (AD35).
    expect(screen.getByText('Produto à venda com mídia completa')).toBeInTheDocument();
    expect(screen.getByText('Contato da Loja')).toBeInTheDocument();
    expect(screen.getByText('Categorias de Produtos')).toBeInTheDocument();
    expect(screen.getByText('Embalagens de Envio')).toBeInTheDocument();

    const launchButton = screen.getByRole('button', { name: /lançar loja ao público/i });
    expect(launchButton).toBeDisabled();
  });

  it('enables launch button when all criteria pass, and launches successfully on click', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        data: {
          isReady: true,
          isLaunched: false,
          launchedAt: null,
          checks: {
            config: true,
            product: true,
            category: true,
            packaging: true,
            contact: true,
          },
        },
      },
    });

    mockedAxios.post.mockResolvedValueOnce({
      data: {
        data: {
          isLaunched: true,
          launchedAt: '2026-10-24T00:00:00.000Z',
        },
      },
    });

    render(<AdminLaunchPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /lançar loja ao público/i })).toBeEnabled();
    });

    const launchButton = screen.getByRole('button', { name: /lançar loja ao público/i });
    fireEvent.click(launchButton);

    await waitFor(() => {
      expect(mockedAxios.post).toHaveBeenCalledWith('/api/admin/store/launch');
      expect(screen.getByText('Loja Oficialmente Lançada')).toBeInTheDocument();
    });
  });

  it('shows launched banner and hides launch button when store is already launched', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        data: {
          isReady: true,
          isLaunched: true,
          launchedAt: '2026-10-24T12:00:00.000Z',
          checks: {
            config: true,
            product: true,
            category: true,
            packaging: true,
            contact: true,
          },
        },
      },
    });

    render(<AdminLaunchPage />);

    await waitFor(() => {
      expect(screen.getByText('Loja Oficialmente Lançada')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /lançar loja ao público/i })).not.toBeInTheDocument();
  });
});
