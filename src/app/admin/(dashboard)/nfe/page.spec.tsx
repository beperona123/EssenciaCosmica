import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import NfeSearchPage from './page';

const mockedAxios = axios as unknown as { get: jest.Mock };

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'doc-1',
    orderId: 'order-1',
    numero: '1001',
    chave: 'CHAVE-1',
    status: 'AUTHORIZED',
    authorizedAt: '2026-01-10T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    customerName: 'Maria Silva',
    customerEmail: 'maria@example.com',
    xmlUrl: 'https://mock-s3.local/bucket/nfe/1.xml',
    danfeUrl: 'https://mock-s3.local/bucket/nfe/1.pdf',
    ...overrides,
  };
}

describe('/admin/nfe search page', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  it('renders the search form and a results table with the fetched rows', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: [row()], total: 1, page: 1, limit: 20 } });

    render(<NfeSearchPage />);

    expect(screen.getByPlaceholderText('Buscar por ID do pedido...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar por nome, e-mail ou CPF...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Número da NF-e...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Chave de acesso...')).toBeInTheDocument();
    expect(screen.getByLabelText('Filtrar por status')).toBeInTheDocument();
    expect(screen.getByLabelText('Data inicial')).toBeInTheDocument();
    expect(screen.getByLabelText('Data final')).toBeInTheDocument();

    await waitFor(() => expect(screen.getByText('1001')).toBeInTheDocument());
    expect(screen.getByText('Maria Silva')).toBeInTheDocument();
    expect(screen.getByText('CHAVE-1')).toBeInTheDocument();
  });

  it('shows the DANFE/XML actions when present and omits them when absent', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        data: [
          row({ id: 'with-files' }),
          row({
            id: 'no-files',
            numero: '1002',
            status: 'PENDING',
            chave: null,
            authorizedAt: null,
            xmlUrl: null,
            danfeUrl: null,
          }),
        ],
        total: 2,
        page: 1,
        limit: 20,
      },
    });

    render(<NfeSearchPage />);

    await waitFor(() => expect(screen.getByText('1001')).toBeInTheDocument());
    expect(screen.getByText('1002')).toBeInTheDocument();

    const danfeLinks = screen.getAllByRole('link', { name: 'Ver DANFE' });
    const xmlLinks = screen.getAllByRole('link', { name: 'Ver XML' });
    expect(danfeLinks).toHaveLength(1);
    expect(xmlLinks).toHaveLength(1);
    expect(danfeLinks[0]).toHaveAttribute('href', 'https://mock-s3.local/bucket/nfe/1.pdf');
  });
});
