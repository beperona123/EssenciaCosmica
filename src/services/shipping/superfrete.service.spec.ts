import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';
import type { StoreConfig } from '@/services/config/store-config.service';

const mockGetStoreConfig = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: () => mockGetStoreConfig(),
}));

import { SuperFreteService } from './superfrete.service';

const originalFetch = global.fetch;
const originalToken = process.env.SUPERFRETE_TOKEN;
const originalApiBase = process.env.SUPERFRETE_API_BASE;

const VALID_PACKAGE = { heightCm: 10, widthCm: 20, lengthCm: 30, weightKg: 1 };

function mockStoreConfig(overrides: Partial<StoreConfig> = {}) {
  mockGetStoreConfig.mockResolvedValue({
    id: 'store',
    singleton: true,
    cnpj: '',
    razaoSocial: '',
    nomeFantasia: null,
    inscricaoEstadual: '',
    regimeTributario: 1,
    logradouro: '',
    numero: '',
    complemento: null,
    bairro: '',
    municipio: '',
    municipioIbge: null,
    cep: '',
    uf: '',
    nfeSerie: 1,
    superFreteFromCep: '01310100',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
    defaultServiceIds: '1,2,17',
    insuranceDefaultEnabled: false,
    packingFillFactor: '1.30',
    packingMaxBoxes: 3,
    walletLowBalanceThreshold: null,
    concurrentLabelCap: 5,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

describe('SuperFreteService', () => {
  beforeEach(() => {
    process.env.SUPERFRETE_TOKEN = 'test-token';
    global.fetch = jest.fn();
    mockStoreConfig();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.SUPERFRETE_TOKEN;
    else process.env.SUPERFRETE_TOKEN = originalToken;
    if (originalApiBase === undefined) delete process.env.SUPERFRETE_API_BASE;
    else process.env.SUPERFRETE_API_BASE = originalApiBase;
  });

  // Real-app QA 2026-10-19: every buyer address is stored masked (`cepField` = 00000-000), and
  // a masked CEP made every live quote fall back to the flat price.
  it('quotes a masked CEP, sending digits', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 1, name: 'PAC', price: '23.61', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
      ],
    });

    await SuperFreteService.calculate({ fromCep: '01310-100', toCep: '20040-020', serviceIds: [1], package: VALID_PACKAGE });

    const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.from).toEqual({ postal_code: '01310100' });
    expect(body.to).toEqual({ postal_code: '20040020' });
  });

  it('still refuses a CEP that is not the 00000-000 mask or 8 digits', async () => {
    await expect(
      SuperFreteService.calculate({ fromCep: '01310100', toCep: 'CEP 20040-020 (apto)', serviceIds: [1], package: VALID_PACKAGE }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws InfrastructureError when SUPERFRETE_TOKEN is unset, without calling fetch', async () => {
    delete process.env.SUPERFRETE_TOKEN;

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1, 2],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(InfrastructureError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends from/to/services/package and the Bearer + User-Agent headers', async () => {
    process.env.SUPERFRETE_API_BASE = 'https://sandbox.superfrete.com/api/v0';
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 1, name: 'PAC', price: '23.61', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
      ],
    });

    await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1, 2],
      package: VALID_PACKAGE,
      insuranceValue: 150,
    });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://sandbox.superfrete.com/api/v0/calculator');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-token');
    expect(init.headers['User-Agent']).toBe('Essência Cósmica (contato@essenciacosmica.com)');
    expect(init.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(init.body);
    expect(body.from).toEqual({ postal_code: '01310100' });
    expect(body.to).toEqual({ postal_code: '20040020' });
    expect(body.services).toBe('1,2');
    expect(body.package).toEqual({ height: 10, width: 20, length: 30, weight: 1 });
    expect(body.options.insurance_value).toBe(150);
  });

  it('maps the option array into normalised quote options', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 1,
          name: 'PAC',
          price: '23.61',
          company: { name: 'Correios' },
          delivery_time: 5,
          delivery_range: { min: 4, max: 6 },
          error: null,
        },
      ],
    });

    const options = await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1],
      package: VALID_PACKAGE,
    });

    expect(options).toEqual([
      {
        serviceId: 1,
        name: 'PAC',
        carrier: 'Correios',
        price: 23.61,
        deliveryDays: 5,
        deliveryRangeMin: 4,
        deliveryRangeMax: 6,
      },
    ]);
  });

  it('filters out options the carrier marked as errored', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 1, name: 'PAC', price: '23.61', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
        { id: 2, name: 'SEDEX', price: null, company: { name: 'Correios' }, delivery_time: null, delivery_range: null, error: 'Serviço indisponível' },
      ],
    });

    const options = await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1, 2],
      package: VALID_PACKAGE,
    });

    expect(options).toHaveLength(1);
    expect(options[0].serviceId).toBe(1);
  });

  it('keeps the network failure as the cause, with no user-facing message of its own', async () => {
    const networkError = new Error('network down');
    (global.fetch as jest.Mock).mockRejectedValue(networkError);

    const error = await SuperFreteService.calculate({
      fromCep: '01310100',
      toCep: '20040020',
      serviceIds: [1],
      package: VALID_PACKAGE,
    }).catch((e) => e);

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error.message).toContain('SuperFrete');
    expect(error.cause).toBe(networkError);
    expect(error.userMessage).toBeUndefined();
  });

  it('throws ExternalServiceError when the network call itself fails', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('throws ExternalServiceError on a non-ok response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, json: async () => ({}) });

    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('throws a local ValidationError for an invalid CEP, without calling fetch', async () => {
    await expect(
      SuperFreteService.calculate({
        fromCep: '0131010', // 7 digits
        toCep: '20040020',
        serviceIds: [1],
        package: VALID_PACKAGE,
      }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws a local ValidationError for an out-of-bounds package, without calling fetch', async () => {
    await expect(
      SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1],
        package: { heightCm: 200, widthCm: 20, lengthCm: 30, weightKg: 1 }, // exceeds 150cm side max
      }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // fix-carrier-min-dimensions: PAC/SEDEX minimum is 15 × 10 × 1 cm (SuperFrete). The old constant
  // used the Mini Envios maximum (24 × 16 × 4) as the minimum and refused the real 16 × 11 × 3 box.
  describe('PAC/SEDEX minimum dimensions', () => {
    const okFetch = () =>
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => [
          { id: 1, name: 'PAC', price: '19.90', company: { name: 'Correios' }, delivery_time: 5, delivery_range: { min: 4, max: 6 }, error: null },
        ],
      });
    const quote = (dims: { lengthCm: number; widthCm: number; heightCm: number }) =>
      SuperFreteService.calculate({ fromCep: '01310100', toCep: '20040020', serviceIds: [1], package: { ...dims, weightKg: 0.3 } });
    const label = (dims: { lengthCm: number; widthCm: number; heightCm: number }) =>
      SuperFreteService.createCart({ ...VALID_CART_INPUT, volumes: [{ ...VALID_VOLUME, ...dims, weightKg: 0.3 }] });

    it('quotes a 16 × 11 × 3 cm package', async () => {
      okFetch();
      await expect(quote({ lengthCm: 16, widthCm: 11, heightCm: 3 })).resolves.toBeDefined();
      expect(global.fetch).toHaveBeenCalled();
    });

    it('accepts a 16 × 11 × 3 cm label volume', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ id: 'cart-order-1', price: '19.90' }) });
      await expect(label({ lengthCm: 16, widthCm: 11, heightCm: 3 })).resolves.toBeDefined();
    });

    it.each([
      [14, 10, 1],
      [15, 9, 1],
      [15, 10, 0],
    ])('refuses %i × %i × %i cm locally, for the quote and the label', async (lengthCm, widthCm, heightCm) => {
      await expect(quote({ lengthCm, widthCm, heightCm })).rejects.toThrow(ValidationError);
      await expect(label({ lengthCm, widthCm, heightCm })).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('MOCK_SUPERFRETE', () => {
    const originalMock = process.env.MOCK_SUPERFRETE;

    beforeEach(() => {
      process.env.MOCK_SUPERFRETE = '1';
    });

    afterEach(() => {
      if (originalMock === undefined) delete process.env.MOCK_SUPERFRETE;
      else process.env.MOCK_SUPERFRETE = originalMock;
    });

    // The test gap behind the masked-CEP fallback: the mock returned before validating, so the
    // mocked integration/e2e suites never ran the real input checks.
    it('still validates the input, like the real client', async () => {
      await expect(
        SuperFreteService.calculate({ fromCep: '01310100', toCep: '123', serviceIds: [1], package: VALID_PACKAGE }),
      ).rejects.toThrow(ValidationError);
      await expect(
        SuperFreteService.createCart({ ...VALID_CART_INPUT, to: { ...VALID_ADDRESS, postalCode: '123' } }),
      ).rejects.toThrow(ValidationError);
      await expect(SuperFreteService.getOrderInfo('')).rejects.toThrow(ValidationError);
    });

    it('returns canned options with no network call and no token required', async () => {
      delete process.env.SUPERFRETE_TOKEN;

      const options = await SuperFreteService.calculate({
        fromCep: '01310100',
        toCep: '20040020',
        serviceIds: [1, 2],
        package: VALID_PACKAGE,
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(options.map((o) => o.serviceId)).toEqual([1, 2]);
      expect(options[0].price).toBeGreaterThan(0);
    });

    it('mocks every fulfilment method with no network call and no token required', async () => {
      delete process.env.SUPERFRETE_TOKEN;

      const cart = await SuperFreteService.createCart(VALID_CART_INPUT);
      expect(cart.orderId).toBeTruthy();

      const checkout = await SuperFreteService.checkout([cart.orderId]);
      expect(checkout[0].trackingCode).toBeTruthy();

      const printed = await SuperFreteService.printTag([cart.orderId]);
      expect(printed.url).toBeTruthy();

      const info = await SuperFreteService.getOrderInfo(cart.orderId);
      expect(info.id).toBe(cart.orderId);

      const list = await SuperFreteService.listOrders({});
      expect(Array.isArray(list)).toBe(true);

      const cancelled = await SuperFreteService.cancelOrder(cart.orderId, 'Motivo de teste para cancelamento.');
      expect(cancelled.ok).toBe(true);

      const user = await SuperFreteService.getUser();
      expect(user.balance).toBeGreaterThan(0);
      expect(user.limits.shipmentsAvailable).toBeGreaterThan(0);

      const webhook = await SuperFreteService.registerWebhook('https://example.com/webhooks/superfrete', ['order.posted'], 'Loja');
      expect(webhook.ok).toBe(true);

      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  const VALID_ADDRESS = {
    name: 'Loja Essência Cósmica',
    phone: '11999999999',
    document: '12345678901',
    postalCode: '01310100',
    address: 'Av. Paulista',
    number: '1000',
    complement: null,
    district: 'Bela Vista',
    city: 'São Paulo',
    stateAbbr: 'SP',
  };

  const VALID_VOLUME = { heightCm: 10, widthCm: 20, lengthCm: 30, weightKg: 1 };

  const VALID_CART_INPUT = {
    serviceId: 1,
    from: VALID_ADDRESS,
    to: { ...VALID_ADDRESS, name: 'Cliente Teste', document: null },
    volumes: [VALID_VOLUME],
    insuranceValue: 150,
    nonCommercial: false,
    invoiceKey: '3'.repeat(44),
    invoiceNumber: '123',
    tag: 'order-123',
    tagUrl: 'https://admin.example.com/admin/orders/order-123',
  };

  describe('createCart', () => {
    it('sends from/to/service/volumes/options and maps the created cart order', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'cart-order-1', price: '19.90' }),
      });

      const result = await SuperFreteService.createCart(VALID_CART_INPUT);

      const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/cart');
      expect(init.method).toBe('POST');
      expect(init.headers.Authorization).toBe('Bearer test-token');

      const body = JSON.parse(init.body);
      expect(body.service).toBe(1);
      expect(body.from.postal_code).toBe('01310100');
      expect(body.to.postal_code).toBe('01310100');
      expect(body.volumes).toEqual([{ height: 10, width: 20, length: 30, weight: 1, insurance_value: 0 }]);
      expect(body.options.insurance_value).toBe(150);
      expect(body.options.non_commercial).toBe(false);
      expect(body.options.invoice).toEqual({ key: '3'.repeat(44), number: '123' });
      expect(body.options.tags).toEqual([{ tag: 'order-123', url: 'https://admin.example.com/admin/orders/order-123' }]);
      expect(body.platform).toBe('Essência Cósmica');

      expect(result).toEqual({ orderId: 'cart-order-1', price: 19.9, raw: { id: 'cart-order-1', price: '19.90' } });
    });

    it('throws ValidationError for an invalid CEP, without calling fetch', async () => {
      await expect(
        SuperFreteService.createCart({ ...VALID_CART_INPUT, to: { ...VALID_ADDRESS, postalCode: '123' } }),
      ).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    // Addresses are stored masked (`cepField` = 00000-000): the label must still go out.
    it('sends a masked CEP as digits', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ id: 'cart-order-1', price: '19.90' }) });

      await SuperFreteService.createCart({ ...VALID_CART_INPUT, to: { ...VALID_ADDRESS, postalCode: '20040-020' } });

      const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(body.to.postal_code).toBe('20040020');
    });

    it('throws ValidationError for an out-of-bounds volume, without calling fetch', async () => {
      await expect(
        SuperFreteService.createCart({ ...VALID_CART_INPUT, volumes: [{ ...VALID_VOLUME, weightKg: 200 }] }),
      ).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('throws ExternalServiceError with provider diagnostics on a non-ok response', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => '{"message":"CEP de origem nao pertence a UF"}',
      });
      const err = await SuperFreteService.createCart(VALID_CART_INPUT).catch((e) => e);
      expect(err).toBeInstanceOf(ExternalServiceError);
      expect(err.provider).toEqual({
        provider: 'SuperFrete',
        operation: 'createCart',
        status: 422,
        body: '{"message":"CEP de origem nao pertence a UF"}',
      });
    });
  });

  describe('checkout', () => {
    it('sends the order ids and maps the purchased tracking/label info', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          purchase: {
            orders: [{ id: 'cart-order-1', tracking: 'SF123456789BR', price: '19.90', status: 'posted' }],
          },
        }),
      });

      const [url, init] = await captureFetchCall(() => SuperFreteService.checkout(['cart-order-1']));
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/checkout');
      expect(JSON.parse(init.body)).toEqual({ orders: ['cart-order-1'] });

      const results = await SuperFreteService.checkout(['cart-order-1']);
      expect(results).toEqual([
        {
          orderId: 'cart-order-1',
          trackingCode: 'SF123456789BR',
          trackingUrl: expect.stringContaining('SF123456789BR'),
          labelUrl: null,
          price: 19.9,
          raw: { id: 'cart-order-1', tracking: 'SF123456789BR', price: '19.90', status: 'posted' },
        },
      ]);
    });

    it.each([
      ['paid', 0],
      ['pending', 1],
      [undefined, 1],
    ])('logs a checkout that answers 200 with purchase status %s', async (status, warnings) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ purchase: { status, orders: [{ id: 'cart-order-1' }] } }),
      });
      await SuperFreteService.checkout(['cart-order-1']);
      expect(warn.mock.calls.filter((c) => c.join(' ').includes('cart-order-1'))).toHaveLength(warnings);
      warn.mockRestore();
    });

    it('throws ValidationError for an empty order id list, without calling fetch', async () => {
      await expect(SuperFreteService.checkout([])).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('printTag', () => {
    it('sends the order ids and maps the label URL', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ url: 'https://superfrete.com/label.pdf' }) });

      const [url, init] = await captureFetchCall(() => SuperFreteService.printTag(['cart-order-1']));
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/tag/print');
      expect(JSON.parse(init.body)).toEqual({ orders: ['cart-order-1'] });

      const result = await SuperFreteService.printTag(['cart-order-1']);
      expect(result.url).toBe('https://superfrete.com/label.pdf');
    });

    it('throws ValidationError for an empty order id list, without calling fetch', async () => {
      await expect(SuperFreteService.printTag([])).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('getOrderInfo', () => {
    it('fetches by id and maps the order status', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'cart-order-1', status: 'posted', tracking: 'SF123456789BR' }),
      });

      const [url] = await captureFetchCall(() => SuperFreteService.getOrderInfo('cart-order-1'));
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/order/info/cart-order-1');

      const result = await SuperFreteService.getOrderInfo('cart-order-1');
      expect(result).toEqual({
        id: 'cart-order-1',
        status: 'posted',
        trackingCode: 'SF123456789BR',
        raw: { id: 'cart-order-1', status: 'posted', tracking: 'SF123456789BR' },
      });
    });

    it('throws ValidationError for an empty id, without calling fetch', async () => {
      await expect(SuperFreteService.getOrderInfo('')).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('marks a 404 carrying SuperFrete\'s own "order not found" body as SUPERFRETE_NOT_FOUND, so a caller can tell an unknown id from an outage', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 404,
        text: async () => '{"errors":{"orders.0":["Pedido não encontrado."]},"message":"Ocorreu um ou mais erros."}',
      });
      await expect(SuperFreteService.getOrderInfo('sf-nope')).rejects.toMatchObject({ code: 'SUPERFRETE_NOT_FOUND' });

      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
      await expect(SuperFreteService.getOrderInfo('sf-1')).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    });

    // Recorded from the sandbox (manual-fulfilment real-app QA, 2026-10-19): an unknown id —
    // e.g. the panel's "SND-000006554" — is a 400, not a 404.
    it('marks the real "Pedido não encontrado." 400 as SUPERFRETE_NOT_FOUND', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"errors":{"orders.0":["Pedido não encontrado."]},"message":"Ocorreu um ou mais erros."}',
      });
      await expect(SuperFreteService.getOrderInfo('SND-000006554')).rejects.toMatchObject({ code: 'SUPERFRETE_NOT_FOUND' });
    });

    it.each([
      ['an HTML page from a proxy', '<html><body>404 Not Found</body></html>'],
      ['an empty body', ''],
      ['another JSON message', '{"message":"Rota não encontrada."}'],
      ['another error about orders', '{"errors":{"orders.0":["Pedido já pago."]}}'],
    ])('keeps a 404 with %s an EXTERNAL_SERVICE_ERROR: it must never release a label', async (_what, body) => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 404, text: async () => body });
      await expect(SuperFreteService.getOrderInfo('sf-1')).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    });

    it('recognizes the not-found message whatever its case or accents, at the top level too', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 404,
        text: async () => '{"message":"PEDIDO NAO ENCONTRADO"}',
      });
      await expect(SuperFreteService.getOrderInfo('sf-1')).rejects.toMatchObject({ code: 'SUPERFRETE_NOT_FOUND' });
    });

    it('recognizes the not-found message with an escaped accent too', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"errors":{"orders.0":["Pedido n\\u00e3o encontrado."]}}',
      });
      await expect(SuperFreteService.getOrderInfo('SND-000006554')).rejects.toMatchObject({ code: 'SUPERFRETE_NOT_FOUND' });
    });

    it('applies the not-found body rule to order lookups only', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"errors":{"orders.1":["Pedido não encontrado."]}}',
      });
      await expect(SuperFreteService.checkout(['sf-1', 'sf-2'])).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    });

    it('keeps any other 400 an EXTERNAL_SERVICE_ERROR', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"errors":{"token":["Token inválido."]},"message":"Ocorreu um ou mais erros."}',
      });
      await expect(SuperFreteService.getOrderInfo('sf-1')).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    });
  });

  describe('listOrders', () => {
    it('sends status/page as query params and maps each order', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ data: [{ id: 'cart-order-1', status: 'posted', tracking: null }] }),
      });

      const [url] = await captureFetchCall(() => SuperFreteService.listOrders({ status: 'posted', page: 2 }));
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/orders?status=posted&page=2');

      const results = await SuperFreteService.listOrders({ status: 'posted', page: 2 });
      expect(results).toEqual([{ id: 'cart-order-1', status: 'posted', trackingCode: null, raw: { id: 'cart-order-1', status: 'posted', tracking: null } }]);
    });
  });

  describe('cancelOrder', () => {
    it('sends the order id and description', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });

      const [url, init] = await captureFetchCall(() =>
        SuperFreteService.cancelOrder('cart-order-1', 'Cliente desistiu da compra.'),
      );
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/order/cancel');
      expect(JSON.parse(init.body)).toEqual({ order: { id: 'cart-order-1', description: 'Cliente desistiu da compra.' } });

      const result = await SuperFreteService.cancelOrder('cart-order-1', 'Cliente desistiu da compra.');
      expect(result.ok).toBe(true);
    });

    it('throws ValidationError for a blank description, without calling fetch', async () => {
      await expect(SuperFreteService.cancelOrder('cart-order-1', '')).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('getUser', () => {
    it('maps balance and shipments_available from the wallet endpoint', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ balance: '123.45', limits: { shipments_available: 4 } }),
      });

      const [url] = await captureFetchCall(() => SuperFreteService.getUser());
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/user');

      const result = await SuperFreteService.getUser();
      expect(result).toEqual({ balance: 123.45, limits: { shipmentsAvailable: 4 } });
    });
  });

  describe('registerWebhook', () => {
    it('sends the webhook app name, url and events (SuperFrete requires the name)', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });

      const [url, init] = await captureFetchCall(() =>
        SuperFreteService.registerWebhook('https://example.com/webhooks/superfrete', ['order.posted'], 'Loja (dev)'),
      );
      expect(url).toBe('https://sandbox.superfrete.com/api/v0/webhook');
      expect(JSON.parse(init.body)).toEqual({
        name: 'Loja (dev)',
        url: 'https://example.com/webhooks/superfrete',
        events: ['order.posted'],
      });

      const result = await SuperFreteService.registerWebhook('https://example.com/webhooks/superfrete', ['order.posted'], 'Loja (dev)');
      expect(result.ok).toBe(true);
    });

    it('throws ValidationError for a blank name, without calling fetch', async () => {
      await expect(SuperFreteService.registerWebhook('https://example.com/wh', ['order.posted'], ' ')).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('throws ValidationError for a non-https URL, without calling fetch', async () => {
      await expect(SuperFreteService.registerWebhook('http://example.com', ['order.posted'], 'Loja')).rejects.toThrow(ValidationError);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});

/** Runs `action`, returning the first `[url, init]` call recorded on the mocked `fetch`. */
async function captureFetchCall(action: () => Promise<unknown>): Promise<[string, { body: string; method: string; headers: Record<string, string> }]> {
  await action();
  return (global.fetch as jest.Mock).mock.calls[0] as [string, { body: string; method: string; headers: Record<string, string> }];
}

describe('SuperFreteService — response contract (environment-tiers D5)', () => {
  beforeEach(() => {
    process.env.SUPERFRETE_TOKEN = 'test-token';
    delete process.env.MOCK_SUPERFRETE;
    mockStoreConfig();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  function respondWith(body: unknown) {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => body });
  }

  const cartInput = {
    serviceId: 1,
    from: { name: 'Loja', postalCode: '01310100', address: 'Av. Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', stateAbbr: 'SP' },
    to: { name: 'Cliente', postalCode: '20040020', address: 'Rua B', number: '10', district: 'Centro', city: 'Rio de Janeiro', stateAbbr: 'RJ' },
    volumes: [{ heightCm: 10, widthCm: 20, lengthCm: 30, weightKg: 1 }],
    insuranceValue: 100,
    nonCommercial: false,
    tag: 'order-1',
  };

  it('an errored option without a price key is filtered, not a contract breach', async () => {
    respondWith([
      { id: 1, name: 'PAC', price: '10.00', company: { name: 'Correios' }, delivery_time: 5 },
      { id: 17, name: 'Mini Envios', error: 'Não atende este trecho' },
    ]);

    const options = await SuperFreteService.calculate({
      fromCep: '01310100', toCep: '20040020', serviceIds: [1, 17], package: VALID_PACKAGE,
    });

    expect(options.map((o) => o.serviceId)).toEqual([1]);
  });

  it('a quote option without an id fails loudly as ExternalServiceError', async () => {
    respondWith([{ name: 'PAC', price: '10.00' }]);
    await expect(
      SuperFreteService.calculate({ fromCep: '01310100', toCep: '20040020', serviceIds: [1], package: VALID_PACKAGE }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it.each([
    ['createCart', () => SuperFreteService.createCart(cartInput), { price: '10.00' }],
    ['checkout', () => SuperFreteService.checkout(['o-1']), { purchase: { orders: [{ tracking: 'X' }] } }],
    ['printTag', () => SuperFreteService.printTag(['o-1']), { link: 'https://x' }],
    ['getOrderInfo', () => SuperFreteService.getOrderInfo('o-1'), { id: 'o-1' }],
    ['listOrders', () => SuperFreteService.listOrders({}), { data: [{ status: 'posted' }] }],
    ['getUser', () => SuperFreteService.getUser(), { limits: { shipments_available: 1 } }],
  ] as const)('a malformed %s response fails loudly as ExternalServiceError', async (_name, call, body) => {
    respondWith(body);
    await expect(call()).rejects.toThrow(ExternalServiceError);
  });

  it('every mock path satisfies the contract (a drifted mock would throw)', async () => {
    process.env.MOCK_SUPERFRETE = '1';
    global.fetch = jest.fn();
    try {
      await expect(
        SuperFreteService.calculate({ fromCep: '01310100', toCep: '20040020', serviceIds: [1, 2], package: VALID_PACKAGE }),
      ).resolves.toHaveLength(2);
      const cart = await SuperFreteService.createCart(cartInput);
      await expect(SuperFreteService.checkout([cart.orderId])).resolves.toHaveLength(1);
      await expect(SuperFreteService.printTag([cart.orderId])).resolves.toMatchObject({ url: expect.any(String) });
      await expect(SuperFreteService.getOrderInfo(cart.orderId)).resolves.toMatchObject({ id: cart.orderId });
      await expect(SuperFreteService.listOrders({})).resolves.toEqual([]);
      await expect(SuperFreteService.cancelOrder(cart.orderId, 'Motivo de teste para cancelar.')).resolves.toMatchObject({ ok: true });
      await expect(SuperFreteService.getUser()).resolves.toMatchObject({ balance: 999.99 });
      await expect(SuperFreteService.registerWebhook('https://example.com/wh', ['order.posted'], 'Loja')).resolves.toMatchObject({ ok: true });
      expect(global.fetch).not.toHaveBeenCalled();
    } finally {
      delete process.env.MOCK_SUPERFRETE;
    }
  });
});

describe('SuperFreteService — host derived from the environment tier', () => {
  const originalAppEnv = process.env.APP_ENV;

  beforeEach(() => {
    process.env.SUPERFRETE_TOKEN = 'test-token';
    delete process.env.SUPERFRETE_API_BASE;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ balance: '1', limits: { shipments_available: 1 } }),
    });
    mockStoreConfig();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.APP_ENV = originalAppEnv;
    if (originalApiBase === undefined) delete process.env.SUPERFRETE_API_BASE;
    else process.env.SUPERFRETE_API_BASE = originalApiBase;
  });

  it.each(['dev', 'test', 'staging'])('targets the sandbox host with APP_ENV=%s', async (tier) => {
    process.env.APP_ENV = tier;
    const [url] = await captureFetchCall(() => SuperFreteService.getUser());
    expect(url).toBe('https://sandbox.superfrete.com/api/v0/user');
  });

  it('targets the production host only with APP_ENV=production', async () => {
    process.env.APP_ENV = 'production';
    const [url] = await captureFetchCall(() => SuperFreteService.getUser());
    expect(url).toBe('https://api.superfrete.com/api/v0/user');
  });

  it('honours SUPERFRETE_API_BASE outside production', async () => {
    process.env.APP_ENV = 'staging';
    process.env.SUPERFRETE_API_BASE = 'https://debug.example.com/api/v0';
    const [url] = await captureFetchCall(() => SuperFreteService.getUser());
    expect(url).toBe('https://debug.example.com/api/v0/user');
  });

  it('refuses an override pointing a sandbox tier at the paid host, before any request', async () => {
    process.env.APP_ENV = 'staging';
    process.env.SUPERFRETE_API_BASE = 'https://api.superfrete.com/api/v0';

    await expect(SuperFreteService.getUser()).rejects.toThrow(InfrastructureError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('ignores SUPERFRETE_API_BASE in production', async () => {
    process.env.APP_ENV = 'production';
    process.env.SUPERFRETE_API_BASE = 'https://sandbox.superfrete.com/api/v0';
    const [url] = await captureFetchCall(() => SuperFreteService.getUser());
    expect(url).toBe('https://api.superfrete.com/api/v0/user');
  });
});
