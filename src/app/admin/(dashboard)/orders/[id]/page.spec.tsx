import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import OrderDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'order-1' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/admin/orders/order-1',
  useSearchParams: () => new URLSearchParams(),
}));

const mockedAxios = axios as unknown as { get: jest.Mock; patch: jest.Mock };

// Radix Select needs these in jsdom.
beforeAll(() => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn();
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
});

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    status: 'PAYMENT_APPROVED',
    subtotal: 100,
    shipping: 20,
    discount: 0,
    total: 120,
    createdAt: '2026-10-01T00:00:00.000Z',
    orderItems: [],
    user: { id: 'user-1', name: 'Maria Silva', email: 'maria@example.com' },
    promotions: [],
    statusHistory: [],
    fiscalDocument: null,
    shipment: null,
    openTasks: [],
    ...overrides,
  };
}

describe('/admin/orders/[id] — Nota Fiscal card', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  it('offers "Emitir NF-e" when the order has no document', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: order() } });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Emitir NF-e' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma NF-e emitida para este pedido.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reemitir' })).not.toBeInTheDocument();
  });

  it('offers "Reemitir" after an emission error', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { data: order({ fiscalDocument: { status: 'ERROR', chave: null, xmlUrl: null, danfeUrl: null } }) },
    });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Reemitir' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Emitir NF-e' })).not.toBeInTheDocument();
  });

  it('reloads the order after moving it to Separando Pedido, so the NF-e that separation requested shows up', async () => {
    let separated = false;
    const detailReads = () => mockedAxios.get.mock.calls.filter(([url]) => url === '/api/admin/orders/order-1').length;
    mockedAxios.get.mockImplementation(async (url: string) =>
      url === '/api/admin/orders/order-1'
        ? {
            data: {
              data: separated
                ? order({ status: 'SEPARATING', fiscalDocument: { status: 'PROCESSING', chave: null, xmlUrl: null, danfeUrl: null } })
                : order(),
            },
          }
        : { data: { data: [] } },
    );
    mockedAxios.patch.mockImplementation(async () => {
      separated = true;
      return { data: { data: { status: 'SEPARATING' } } };
    });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Emitir NF-e' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Separando Pedido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(mockedAxios.patch).toHaveBeenCalledWith('/api/admin/orders/order-1', { status: 'SEPARATING' }));
    expect(await screen.findByText('Processando')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Emitir NF-e' })).not.toBeInTheDocument();
    expect(detailReads()).toBe(2);
  });
});

describe('/admin/orders/[id] — NF-e emitida por fora (manual-fulfilment)', () => {
  const manualDoc = {
    status: 'AUTHORIZED',
    source: 'MANUAL',
    chave: '35261011222333000181550010000000101123456780',
    xmlUrl: 'https://files.example.com/nfe/x.xml',
    danfeUrl: null,
  };

  beforeEach(() => {
    mockedAxios.get.mockReset();
    (axios as unknown as { post: jest.Mock }).post.mockReset();
  });

  it('attaches the XML (and optional DANFE) as multipart, then reloads the card', async () => {
    const post = (axios as unknown as { post: jest.Mock }).post;
    let attached = false;
    mockedAxios.get.mockImplementation(async (url: string) =>
      url === '/api/admin/orders/order-1'
        ? { data: { data: order(attached ? { fiscalDocument: manualDoc } : {}) } }
        : { data: { data: [] } },
    );
    post.mockImplementation(async () => {
      attached = true;
      return { data: { data: { status: 'AUTHORIZED' } } };
    });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Anexar NF-e emitida por fora' }));

    const attach = screen.getByRole('button', { name: 'Anexar NF-e' });
    expect(attach).toBeDisabled();

    const xml = new File(['<nfeProc/>'], 'nfe.xml', { type: 'text/xml' });
    const danfe = new File(['%PDF'], 'danfe.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xml] } });
    fireEvent.change(screen.getByLabelText('DANFE em PDF (opcional)'), { target: { files: [danfe] } });
    fireEvent.click(attach);

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/admin/orders/order-1/nfe/manual', expect.any(FormData)));
    const form = post.mock.calls[0][1] as FormData;
    expect(form.get('xml')).toBe(xml);
    expect(form.get('danfe')).toBe(danfe);

    expect(await screen.findByText('Emitida fora do sistema')).toBeInTheDocument();
    expect(screen.getByText('Autorizada')).toBeInTheDocument();
  });

  it('shows the source and the XML download for a manual NF-e, and sends cancelling to the emitter', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: order({ fiscalDocument: manualDoc }) } });

    render(<OrderDetailPage />);

    expect(await screen.findByText('Emitida fora do sistema')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver XML' })).toHaveAttribute('href', manualDoc.xmlUrl);
    expect(screen.queryByRole('link', { name: 'Ver DANFE' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar NF-e' })).not.toBeInTheDocument();
    expect(screen.getByText('Para cancelar esta NF-e, use o emissor em que ela foi emitida.')).toBeInTheDocument();
  });

  it('names Dados Jah as the source of a provider NF-e', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { data: order({ fiscalDocument: { ...manualDoc, source: 'PROVIDER', danfeUrl: 'https://files.example.com/d.pdf' } }) },
    });

    render(<OrderDetailPage />);

    expect(await screen.findByText('Dados Jah')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar NF-e' })).toBeInTheDocument();
  });

  it('offers the attach option after an emission error too', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { data: order({ fiscalDocument: { status: 'ERROR', source: 'PROVIDER', chave: null, xmlUrl: null, danfeUrl: null } }) },
    });

    render(<OrderDetailPage />);

    expect(await screen.findByRole('button', { name: 'Anexar NF-e emitida por fora' })).toBeInTheDocument();
  });

  it.each([
    ['an unpaid order', order({ status: 'AWAITING_PAYMENT' })],
    ['an emission still in progress', order({ fiscalDocument: { status: 'PROCESSING', source: 'PROVIDER', chave: null, xmlUrl: null, danfeUrl: null } })],
  ])('does not offer the attach option for %s', async (_label, data) => {
    mockedAxios.get.mockResolvedValue({ data: { data } });

    render(<OrderDetailPage />);

    expect(await screen.findByText('Nota Fiscal')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anexar NF-e emitida por fora' })).not.toBeInTheDocument();
  });
});
