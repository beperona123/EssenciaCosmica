import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';
import type { StoreConfig } from '@/services/config/store-config.service';

const mockGetStoreConfig = jest.fn();
const mockAssertConfigured = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: () => mockGetStoreConfig(),
  assertConfigured: () => mockAssertConfigured(),
}));

const mockCalculate = jest.fn();
jest.mock('./superfrete.service', () => ({
  SuperFreteService: { calculate: (...args: unknown[]) => mockCalculate(...args) },
}));

const mockProductsAll = jest.fn();
const mockBoxesAll = jest.fn();
const mockOverridesAll = jest.fn();
const mockRuleFirst = jest.fn();
const mockShippingQuoteCreate = jest.fn();
const mockOrderWhere = jest.fn();
const mockShippingQuoteWhere = jest.fn();

jest.mock('@/prisma/db', () => ({
  db: {
    orm: {
      public: {
        Product: { where: jest.fn(() => ({ all: mockProductsAll })) },
        PackagingOption: { where: jest.fn(() => ({ all: mockBoxesAll })) },
        PackagingOptionProduct: { all: mockOverridesAll },
        ShippingRule: { where: jest.fn(() => ({ first: mockRuleFirst })) },
        ShippingQuote: { create: mockShippingQuoteCreate, where: mockShippingQuoteWhere },
        Order: { where: mockOrderWhere },
      },
    },
  },
}));

import { ShippingQuoteService, type QuoteForCartResult } from './shipping-quote.service';

const SMALL_PRODUCT = { id: 'p1', weightGrams: 200, heightMm: 30, widthMm: 40, lengthMm: 50 };
const BIG_BOX = {
  id: 'box1',
  innerHeightMm: 50,
  innerWidthMm: 200,
  innerLengthMm: 300,
  maxWeightGrams: 5000,
  emptyWeightGrams: 100,
};

function baseStoreConfig(overrides: Partial<StoreConfig> = {}): StoreConfig {
  return {
    id: 'store',
    singleton: true,
    cnpj: '11222333000181',
    razaoSocial: 'Essência Cósmica',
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
    defaultServiceIds: '1,2',
    insuranceDefaultEnabled: false,
    adminNotificationEmail: null,
    whatsappUrl: null,
    instagramUrl: null,
    tiktokUrl: null,
    contactEmail: null,
    packingFillFactor: '1.30',
    packingMaxBoxes: 3,
    walletLowBalanceThreshold: null,
    concurrentLabelCap: 5,
    isLaunched: false,
    launchedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetStoreConfig.mockResolvedValue(baseStoreConfig());
  mockAssertConfigured.mockResolvedValue(undefined);
  mockProductsAll.mockResolvedValue([SMALL_PRODUCT]);
  mockBoxesAll.mockResolvedValue([BIG_BOX]);
  mockOverridesAll.mockResolvedValue([]);
  mockRuleFirst.mockResolvedValue({ id: 'r1', state: 'SP', price: '25.00', isActive: true });
  mockShippingQuoteCreate.mockResolvedValue({ id: 'sq1' });
});

describe('ShippingQuoteService.quoteForCart', () => {
  it('packs a fitting cart and returns live options not marked estimated', async () => {
    mockCalculate.mockResolvedValue([
      { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.61, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6 },
    ]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(false);
    expect(result.options).toEqual([
      { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.61, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false },
    ]);
    expect(mockCalculate).toHaveBeenCalledTimes(1);
    const [call] = mockCalculate.mock.calls[0];
    expect(call.insuranceValue).toBe(150);
    expect(call.serviceIds).toEqual([1, 2]);
  });

  // fix-carrier-min-dimensions: the production box (inner 30 × 110 × 160 mm) holding one Desejo went to the
  // flat rule because the 24 × 16 × 4 cm minimum dropped it. Earlier tests only used a box far above the minimum.
  it('quotes the production box with one Desejo at the carrier, not the flat rule', async () => {
    mockProductsAll.mockResolvedValue([{ id: 'desejo', weightGrams: 65, heightMm: 15, widthMm: 15, lengthMm: 87 }]);
    mockBoxesAll.mockResolvedValue([
      { id: 'prod-box', innerHeightMm: 30, innerWidthMm: 110, innerLengthMm: 160, maxWeightGrams: 300, emptyWeightGrams: 80 },
    ]);
    mockCalculate.mockResolvedValue([
      { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 19.9, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6 },
    ]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'desejo', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(false);
    expect(mockCalculate).toHaveBeenCalledTimes(1);
    expect(mockCalculate.mock.calls[0][0].package).toEqual(
      expect.objectContaining({ lengthCm: 16, widthCm: 11, heightCm: 3 }),
    );
  });

  it('falls back to the flat rate when a line product has no dimensions, without calling the carrier', async () => {
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: null, heightMm: null, widthMm: null, lengthMm: null }]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(true);
    expect(mockCalculate).not.toHaveBeenCalled();
  });

  it('falls back with reason NO_FIT when nothing in the catalog fits', async () => {
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: 200, heightMm: 9999, widthMm: 40, lengthMm: 50 }]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(true);
    expect(result.reason).toBe('NO_FIT');
    expect(result.options[0]).toMatchObject({ serviceId: 0, name: 'Entrega padrão', price: 25, estimated: true });
    expect(mockCalculate).not.toHaveBeenCalled();
  });

  it('falls back with reason EXCEEDS_MAX_BOXES when the cart needs more boxes than allowed', async () => {
    mockGetStoreConfig.mockResolvedValue(baseStoreConfig({ packingMaxBoxes: 1 }));
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: 3000, heightMm: 30, widthMm: 40, lengthMm: 50 }]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 2 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(true);
    expect(result.reason).toBe('EXCEEDS_MAX_BOXES');
    expect(mockCalculate).not.toHaveBeenCalled();
  });

  it('falls back with reason CARRIER_ERROR when SuperFrete errors', async () => {
    mockCalculate.mockRejectedValue(new ExternalServiceError('Falha ao contatar a SuperFrete.'));

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.estimated).toBe(true);
    expect(result.reason).toBe('CARRIER_ERROR');
  });

  // Real-app QA 2026-10-19: the fallback swallowed the carrier error, so a masked-CEP
  // rejection hid for weeks behind "Entrega padrão". The reason must reach the server log.
  it('logs why the carrier call failed before falling back', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCalculate.mockRejectedValue(new ValidationError('CEP de destino inválido.'));

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.reason).toBe('CARRIER_ERROR');
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('CARRIER_ERROR'),
      expect.objectContaining({ message: 'CEP de destino inválido.' }),
    );
    errorSpy.mockRestore();
  });

  it('falls back with reason NO_RULE and price zero when the destination state has no active rule', async () => {
    mockRuleFirst.mockResolvedValue(null);
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: null, heightMm: null, widthMm: null, lengthMm: null }]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'AC',
      lines: [{ productId: 'p1', quantity: 1 }],
      declaredValue: 150,
    });

    expect(result.reason).toBe('NO_RULE');
    expect(result.options[0].price).toBe(0);
  });

  it('sums prices across packages and takes the max delivery time when the cart splits into multiple packages', async () => {
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: 3000, heightMm: 30, widthMm: 40, lengthMm: 50 }]);
    mockCalculate
      .mockResolvedValueOnce([{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 10, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6 }])
      .mockResolvedValueOnce([{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 15, deliveryDays: 7, deliveryRangeMin: 5, deliveryRangeMax: 9 }]);

    const result = await ShippingQuoteService.quoteForCart({
      toCep: '20040020',
      toState: 'RJ',
      lines: [{ productId: 'p1', quantity: 2 }],
      declaredValue: 150,
    });

    expect(mockCalculate).toHaveBeenCalledTimes(2);
    expect(result.estimated).toBe(false);
    expect(result.options).toEqual([
      { serviceId: 1, name: 'PAC', carrier: 'Correios', price: 25, deliveryDays: 7, deliveryRangeMin: 5, deliveryRangeMax: 9, estimated: false },
    ]);
  });
});

describe('ShippingQuoteService.lockForOrder', () => {
  it('inserts a ShippingQuote row with source SUPERFRETE_LIVE and isEstimated false for a live quote', async () => {
    const quote: QuoteForCartResult = {
      options: [{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.61, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false }],
      estimated: false,
      fromCep: '01310100',
      toCep: '20040020',
      insuranceValue: 150,
      packages: [{ packagingOptionId: 'box1', weightGrams: 300, heightMm: 50, widthMm: 200, lengthMm: 300, contents: [] }],
      rawResponseJson: null,
    };

    await ShippingQuoteService.lockForOrder('order-1', 1, quote);

    expect(mockShippingQuoteCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        source: 'SUPERFRETE_LIVE',
        isEstimated: false,
        serviceId: 1,
        price: '23.61',
        packageCount: 1,
      }),
    );
  });

  it('inserts a ShippingQuote row with source FLAT_RULE_FALLBACK and isEstimated true for a fallback quote', async () => {
    const quote: QuoteForCartResult = {
      options: [{ serviceId: 0, name: 'Entrega padrão', carrier: null, price: 25, deliveryDays: null, deliveryRangeMin: null, deliveryRangeMax: null, estimated: true }],
      estimated: true,
      reason: 'NO_FIT',
      fromCep: '01310100',
      toCep: '20040020',
      insuranceValue: 150,
      packages: [],
      rawResponseJson: null,
    };

    await ShippingQuoteService.lockForOrder('order-1', 0, quote);

    expect(mockShippingQuoteCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        source: 'FLAT_RULE_FALLBACK',
        isEstimated: true,
        serviceId: 0,
        packageCount: 0,
        packedWeightGrams: 0,
      }),
    );
  });

  it('throws ValidationError when the chosen serviceId is not among the quoted options', async () => {
    const quote: QuoteForCartResult = {
      options: [{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.61, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false }],
      estimated: false,
      fromCep: '01310100',
      toCep: '20040020',
      insuranceValue: 150,
      packages: [],
      rawResponseJson: null,
    };

    await expect(ShippingQuoteService.lockForOrder('order-1', 99, quote)).rejects.toThrow(ValidationError);
  });
});

describe('ShippingQuoteService.relock', () => {
  function orderChain(order: unknown) {
    const chain = {
      include: jest.fn(),
      first: jest.fn().mockResolvedValue(order),
      update: jest.fn().mockResolvedValue(order),
    };
    chain.include.mockReturnValue(chain);
    return chain;
  }

  const FRESH_QUOTE = {
    id: 'sq1',
    serviceId: 1,
    insuranceValue: '150.00',
    isEstimated: false,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  };
  const STALE_QUOTE = { ...FRESH_QUOTE, expiresAt: new Date(Date.now() - 60 * 1000) };
  const ADDRESS = { cep: '20040020', state: 'RJ' };
  const ORDER_ITEMS = [{ productId: 'p1', quantity: 1 }];

  it('does nothing when the locked quote is still fresh and not estimated', async () => {
    mockOrderWhere.mockReturnValue(orderChain({ id: 'order-1', shippingQuote: FRESH_QUOTE, shippingAddress: ADDRESS, orderItems: ORDER_ITEMS }));

    await ShippingQuoteService.relock('order-1');

    expect(mockCalculate).not.toHaveBeenCalled();
    expect(mockShippingQuoteWhere).not.toHaveBeenCalled();
  });

  it('re-quotes a stale locked quote and updates it plus the order when the fresh quote is now estimated', async () => {
    const chain = orderChain({ id: 'order-1', shippingQuote: STALE_QUOTE, shippingAddress: ADDRESS, orderItems: ORDER_ITEMS });
    mockOrderWhere.mockReturnValue(chain);
    const quoteChain = { update: jest.fn().mockResolvedValue({ id: 'sq1' }) };
    mockShippingQuoteWhere.mockReturnValue(quoteChain);
    mockProductsAll.mockResolvedValue([{ id: 'p1', weightGrams: null, heightMm: null, widthMm: null, lengthMm: null }]);

    await ShippingQuoteService.relock('order-1');

    expect(mockShippingQuoteWhere).toHaveBeenCalledWith({ id: 'sq1' });
    expect(quoteChain.update).toHaveBeenCalledWith(expect.objectContaining({ isEstimated: true }));
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ freightEstimated: true }));
  });

  it('re-quotes a stale locked quote and keeps freightEstimated false when a live quote is available', async () => {
    const chain = orderChain({ id: 'order-1', shippingQuote: STALE_QUOTE, shippingAddress: ADDRESS, orderItems: ORDER_ITEMS });
    mockOrderWhere.mockReturnValue(chain);
    const quoteChain = { update: jest.fn().mockResolvedValue({ id: 'sq1' }) };
    mockShippingQuoteWhere.mockReturnValue(quoteChain);
    mockCalculate.mockResolvedValue([{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 23.61, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6 }]);

    await ShippingQuoteService.relock('order-1');

    expect(quoteChain.update).toHaveBeenCalledWith(expect.objectContaining({ isEstimated: false, price: '23.61' }));
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ freightEstimated: false }));
  });

  it('does nothing when the order has no shipping quote yet', async () => {
    mockOrderWhere.mockReturnValue(orderChain({ id: 'order-1', shippingQuote: null, shippingAddress: ADDRESS, orderItems: ORDER_ITEMS }));

    await ShippingQuoteService.relock('order-1');

    expect(mockCalculate).not.toHaveBeenCalled();
    expect(mockShippingQuoteWhere).not.toHaveBeenCalled();
  });

  it('propagates when assertConfigured() fails, instead of silently locking an estimated quote', async () => {
    const chain = orderChain({ id: 'order-1', shippingQuote: STALE_QUOTE, shippingAddress: ADDRESS, orderItems: ORDER_ITEMS });
    mockOrderWhere.mockReturnValue(chain);
    mockAssertConfigured.mockRejectedValue(new InfrastructureError('Configuração da loja incompleta.'));

    await expect(ShippingQuoteService.relock('order-1')).rejects.toThrow(InfrastructureError);

    expect(mockCalculate).not.toHaveBeenCalled();
    expect(mockShippingQuoteWhere).not.toHaveBeenCalled();
  });
});
