import { NotFoundError, ExternalServiceError } from '@/lib/errors';

/** A `.where(...)` result supporting `.include().first()`, keyed by nothing — one instance per fixture. */
function ormChain(result: unknown) {
  const chain: Record<string, jest.Mock> = {};
  chain.include = jest.fn().mockReturnValue(chain);
  chain.first = jest.fn().mockResolvedValue(result);
  return chain;
}

const mockDb = {
  orm: {
    public: {
      Order: { where: jest.fn() },
      Shipment: { where: jest.fn() },
      FiscalDocument: { where: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));

const mockGetStoreConfig = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: () => mockGetStoreConfig(),
}));

const mockGetSignedUrl = jest.fn();
jest.mock('@/services/storage/s3.service', () => ({
  S3Service: { getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args) },
}));

import {
  sendOrderConfirmedEmail,
  sendCancelledEmail,
  sendAdminOrderConfirmedEmail,
  sendShippedEmail,
  sendDeliveredEmail,
  sendNfeAuthorizedEmail,
  sendAdminOrderShippedEmail,
  sendAdminOrderDeliveredEmail,
} from './order-notification.service';

const originalFetch = global.fetch;
const originalBrevoKey = process.env.BREVO_API_KEY;
const originalMockOtp = process.env.MOCK_OTP;

function orderFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    subtotal: '199.90',
    shipping: '20.00',
    discount: '0.00',
    total: '219.90',
    user: { id: 'user-1', name: 'Cliente Teste', email: 'cliente@example.com' },
    orderItems: [
      {
        id: 'item-1',
        productId: 'product-1',
        quantity: 1,
        price: '199.90',
        product: { id: 'product-1', name: 'Óleo Essencial' },
        batch: { id: 'batch-1', status: 'ACTIVE' },
      },
    ],
    shippingAddress: {
      recipientName: 'Cliente Teste',
      cep: '01310-100',
      street: 'Avenida Paulista',
      number: '1000',
      complement: 'Apto 12',
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
    ...overrides,
  };
}

function makeItems(count: number): Array<Record<string, unknown>> {
  return Array.from({ length: count }, (_, i) => ({
    id: `item-${i + 1}`,
    productId: `product-${i + 1}`,
    quantity: 1,
    price: '10.00',
    product: { id: `product-${i + 1}`, name: `Produto ${i + 1}` },
    batch: { id: `batch-${i + 1}`, status: 'ACTIVE' },
  }));
}

function storeConfigFixture(overrides: Record<string, unknown> = {}) {
  return { adminNotificationEmail: null, ...overrides };
}

/** transactional-email-presentation "The card grows with the email's content". */
function expectInsideCard(html: string, texts: string[]): void {
  const top = html.indexOf('email-card-top.png');
  const bottom = html.indexOf('email-card-bottom.png');
  expect(top).toBeGreaterThan(-1);
  for (const text of texts) {
    const at = html.indexOf(text);
    expect(at).toBeGreaterThan(top);
    expect(at).toBeLessThan(bottom);
  }
}

describe('OrderNotificationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.BREVO_API_KEY = 'test-key';
    delete process.env.MOCK_OTP;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
    mockGetStoreConfig.mockResolvedValue(storeConfigFixture());
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.BREVO_API_KEY = originalBrevoKey;
    process.env.MOCK_OTP = originalMockOtp;
  });

  describe('sendOrderConfirmedEmail', () => {
    it('throws for a missing order', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(null));
      await expect(sendOrderConfirmedEmail('missing')).rejects.toThrow(NotFoundError);
    });

    it('sends the normal variant when every item batch is ACTIVE, to the buyer email, with the order id and /pedido link', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendOrderConfirmedEmail('order-1');

      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.brevo.com/v3/smtp/email',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"to":[{"email":"cliente@example.com"}]'),
        }),
      );
      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.htmlContent).toContain('order-1');
      expect(body.htmlContent).toContain('#order-1');
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1');
      expect(body.htmlContent).not.toContain('/perfil/pedidos/#order-1');
      expect(body.htmlContent).toContain('Feliz encontro, Cliente.');
      expect(body.htmlContent).not.toContain('pré-venda');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });

    it('shows the item list, price summary, and delivery address', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendOrderConfirmedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.htmlContent).toContain('Óleo Essencial');
      expect(body.htmlContent).toContain('Subtotal');
      expect(body.htmlContent).toContain('Total');
      expect(body.htmlContent).toContain('Avenida Paulista');
      expect(body.htmlContent).toContain('São Paulo');
    });

    it('keeps a long order inside the card, between its torn top and bottom edges', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({ orderItems: makeItems(9) })));

      await sendOrderConfirmedEmail('order-1');

      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expectInsideCard(html, ['Produto 1', 'Produto 9', 'Total', 'Avenida Paulista']);
    });

    it('sends the pre-sale variant naming the item when at least one item batch is not ACTIVE', async () => {
      const order = orderFixture({
        orderItems: [
          {
            id: 'item-1',
            productId: 'product-1',
            product: { id: 'product-1', name: 'Óleo Essencial Edição Especial' },
            batch: { id: 'batch-2', status: 'PRE_SALE' },
          },
        ],
      });
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(order));

      await sendOrderConfirmedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.htmlContent).toContain('Óleo Essencial Edição Especial');
    });

    it.each([
      ['SOLD_OUT with a past launchDate (sold out after launch)', { status: 'SOLD_OUT', launchDate: '2020-01-01T00:00:00.000Z' }, false],
      ['SOLD_OUT with no launchDate', { status: 'SOLD_OUT', launchDate: null }, false],
      ['SOLD_OUT with a future launchDate (pre-sale sold out early)', { status: 'SOLD_OUT', launchDate: '2999-01-01T00:00:00.000Z' }, true],
    ])('picks the variant by the launch rule: %s', async (_label, batch, preSale) => {
      const order = orderFixture({
        orderItems: [
          {
            id: 'item-1',
            productId: 'product-1',
            product: { id: 'product-1', name: 'Óleo Esgotado Teste' },
            batch: { id: 'batch-3', ...batch },
          },
        ],
      });
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(order));

      await sendOrderConfirmedEmail('order-1');

      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expect(html.includes('pré-venda')).toBe(preSale);
    });

    it('dev-mode (no BREVO_API_KEY) logs instead of sending', async () => {
      delete process.env.BREVO_API_KEY;
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      await sendOrderConfirmedEmail('order-1');

      expect(global.fetch).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('throws ExternalServiceError, not a bare Error, when Brevo responds non-ok', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });

      await expect(sendOrderConfirmedEmail('order-1')).rejects.toThrow(ExternalServiceError);
    });
  });

  describe('sendCancelledEmail', () => {
    it('throws for a missing order', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(null));
      await expect(sendCancelledEmail('missing', 'Motivo qualquer.')).rejects.toThrow(NotFoundError);
    });

    it('sends to the buyer, including the reason, order id, and /pedido link', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendCancelledEmail('order-1', 'Cliente desistiu da compra.');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'cliente@example.com' }]);
      expect(body.htmlContent).toContain('Cliente desistiu da compra.');
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendAdminOrderConfirmedEmail', () => {
    it('is a no-op — does not call Brevo or warn — when adminNotificationEmail is unset', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: null }));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      await sendAdminOrderConfirmedEmail('order-1');

      expect(global.fetch).not.toHaveBeenCalled();
      expect(mockDb.orm.public.Order.where).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('sends to the configured admin address naming the order, buyer, and total, linking to /admin/orders', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendAdminOrderConfirmedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'admin@essenciacosmica.com' }]);
      expect(body.subject).toBe('Pagamento confirmado no pedido #order-1');
      expect(body.htmlContent).toContain('#order-1');
      expect(body.htmlContent).toContain('Cliente Teste');
      expect(body.htmlContent).toContain('cliente@example.com');
      expect(body.htmlContent).toContain('219.9');
      expect(body.htmlContent).toContain('/admin/orders/order-1');
      expect(body.htmlContent).not.toContain('/admin/orders/#order-1');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendShippedEmail', () => {
    beforeEach(() => {
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    });

    describe('the nota fiscal travels with the shipment', () => {
      beforeEach(() => {
        mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
        mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF123456' }));
      });

      it('links "Ver nota fiscal" to the order page, which signs a fresh DANFE link on every view — never an expiring S3 URL', async () => {
        mockDb.orm.public.FiscalDocument.where.mockReturnValue({
          all: jest.fn().mockResolvedValue([
            { id: 'fiscal-1', status: 'AUTHORIZED', danfeS3Key: 'nfe/abc.pdf', danfeUrl: 'https://provider.example.com/danfe.pdf', supersededById: null, createdAt: '2026-01-01T00:00:00.000Z' },
          ]),
        });

        await sendShippedEmail('order-1');

        expect(mockGetSignedUrl).not.toHaveBeenCalled();
        const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
        expect(html).toMatch(/<a [^>]*href="[^"]*\/perfil\/pedidos\/order-1"[^>]*>Ver nota fiscal<\/a>/);
        expect(html).not.toContain('nfe/abc.pdf');
        expect(html).not.toContain('provider.example.com');
      });

      it('reads the newest non-superseded document: an authorized one superseded by a re-emission in progress links nothing', async () => {
        mockDb.orm.public.FiscalDocument.where.mockReturnValue({
          all: jest.fn().mockResolvedValue([
            { id: 'fiscal-old', status: 'AUTHORIZED', supersededById: 'fiscal-new', createdAt: '2026-01-01T00:00:00.000Z' },
            { id: 'fiscal-new', status: 'PROCESSING', supersededById: null, createdAt: '2026-01-02T00:00:00.000Z' },
          ]),
        });

        await sendShippedEmail('order-1');

        const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
        expect(html).not.toContain('Ver nota fiscal');
      });

      it.each([
        ['no fiscal document', []],
        ['a document that is not AUTHORIZED', [{ id: 'fiscal-1', status: 'PROCESSING', danfeS3Key: null, danfeUrl: 'https://p.example.com/d.pdf', supersededById: null, createdAt: '2026-01-01T00:00:00.000Z' }]],
      ])('still sends, without the DANFE link, when the order has %s', async (_label, docs) => {
        mockDb.orm.public.FiscalDocument.where.mockReturnValue({ all: jest.fn().mockResolvedValue(docs) });

        await sendShippedEmail('order-1');

        const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
        expect(html).toContain('SF123456');
        expect(html).not.toContain('Ver nota fiscal');
        expect(html).not.toContain('https://p.example.com/d.pdf');
      });
    });

    it('includes the tracking code and a /pedido link — not the raw carrier URL', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(
        ormChain({ trackingCode: 'SF123456', trackingUrl: 'https://carrier.example.com/track/SF123456' }),
      );

      await sendShippedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.htmlContent).toContain('SF123456');
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1');
      expect(body.htmlContent).not.toContain('carrier.example.com');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });

    it('shows the item list and delivery address, but not the price summary', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF123456' }));

      await sendShippedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.htmlContent).toContain('Óleo Essencial');
      expect(body.htmlContent).toContain('Avenida Paulista');
      expect(body.htmlContent).not.toContain('Subtotal');
    });

    it('keeps a long shipment inside the card, between its torn top and bottom edges', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({ orderItems: makeItems(9) })));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF123456' }));

      await sendShippedEmail('order-1');

      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expectInsideCard(html, ['Produto 1', 'Produto 9', 'Avenida Paulista']);
    });
  });

  describe('sendDeliveredEmail', () => {
    it('sends a plain delivery confirmation to the buyer', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendDeliveredEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'cliente@example.com' }]);
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendNfeAuthorizedEmail', () => {
    it('throws NotFoundError for a missing order', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(null));
      await expect(sendNfeAuthorizedEmail('missing')).rejects.toThrow(NotFoundError);
    });

    it('sends pt-BR invoice email to the buyer with order code, DANFE link, XML link, and order detail link (no S3/secrets)', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendNfeAuthorizedEmail('order-1');

      expect(mockGetSignedUrl).not.toHaveBeenCalled();
      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'cliente@example.com' }]);
      expect(body.subject).toContain('#order-1');
      expect(body.htmlContent).toContain('Feliz encontro, Cliente.');
      expect(body.htmlContent).toContain('#order-1');
      // fix-nfe-email-links-expired-session: links go through the proxy (silent refresh or login with return),
      // never straight to /api, where an expired session answered "Autenticação necessária".
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1/nota-fiscal?arquivo=danfe');
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1/nota-fiscal?arquivo=xml');
      expect(body.htmlContent).not.toContain('/api/orders/');
      expect(body.htmlContent).toContain('/perfil/pedidos/order-1');
      expect(body.htmlContent).not.toContain('nfe/');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendAdminOrderShippedEmail', () => {
    it('is a no-op when adminNotificationEmail is unset', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: null }));

      await sendAdminOrderShippedEmail('order-1');

      expect(global.fetch).not.toHaveBeenCalled();
      expect(mockDb.orm.public.Order.where).not.toHaveBeenCalled();
    });

    it('sends to the configured admin address with the tracking code, linking to /admin/orders', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF999', trackingUrl: null }));

      await sendAdminOrderShippedEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'admin@essenciacosmica.com' }]);
      expect(body.htmlContent).toContain('SF999');
      expect(body.htmlContent).toContain('/admin/orders/order-1');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('sendAdminOrderDeliveredEmail', () => {
    it('is a no-op when adminNotificationEmail is unset', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: null }));

      await sendAdminOrderDeliveredEmail('order-1');

      expect(global.fetch).not.toHaveBeenCalled();
      expect(mockDb.orm.public.Order.where).not.toHaveBeenCalled();
    });

    it('sends to the configured admin address, linking to /admin/orders', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));

      await sendAdminOrderDeliveredEmail('order-1');

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to).toEqual([{ email: 'admin@essenciacosmica.com' }]);
      expect(body.htmlContent).toContain('/admin/orders/order-1');
      expect(body.htmlContent).not.toMatch(/\{\{\w+\}\}/);
    });
  });

  describe('untrusted values are escaped and missing data does not crash', () => {
    it('escapes the cancellation reason', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      await sendCancelledEmail('order-1', '<a href="x">reembolso</a> & troca');
      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expect(html).toContain('&lt;a href=&quot;x&quot;&gt;reembolso&lt;/a&gt; &amp; troca');
      expect(html).not.toContain('<a href="x">');
    });

    it('escapes the tracking code in the buyer and admin shipped emails', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'AB<i>1</i>' }));
      await sendShippedEmail('order-1');
      await sendAdminOrderShippedEmail('order-1');
      for (const call of (global.fetch as jest.Mock).mock.calls) {
        const html: string = JSON.parse(call[1].body).htmlContent;
        expect(html).toContain('AB&lt;i&gt;1&lt;/i&gt;');
        expect(html).not.toContain('<i>1</i>');
      }
    });

    it('names a pre-sale item without a product as "Produto" instead of throwing', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({
        orderItems: [{ id: 'item-1', quantity: 1, price: '10.00', product: null, batch: { status: 'PRE_SALE' } }],
      })));
      await sendOrderConfirmedEmail('order-1');
      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expect(html).toContain('Este item está em pré-venda e será enviado quando for lançado: <strong>Produto</strong>.');
    });

    it('uses the plural pre-sale sentence for several items', async () => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({
        orderItems: makeItems(2).map((item) => ({ ...item, batch: { status: 'PRE_SALE' } })),
      })));
      await sendOrderConfirmedEmail('order-1');
      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expect(html).toContain('Estes itens estão em pré-venda e serão enviados quando forem lançados: <strong>Produto 1, Produto 2</strong>.');
    });
  });

  /** transactional-email-presentation: buyer order emails open with the brand-voice greeting by first name. */
  describe('buyer greeting', () => {
    it.each([
      ['confirmed', () => sendOrderConfirmedEmail('order-1'), 'Feliz encontro, Cliente.'],
      ['shipped', () => sendShippedEmail('order-1'), 'Feliz encontro, Cliente.'],
      ['delivered', () => sendDeliveredEmail('order-1'), 'Feliz encontro, Cliente.'],
      ['nfe-authorized', () => sendNfeAuthorizedEmail('order-1'), 'Feliz encontro, Cliente.'],
      // Bad news opens directly, without the celebratory greeting (docs/brand-voice.md §7).
      ['cancelled', () => sendCancelledEmail('order-1', 'Pagamento recusado.'), 'Cliente, infelizmente temos uma má notícia.'],
    ])('%s opens with the guide greeting naming the first name', async (_name, send, expected) => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF1' }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([
          { id: 'fd-1', status: 'AUTHORIZED', supersededById: null, danfeS3Key: null, danfeUrl: 'https://p.example.com/d.pdf', createdAt: '2026-10-14T00:00:00Z' },
        ]),
      });

      await send();

      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      // The first plain paragraph of the email body (layout and section headings carry inline styles).
      expect(html.match(/<p>([^<]*)<\/p>/)?.[1]).toBe(expected);
      expect(html).not.toContain('Saudações');
    });
  });

  describe('SEC-01 & escaping across all interpolated fields', () => {
    it('escapes buyer name and email in the admin order confirmed email (SEC-01)', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(
        ormChain(
          orderFixture({
            user: {
              id: 'user-1',
              name: '<a href="https://x.test">Ana</a>',
              email: 'ana+<b>1</b>@example.com',
            },
          }),
        ),
      );

      await sendAdminOrderConfirmedEmail('order-1');

      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      expect(html).toContain('&lt;a href=&quot;https://x.test&quot;&gt;Ana&lt;/a&gt;');
      expect(html).toContain('ana+&lt;b&gt;1&lt;/b&gt;@example.com');
      expect(html).not.toContain('<a href="https://x.test">');
      expect(html).not.toContain('<b>1</b>');
    });

    it('escapes markup in buyer name, product name, shipping address, order id, and total across templates', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      const markupOrder = orderFixture({
        id: 'ord"<img/src=x>',
        total: '<b>219.90</b>',
        user: { id: 'user-1', name: '<script>Ana</script> Silva', email: 'ana@example.com' },
        orderItems: [
          {
            id: 'item-1',
            productId: 'product-1',
            quantity: 1,
            price: '199.90',
            product: { id: 'product-1', name: '<img src=x onerror=alert(1)>' },
            batch: { id: 'batch-1', status: 'PRE_SALE' },
          },
        ],
        shippingAddress: {
          recipientName: '<b>Destinatário</b>',
          cep: '01310-100',
          street: '<script>Rua</script>',
          number: '10<0>',
          complement: '<i class="x">Apto</i>',
          district: 'Bairro & <u>Centro</u>',
          city: 'São <Paulo>',
          state: 'SP',
        },
      });
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(markupOrder));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF1' }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });

      await sendOrderConfirmedEmail('ord"<img/src=x>');
      await sendCancelledEmail('ord"<img/src=x>', 'Motivo');
      await sendShippedEmail('ord"<img/src=x>');
      await sendDeliveredEmail('ord"<img/src=x>');
      await sendNfeAuthorizedEmail('ord"<img/src=x>');
      await sendAdminOrderConfirmedEmail('ord"<img/src=x>');
      await sendAdminOrderShippedEmail('ord"<img/src=x>');
      await sendAdminOrderDeliveredEmail('ord"<img/src=x>');

      const calls = (global.fetch as jest.Mock).mock.calls;
      expect(calls).toHaveLength(8);
      for (const call of calls) {
        const html: string = JSON.parse(call[1].body).htmlContent;
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<img src=x');
        expect(html).not.toContain('<img/src=x>');
        expect(html).not.toContain('<b>Destinatário</b>');
        expect(html).not.toContain('<i class="x">');
        expect(html).not.toContain('<u>Centro</u>');
        expect(html).not.toContain('<b>219.90</b>');
      }
      const confirmedHtml: string = JSON.parse(calls[0][1].body).htmlContent;
      expect(confirmedHtml).toContain('&lt;script&gt;Ana&lt;/script&gt;');
      expect(confirmedHtml).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(confirmedHtml).toContain('&lt;b&gt;Destinatário&lt;/b&gt;');
      expect(confirmedHtml).toContain('#ord&quot;&lt;img/src=x&gt;');
    });
  });

  describe('order email subjects name the order (U-20)', () => {
    beforeEach(() => {
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF1' }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    });

    it.each([
      ['confirmed', (id: string) => sendOrderConfirmedEmail(id)],
      ['cancelled', (id: string) => sendCancelledEmail(id, 'Pagamento recusado.')],
      ['shipped', (id: string) => sendShippedEmail(id)],
      ['delivered', (id: string) => sendDeliveredEmail(id)],
      ['nfe-authorized', (id: string) => sendNfeAuthorizedEmail(id)],
    ])('%s subject includes the order identifier so distinct orders do not thread together', async (_label, send) => {
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({ id: 'order-1' })));
      await send('order-1');
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({ id: 'order-2' })));
      await send('order-2');

      const subject1: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).subject;
      const subject2: string = JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body).subject;
      expect(subject1).toContain('#order-1');
      expect(subject2).toContain('#order-2');
      expect(subject1).not.toBe(subject2);
    });
  });

  // fix-email-preview-repeats-title: the hidden preview repeated the heading, so the inbox snippet read
  // "Pedido confirmado Pedido confirmado …".
  describe('inbox preview adds to the title instead of repeating it', () => {
    beforeEach(() => {
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF1' }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture({ id: 'order-1' })));
    });

    it.each([
      ['confirmed', () => sendOrderConfirmedEmail('order-1')],
      ['cancelled', () => sendCancelledEmail('order-1', 'Pagamento recusado.')],
      ['shipped', () => sendShippedEmail('order-1')],
      ['delivered', () => sendDeliveredEmail('order-1')],
      ['nfe-authorized', () => sendNfeAuthorizedEmail('order-1')],
    ])('%s: the preview text is present and differs from the heading', async (_label, send) => {
      await send();
      const html: string = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).htmlContent;
      const preview = /<div style="display:none[^>]*>([^<]*)/.exec(html)?.[1]?.trim() ?? '';
      const heading = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim() ?? '';
      expect(preview.length).toBeGreaterThan(0);
      expect(preview.startsWith(heading)).toBe(false);
    });
  });

  describe('link colour contrast on the purple card (U-19)', () => {
    function wcagLuminance(hex: string): number {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function contrastRatio(fgHex: string, bgHex: string): number {
      const l1 = wcagLuminance(fgHex);
      const l2 = wcagLuminance(bgHex);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function resolveAnchorColor(tag: string, headCss: string): string {
      const inlineColor = tag.match(/\bstyle="[^"]*?\bcolor\s*:\s*(#[0-9a-fA-F]{6})/i)?.[1];
      if (inlineColor) return inlineColor;
      const cssColor = headCss.match(/\.card-content\s+a\s*\{[^}]*?\bcolor\s*:\s*(#[0-9a-fA-F]{6})/i)?.[1];
      return cssColor ?? '#0000EE'; // unstyled <a> defaults to browser/mail-client link blue
    }

    it('every link inside the purple card (#721F93) meets WCAG AA contrast (>= 4.5:1)', async () => {
      mockGetStoreConfig.mockResolvedValue(storeConfigFixture({ adminNotificationEmail: 'admin@essenciacosmica.com' }));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'SF1' }));
      mockDb.orm.public.FiscalDocument.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([
          { id: 'fd-1', status: 'AUTHORIZED', supersededById: null, createdAt: '2026-01-01T00:00:00.000Z' },
        ]),
      });

      await sendOrderConfirmedEmail('order-1');
      await sendCancelledEmail('order-1', 'Motivo.');
      await sendShippedEmail('order-1');
      await sendDeliveredEmail('order-1');
      await sendNfeAuthorizedEmail('order-1');
      await sendAdminOrderConfirmedEmail('order-1');
      await sendAdminOrderShippedEmail('order-1');
      await sendAdminOrderDeliveredEmail('order-1');

      for (const call of (global.fetch as jest.Mock).mock.calls) {
        const html: string = JSON.parse(call[1].body).htmlContent;
        const headCss = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
        const cardStart = html.indexOf('email-card-top.png');
        const cardEnd = html.indexOf('email-card-bottom.png');
        const cardHtml = html.slice(cardStart, cardEnd);
        const anchors = [...cardHtml.matchAll(/<a\b[^>]*>/gi)].map((m) => m[0]);
        expect(anchors.length).toBeGreaterThan(0);
        for (const anchor of anchors) {
          const fg = resolveAnchorColor(anchor, headCss);
          expect(contrastRatio(fg, '#721F93')).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  });
});
