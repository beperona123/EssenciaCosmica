import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { appToast } from '@/lib/toast';
import OrderDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'order-1' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/admin/orders/order-1',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/lib/toast', () => ({
  appToast: { error: jest.fn(), info: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));

const mockedAxios = axios as unknown as { get: jest.Mock; patch: jest.Mock };
const mockedToast = appToast as unknown as Record<'error' | 'info' | 'success' | 'warning', jest.Mock>;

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
    launched: true,
    user: { id: 'user-1', name: 'Maria Silva', email: 'maria@example.com' },
    promotions: [],
    statusHistory: [],
    fiscalDocument: null,
    shipment: null,
    openTasks: [],
    ...overrides,
  };
}

describe('/admin/orders/[id] — Itens card', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  // Real-app QA 2026-10-19: the card printed "Produto afbb8369" instead of the name.
  it("names each item's product, linking to it", async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        data: order({
          orderItems: [
            { id: 'item-1', productId: 'afbb8369-f473-43c6-9971-9bcc85c49a5c', quantity: 1, price: 109.9, batchId: null, productName: 'Essência Lua Cheia' },
          ],
        }),
      },
    });

    render(<OrderDetailPage />);

    const link = await screen.findByRole('link', { name: 'Essência Lua Cheia' });
    expect(link).toHaveAttribute('href', '/admin/products/afbb8369-f473-43c6-9971-9bcc85c49a5c');
    expect(screen.queryByText(/Produto afbb8369/)).not.toBeInTheDocument();
  });
});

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

describe('/admin/orders/[id] — re-reading a label waiting for SuperFrete', () => {
  const waiting = {
    id: 's1',
    status: 'DRAFT',
    superfreteOrderId: 'sf-1',
    trackingCode: null,
    trackingUrl: null,
    labelUrl: null,
    packagingConfirmedAt: '2026-01-01T00:00:00.000Z',
    packages: [],
  };
  const detail = '/api/admin/orders/order-1';

  beforeEach(() => {
    mockedAxios.get.mockReset();
    mockedAxios.patch.mockReset();
    Object.values(mockedToast).forEach((fn) => fn.mockReset());
  });

  it('keeps the newer answer when an older read of the order arrives after it', async () => {
    let reads = 0;
    let answerOldRead!: () => void;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url !== detail) return Promise.resolve({ data: { data: [] } });
      reads += 1;
      if (reads === 1) return Promise.resolve({ data: { data: order({ shipment: waiting }) } });
      // The admin's click on "Verificar confirmação": slow, and it answers with the label still waiting.
      if (reads === 2) return new Promise((resolve) => { answerOldRead = () => resolve({ data: { data: order({ shipment: waiting }) } }); });
      return Promise.resolve({ data: { data: order({ status: 'SEPARATING', shipment: { ...waiting, status: 'LABEL_PURCHASED' } }) } });
    });
    mockedAxios.patch.mockResolvedValue({ data: { data: { status: 'SEPARATING' } } });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Verificar confirmação' }));
    await waitFor(() => expect(reads).toBe(2));

    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Separando Pedido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.queryByText('Aguardando confirmação da SuperFrete')).not.toBeInTheDocument());

    await act(async () => { answerOldRead(); });

    expect(screen.queryByText('Aguardando confirmação da SuperFrete')).not.toBeInTheDocument();
  });

  it('re-reads the order again when a local change discards a read still in flight, once and without looping', async () => {
    const post = (axios as unknown as { post: jest.Mock }).post;
    post.mockReset();
    post.mockResolvedValue({ data: { data: { status: 'PROCESSING' } } });
    let reads = 0;
    let answerOldRead!: () => void;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url !== detail) return Promise.resolve({ data: { data: [] } });
      reads += 1;
      if (reads === 1) return Promise.resolve({ data: { data: order({ shipment: waiting }) } });
      // "Verificar confirmação": slow. Its answer is discarded once the admin emits the NF-e.
      if (reads === 2) return new Promise((resolve) => { answerOldRead = () => resolve({ data: { data: order({ shipment: waiting }) } }); });
      return Promise.resolve({ data: { data: order({ shipment: { ...waiting, status: 'LABEL_PURCHASED' } }) } });
    });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Verificar confirmação' }));
    await waitFor(() => expect(reads).toBe(2));

    fireEvent.click(screen.getByRole('button', { name: 'Emitir NF-e' }));

    // The discarded read's data is not lost: the order is read again.
    await waitFor(() => expect(reads).toBe(3));
    await waitFor(() => expect(screen.queryByText('Aguardando confirmação da SuperFrete')).not.toBeInTheDocument());
    await act(async () => { answerOldRead(); });
    expect(reads).toBe(3);
    expect(screen.queryByText('Aguardando confirmação da SuperFrete')).not.toBeInTheDocument();
  });

  it('does not re-read the order after a local change when no read was in flight', async () => {
    const post = (axios as unknown as { post: jest.Mock }).post;
    post.mockReset();
    post.mockResolvedValue({ data: { data: { status: 'PROCESSING' } } });
    let reads = 0;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url !== detail) return Promise.resolve({ data: { data: [] } });
      reads += 1;
      return Promise.resolve({ data: { data: order() } });
    });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Emitir NF-e' }));
    await waitFor(() => expect(mockedToast.success).toHaveBeenCalled());
    await act(async () => {});

    expect(reads).toBe(1);
  });

  it('tells the admin in plain Portuguese when the order cannot be re-read, and never shows the technical text', async () => {
    let reads = 0;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url !== detail) return Promise.resolve({ data: { data: [] } });
      reads += 1;
      if (reads === 1) return Promise.resolve({ data: { data: order({ shipment: waiting }) } });
      return Promise.reject(Object.assign(new Error('connect ECONNREFUSED 10.0.0.4:5432'), {
        response: { status: 500, data: { error: 'PrismaClientKnownRequestError: connect ECONNREFUSED' } },
      }));
    });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Verificar confirmação' }));

    await waitFor(() => expect(mockedToast.error).toHaveBeenCalledTimes(1));
    expect(mockedToast.error).toHaveBeenCalledWith('Não foi possível atualizar o pedido. Tente de novo.');
    expect(screen.getByText('Aguardando confirmação da SuperFrete')).toBeInTheDocument();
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
    Object.values(mockedToast).forEach((fn) => fn.mockReset());
  });

  /** Opens the attach form on a paid order with no document; `chaveFound` is the server's DANFE check. */
  async function openAttachForm(chaveFound = true) {
    const post = (axios as unknown as { post: jest.Mock }).post;
    let attached = false;
    mockedAxios.get.mockImplementation(async (url: string) =>
      url === '/api/admin/orders/order-1'
        ? { data: { data: order(attached ? { fiscalDocument: manualDoc } : {}) } }
        : { data: { data: [] } },
    );
    post.mockImplementation(async () => {
      attached = true;
      return { data: { data: { status: 'AUTHORIZED', chave: manualDoc.chave }, danfeChaveFound: chaveFound } };
    });

    render(<OrderDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Anexar NF-e emitida por fora' }));
    return post;
  }

  const xmlFile = () => new File(['<nfeProc/>'], 'nfe.xml', { type: 'text/xml' });
  const danfeFile = () => new File(['%PDF'], 'danfe.pdf', { type: 'application/pdf' });

  it('attaches the XML and the DANFE as multipart, then reloads the card', async () => {
    const post = await openAttachForm();

    const attach = screen.getByRole('button', { name: 'Anexar NF-e' });
    expect(attach).toBeDisabled();

    const xml = xmlFile();
    const danfe = danfeFile();
    fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xml] } });
    fireEvent.change(screen.getByLabelText('DANFE em PDF (obrigatório)'), { target: { files: [danfe] } });
    fireEvent.click(attach);

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/admin/orders/order-1/nfe/manual', expect.any(FormData)));
    const form = post.mock.calls[0][1] as FormData;
    expect(form.get('xml')).toBe(xml);
    expect(form.get('danfe')).toBe(danfe);

    expect(await screen.findByText('Emitida fora do sistema')).toBeInTheDocument();
    expect(screen.getByText('Autorizada')).toBeInTheDocument();
    expect(mockedToast.success).toHaveBeenCalledWith('NF-e anexada com sucesso.');
    expect(mockedToast.warning).not.toHaveBeenCalled();
  });

  it('keeps "Anexar NF-e" disabled until both the XML and the DANFE are chosen', async () => {
    await openAttachForm();

    fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xmlFile()] } });
    expect(screen.getByRole('button', { name: 'Anexar NF-e' })).toBeDisabled();
  });

  it('warns the admin to check the DANFE when its chave could not be read', async () => {
    await openAttachForm(false);

    fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xmlFile()] } });
    fireEvent.change(screen.getByLabelText('DANFE em PDF (obrigatório)'), { target: { files: [danfeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: 'Anexar NF-e' }));

    await waitFor(() => expect(mockedToast.warning).toHaveBeenCalledWith(
      expect.stringContaining(manualDoc.chave),
    ));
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

  it('lets the 44-digit access key wrap instead of overflowing its card on a phone', async () => {
    mockedAxios.get.mockResolvedValue({ data: { data: order({ fiscalDocument: manualDoc }) } });

    render(<OrderDetailPage />);

    const key = await screen.findByText(manualDoc.chave);
    expect(key).toHaveClass('break-all');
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

  describe('a failed or stuck NF-e emission (fix-nfe-emission-failure-recovery)', () => {
    const FAILED_COPY = 'Não conseguiu ser emitida. Tente emitir manualmente.';
    const doc = (overrides: Record<string, unknown>) => ({
      status: 'ERROR',
      source: 'PROVIDER',
      chave: null,
      xmlUrl: null,
      danfeUrl: null,
      failureMessage: null,
      stuck: false,
      reconcileError: null,
      ...overrides,
    });

    it('shows the owner copy and the provider reason for an ERROR document, with attach and re-emit', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { data: order({ fiscalDocument: doc({ failureMessage: 'Saldo insuficiente para emitir a NF-e.' }) }) },
      });

      render(<OrderDetailPage />);

      expect(await screen.findByText(FAILED_COPY)).toBeInTheDocument();
      expect(screen.getByText('Saldo insuficiente para emitir a NF-e.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Anexar NF-e emitida por fora' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reemitir' })).toBeInTheDocument();
    });

    it('treats a PROCESSING document stuck past the threshold as failed: copy and attach, but no re-emit', async () => {
      mockedAxios.get.mockResolvedValue({
        data: { data: order({ fiscalDocument: doc({ status: 'PROCESSING', stuck: true }) }) },
      });

      render(<OrderDetailPage />);

      expect(await screen.findByText(FAILED_COPY)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Anexar NF-e emitida por fora' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reemitir' })).not.toBeInTheDocument();
    });

    it('does not call a recent PROCESSING document failed, and offers neither attach nor re-emit', async () => {
      mockedAxios.get.mockResolvedValue({ data: { data: order({ fiscalDocument: doc({ status: 'PROCESSING' }) }) } });

      render(<OrderDetailPage />);

      expect(await screen.findByText('Nota Fiscal')).toBeInTheDocument();
      expect(screen.queryByText(FAILED_COPY)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Anexar NF-e emitida por fora' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reemitir' })).not.toBeInTheDocument();
    });

    it('surfaces a failed lazy reconcile instead of hiding it', async () => {
      mockedAxios.get.mockResolvedValue({
        data: {
          data: order({
            fiscalDocument: doc({ status: 'PROCESSING', reconcileError: 'Não foi possível consultar o status da NF-e agora.' }),
          }),
        },
      });

      render(<OrderDetailPage />);

      expect(await screen.findByText('Não foi possível consultar o status da NF-e agora.')).toBeInTheDocument();
    });

    it('does not offer "Emitir NF-e" for an order awaiting payment (AD20), and says why', async () => {
      mockedAxios.get.mockResolvedValue({ data: { data: order({ status: 'AWAITING_PAYMENT' }) } });

      render(<OrderDetailPage />);

      expect(await screen.findByText('Nenhuma NF-e emitida para este pedido.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Emitir NF-e' })).not.toBeInTheDocument();
      expect(screen.getByText('A NF-e só pode ser emitida depois da aprovação do pagamento.')).toBeInTheDocument();
    });
  });

  describe('Despachei por fora (manual-fulfilment D4/D5)', () => {
    const post = () => (axios as unknown as { post: jest.Mock }).post;
    const draftShipment = { id: 's1', status: 'DRAFT', trackingCode: null, trackingUrl: null, labelUrl: null, packagingConfirmedAt: null, packages: [] };

    function given(data: ReturnType<typeof order>) {
      let dispatched = false;
      mockedAxios.get.mockImplementation(async (url: string) =>
        url === '/api/admin/orders/order-1'
          ? { data: { data: dispatched ? { ...data, status: 'SHIPPED', shipment: { ...draftShipment, status: 'POSTED' } } : data } }
          : { data: { data: [] } },
      );
      post().mockImplementation(async () => {
        dispatched = true;
        return { data: { data: { status: 'POSTED' } } };
      });
    }

    it('from separation, the status control offers neither Enviado nor Entregue — only Cancelado', async () => {
      given(order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: draftShipment }));

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('combobox'));

      expect(await screen.findByRole('option', { name: 'Cancelado' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: 'Enviado' })).not.toBeInTheDocument();
      expect(screen.queryByRole('option', { name: 'Entregue' })).not.toBeInTheDocument();
    });

    it('says which SuperFrete code it takes: the internal id, not the panel number or the tracking code', async () => {
      given(order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: draftShipment }));

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Despachei por fora' }));

      // Real-app QA 2026-10-19: the API rejects "SND-000006554", its digits and the tracking code.
      expect(screen.getByLabelText('ID interno do pedido na SuperFrete')).toHaveAttribute('placeholder', 'ex.: 6yU3JPLJoMn6G3WX2XZx');
      expect(screen.getByText(/Não é o “Pedido Nº SND-…” nem o código de rastreio\./)).toBeInTheDocument();
      expect(screen.getByText(/Etiqueta comprada no painel da SuperFrete\? Use “Outra transportadora”/)).toBeInTheDocument();
    });

    it('records a SuperFrete label by its internal id, then reloads the order', async () => {
      given(order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: draftShipment }));

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Despachei por fora' }));
      fireEvent.change(screen.getByLabelText('ID interno do pedido na SuperFrete'), { target: { value: ' sf-123 ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Registrar despacho' }));

      await waitFor(() => expect(post()).toHaveBeenCalledWith('/api/admin/orders/order-1/dispatch-external', { superfreteOrderId: 'sf-123' }));
      await waitFor(() => expect(mockedToast.success).toHaveBeenCalledWith('Despacho registrado. O comprador foi avisado por e-mail.'));
      expect(await screen.findByText('Enviado')).toBeInTheDocument();
    });

    it('records another carrier by name and tracking code', async () => {
      given(order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: draftShipment }));

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Despachei por fora' }));
      fireEvent.click(screen.getByRole('button', { name: 'Outra transportadora' }));
      expect(screen.getByText('O rastreio não é automático: marque o pedido como Entregue quando ele chegar.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Transportadora'), { target: { value: 'Correios' } });
      fireEvent.change(screen.getByLabelText('Código de rastreio'), { target: { value: 'AA123456789BR' } });
      fireEvent.click(screen.getByRole('button', { name: 'Registrar despacho' }));

      await waitFor(() => expect(post()).toHaveBeenCalledWith('/api/admin/orders/order-1/dispatch-external', {
        carrier: 'Correios',
        trackingCode: 'AA123456789BR',
      }));
    });

    it('is disabled, with the reason, while the order has no authorized NF-e', async () => {
      given(order({ status: 'SEPARATING', shipment: draftShipment }));

      render(<OrderDetailPage />);

      expect(await screen.findByRole('button', { name: 'Despachei por fora' })).toBeDisabled();
      expect(screen.getByText('Emita ou anexe a NF-e antes de registrar o despacho.')).toBeInTheDocument();
    });

    it.each([
      ['the shipment already has a label', order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: { ...draftShipment, status: 'LABEL_PURCHASED' } })],
      ['the label waits for the SuperFrete confirmation', order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: { ...draftShipment, superfreteOrderId: 'sf-1' } })],
      ['the order is SHIPPED', order({ status: 'SHIPPED', fiscalDocument: manualDoc, shipment: { ...draftShipment, status: 'POSTED' } })],
      ['the order is unpaid', order({ status: 'AWAITING_PAYMENT' })],
      ['there is no shipment draft at all (the server would refuse it)', order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: null })],
      ['an item batch has not launched yet (pre-sale)', order({ status: 'SEPARATING', fiscalDocument: manualDoc, shipment: draftShipment, launched: false })],
    ])('is not offered when %s', async (_label, data) => {
      given(data);

      render(<OrderDetailPage />);

      expect(await screen.findByText('Envio')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Despachei por fora' })).not.toBeInTheDocument();
    });
  });

  describe('Substituir NF-e', () => {
    const put = () => (axios as unknown as { put: jest.Mock }).put;

    beforeEach(() => {
      put().mockReset();
    });

    async function openReplaceForm(previousChave: string | null) {
      mockedAxios.get.mockResolvedValue({ data: { data: order({ fiscalDocument: manualDoc }) } });
      put().mockResolvedValue({ data: { data: { status: 'AUTHORIZED' }, danfeChaveFound: true, previousChave } });

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Substituir NF-e' }));
      fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xmlFile()] } });
      fireEvent.change(screen.getByLabelText('DANFE em PDF (obrigatório)'), { target: { files: [danfeFile()] } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar nova NF-e' }));
      await waitFor(() => expect(put()).toHaveBeenCalledWith('/api/admin/orders/order-1/nfe/manual', expect.any(FormData)));
    }

    it('re-uploads the XML and the DANFE; the same chave just confirms', async () => {
      await openReplaceForm(null);
      await waitFor(() => expect(mockedToast.success).toHaveBeenCalledWith('NF-e substituída com sucesso.'));
    });

    it('with another chave, tells the admin to cancel the previous NF-e in the emitter', async () => {
      await openReplaceForm('35261011222333000181550010000000091123456789');
      await waitFor(() => expect(mockedToast.warning).toHaveBeenCalledWith(
        expect.stringContaining('35261011222333000181550010000000091123456789'),
      ));
      expect(mockedToast.warning.mock.calls[0][0]).toContain('emissor');
    });

    it('with another chave and a PDF without it, gives both warnings', async () => {
      mockedAxios.get.mockResolvedValue({ data: { data: order({ fiscalDocument: manualDoc }) } });
      put().mockResolvedValue({
        data: { data: { status: 'AUTHORIZED', chave: 'NEW-CHAVE' }, danfeChaveFound: false, previousChave: 'OLD-CHAVE' },
      });

      render(<OrderDetailPage />);
      fireEvent.click(await screen.findByRole('button', { name: 'Substituir NF-e' }));
      fireEvent.change(screen.getByLabelText('XML da NF-e (obrigatório)'), { target: { files: [xmlFile()] } });
      fireEvent.change(screen.getByLabelText('DANFE em PDF (obrigatório)'), { target: { files: [danfeFile()] } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar nova NF-e' }));

      await waitFor(() => expect(mockedToast.warning).toHaveBeenCalled());
      const messages = mockedToast.warning.mock.calls.map(([message]) => String(message)).join(' ');
      expect(messages).toContain('OLD-CHAVE');
      expect(messages).toContain('NEW-CHAVE');
      expect(messages).toContain('PDF');
    });

    it.each([
      ['the shipment already has a label', order({ fiscalDocument: manualDoc, shipment: { id: 's1', status: 'LABEL_PURCHASED', packages: [] } })],
      ['the label waits for the SuperFrete confirmation', order({ fiscalDocument: manualDoc, shipment: { id: 's1', status: 'DRAFT', superfreteOrderId: 'sf-1', packages: [] } })],
      ['the order is SHIPPED', order({ status: 'SHIPPED', fiscalDocument: manualDoc })],
      ['the NF-e came from Dados Jah', order({ fiscalDocument: { ...manualDoc, source: 'PROVIDER' } })],
      ['the order was cancelled', order({ status: 'CANCELLED', fiscalDocument: manualDoc })],
    ])('is not offered when %s', async (_label, data) => {
      // The Envio card also reads the packaging catalog; only the order URL returns the order.
      mockedAxios.get.mockImplementation(async (url: string) =>
        url === '/api/admin/orders/order-1' ? { data: { data } } : { data: { data: [] } },
      );

      render(<OrderDetailPage />);

      expect(await screen.findByText('Autorizada')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Substituir NF-e' })).not.toBeInTheDocument();
    });
  });
});

// AD24 (fix-admin-session-api-refresh): any fetch error used to read "Pedido não encontrado."
describe('/admin/orders/[id] — load errors', () => {
  const failWith = (status: number, code: string, error: string) =>
    Object.assign(new Error(error), { isAxiosError: true, response: { status, data: { error, code } } });

  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  it.each([
    [404, 'NOT_FOUND', 'Pedido não encontrado.', 'Pedido não encontrado.'],
    [403, 'AUTHORIZATION_ERROR', 'Acesso não autorizado.', 'Você não tem acesso a este pedido.'],
    [401, 'TOKEN_EXPIRED', 'Sessão expirada.', 'Sua sessão terminou. Entre novamente.'],
    [500, 'INTERNAL_SERVER_ERROR', 'Erro interno.', 'Não foi possível carregar o pedido. Tente novamente.'],
  ])('a %i says what went wrong', async (status, code, error, shown) => {
    mockedAxios.get.mockRejectedValue(failWith(status, code, error));
    render(<OrderDetailPage />);
    expect(await screen.findByText(shown)).toBeInTheDocument();
    if (status !== 404) expect(screen.queryByText('Pedido não encontrado.')).not.toBeInTheDocument();
  });
});

// admin-layout-legibility B-11: a hydration error, <div> inside <p>, on this page.
// React reports invalid nesting through console.error; a page full of data must
// produce none.
describe('/admin/orders/[id] — valid HTML nesting', () => {
  it('renders no block element inside a <p>', async () => {
    const errors: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    });
    try {
      const fullOrder = {
        data: {
          data: order({
            status: 'SHIPPED',
            orderItems: [{ id: 'item-1', productId: 'p1', quantity: 2, price: 50, batchId: 'b1', productName: 'Essência' }],
            promotions: [{ id: 'pr1', code: 'BEMVINDO', name: 'Boas-vindas', appliedAmount: 10 }],
            statusHistory: [
              { id: 'h1', status: 'PAYMENT_APPROVED', createdAt: '2026-10-01T00:00:00.000Z' },
              { id: 'h2', status: 'SHIPPED', createdAt: '2026-10-02T00:00:00.000Z' },
            ],
            shippingAddress: { street: 'Rua A', number: '1', complement: 'Casa', district: 'Centro', city: 'São Paulo', state: 'SP', cep: '01000-000' },
            shipment: {
              id: 's1',
              status: 'POSTED',
              trackingCode: 'BR123',
              trackingUrl: 'https://rastreio.example.test/BR123',
              labelUrl: null,
              packagingConfirmedAt: '2026-10-02T00:00:00.000Z',
              packages: [{ id: 'pk1', packagingOptionId: null, weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150, contentsJson: [{ productId: 'p1', quantity: 2 }] }],
            },
            openTasks: [{ id: 't1', type: 'NFE_EMISSION_FAILED', message: 'Falha', createdAt: '2026-10-02T00:00:00.000Z' }],
            fiscalDocument: { id: 'f1', status: 'AUTHORIZED', chave: '3'.repeat(44), numero: '1', serie: '1', source: 'MANUAL', danfeUrl: null, xmlUrl: null, errorMessage: null },
          }),
        },
      };
      // The shipment card reads the packaging options through the same client.
      mockedAxios.get.mockImplementation((url: string) =>
        Promise.resolve(/packag/i.test(url) ? { data: { data: [] } } : fullOrder),
      );
      render(<OrderDetailPage />);
      await screen.findByText('Essência');
      const nesting = errors.filter((e) => /cannot be a descendant of|cannot contain a nested|validateDOMNesting|hydration/i.test(e));
      expect(nesting).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});


// admin-mobile-detail-and-forms 1.1: jsdom has no layout, so the phone layout is pinned by the
// responsive classes that produce it (one column below `md`, wrapping title and status).
describe('/admin/orders/[id] — phone layout', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
    mockedAxios.get.mockResolvedValue({ data: { data: order() } });
  });

  it('stacks the info card into one column below md, so labels never overlap values', async () => {
    render(<OrderDetailPage />);

    const label = await screen.findByText('Cliente');
    const grid = label.parentElement;
    expect(grid).toHaveClass('grid-cols-1', 'md:grid-cols-2');
    expect(grid).not.toHaveClass('grid-cols-2');
  });

  it('lets the title wrap instead of being cut', async () => {
    render(<OrderDetailPage />);

    const title = await screen.findByRole('heading', { level: 1 });
    expect(title).toHaveClass('break-words');
    expect(title.parentElement).toHaveClass('min-w-0');
  });

  it('lets the status row wrap and the status picker use the full width on a phone', async () => {
    render(<OrderDetailPage />);

    const statusLabel = await screen.findByText('Status:');
    const row = statusLabel.parentElement?.parentElement;
    expect(row).toHaveClass('flex-wrap');
    const picker = await screen.findByRole('combobox');
    expect(picker).toHaveClass('w-full', 'md:w-52');
  });
});
