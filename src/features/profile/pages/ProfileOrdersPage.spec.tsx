import '@testing-library/jest-dom';
import React from 'react';
import axios from 'axios';
import { render, screen, waitFor } from '@testing-library/react';

const mockReplace = jest.fn();
const mockRouter = { push: jest.fn(), replace: mockReplace, prefetch: jest.fn() };
let mockSearch = '';
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/perfil/pedidos',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

import { ProfileOrdersPage } from './ProfileOrdersPage';

const mockGet = axios.get as jest.Mock;

function apiOrder(id: string) {
  return { id, status: 'DELIVERED', subtotal: 80, shipping: 12, total: 92, createdAt: '2026-10-01T00:00:00Z', orderItems: [], promotions: [] };
}

beforeEach(() => {
  mockGet.mockReset();
  mockReplace.mockClear();
  mockSearch = '';
});

/** `/perfil/pedidos`: paging in the URL (profile-routes-and-order-payment D2). */
describe('ProfileOrdersPage', () => {
  it('says it is loading, never "no orders", before the first page arrives', () => {
    mockGet.mockReturnValue(new Promise(() => {}));
    render(<ProfileOrdersPage />);
    expect(screen.getByText('Carregando pedidos...')).toBeInTheDocument();
    expect(screen.queryByText('Você ainda não possui pedidos.')).not.toBeInTheDocument();
  });

  it('accepts only the page sizes the selector offers, so pages match what the API returns', async () => {
    mockSearch = 'limit=500';
    mockGet.mockResolvedValue({ data: { data: [apiOrder('a')], total: 1 } });
    render(<ProfileOrdersPage />);
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/api/orders', { params: { page: 1, limit: 20 } }));
  });

  it('sends a page past the end back to the last page', async () => {
    mockSearch = 'page=9';
    mockGet.mockResolvedValue({ data: { data: [], total: 25 } });
    render(<ProfileOrdersPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/perfil/pedidos?page=2'));
    expect(screen.queryByText('Você ainda não possui pedidos.')).not.toBeInTheDocument();
  });
});
