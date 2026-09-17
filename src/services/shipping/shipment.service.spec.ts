import { ConflictError, NotFoundError } from '@/lib/errors';

/** A `.where(...)` result supporting `.include().first()/.all()` and `.update()`, keyed by nothing — one instance per fixture. */
function ormChain(result: unknown) {
  const chain: Record<string, jest.Mock> = {};
  chain.include = jest.fn().mockReturnValue(chain);
  chain.first = jest.fn().mockResolvedValue(result);
  chain.all = jest.fn().mockResolvedValue(Array.isArray(result) ? result : result ? [result] : []);
  chain.update = jest.fn().mockResolvedValue(result);
  return chain;
}

/** Routes `Model.where({id})` (or any single-key query) to a fixture keyed by that value, so multi-row scenarios don't depend on call order. */
function byKey(chains: Record<string, ReturnType<typeof ormChain>>, key: string) {
  return jest.fn().mockImplementation((query: Record<string, unknown>) => {
    const value = String(query[key]);
    const chain = chains[value];
    if (!chain) throw new Error(`no fixture registered for ${key}=${value}`);
    return chain;
  });
}

const mockDb = {
  orm: {
    public: {
      Shipment: { where: jest.fn(), create: jest.fn() },
      ShipmentPackage: { where: jest.fn(), create: jest.fn(), all: jest.fn() },
      Order: { where: jest.fn() },
      PackagingOption: { where: jest.fn() },
      PackagingOptionProduct: { all: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));

const mockGetStoreConfig = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: (...args: unknown[]) => mockGetStoreConfig(...args),
}));

const mockCreateCart = jest.fn();
const mockCheckout = jest.fn();
const mockPrintTag = jest.fn();
const mockCancelOrder = jest.fn();
const mockGetUser = jest.fn();
jest.mock('./superfrete.service', () => ({
  SuperFreteService: {
    createCart: (...args: unknown[]) => mockCreateCart(...args),
    checkout: (...args: unknown[]) => mockCheckout(...args),
    printTag: (...args: unknown[]) => mockPrintTag(...args),
    cancelOrder: (...args: unknown[]) => mockCancelOrder(...args),
    getUser: (...args: unknown[]) => mockGetUser(...args),
  },
}));

const mockRelock = jest.fn();
jest.mock('./shipping-quote.service', () => ({
  ShippingQuoteService: { relock: (...args: unknown[]) => mockRelock(...args) },
}));

const mockGetActiveDocument = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: { getActiveDocument: (...args: unknown[]) => mockGetActiveDocument(...args) },
}));

const mockRaise = jest.fn();
jest.mock('@/services/admin/admin-task.service', () => ({
  AdminTaskService: { raise: (...args: unknown[]) => mockRaise(...args) },
}));

import { ShipmentService } from './shipment.service';

function mockStoreConfig() {
  mockGetStoreConfig.mockResolvedValue({
    cnpj: '11222333000181',
    razaoSocial: 'Essência Cósmica LTDA',
    logradouro: 'Rua das Estrelas',
    numero: '10',
    complemento: null,
    bairro: 'Centro',
    municipio: 'São Paulo',
    uf: 'SP',
    superFreteFromCep: '01310100',
    superFretePlatformName: 'Essência Cósmica',
    superFreteContactEmail: 'contato@essenciacosmica.com',
    packingFillFactor: '1.30',
    packingMaxBoxes: 3,
  });
}

const PRODUCT_WITH_DIMS = { id: 'product-1', heightMm: 100, widthMm: 80, lengthMm: 60, weightGrams: 300 };

function orderItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    productId: 'product-1',
    quantity: 1,
    product: PRODUCT_WITH_DIMS,
    batch: { id: 'batch-1', status: 'ACTIVE' },
    ...overrides,
  };
}

function orderFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    orderItems: [orderItem()],
    shippingAddress: {
      recipientName: 'Cliente Teste',
      recipientCpf: '12345678901',
      recipientPhone: '11999999999',
      cep: '20040020',
      street: 'Av. Rio Branco',
      number: '100',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
      complement: null,
    },
    shippingQuote: {
      id: 'quote-1',
      serviceId: 1,
      price: '19.90',
      insuranceValue: '150.00',
      packedWeightGrams: 300,
      packedHeightMm: 100,
      packedWidthMm: 80,
      packedLengthMm: 60,
    },
    ...overrides,
  };
}

function shipmentFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'shipment-1',
    orderId: 'order-1',
    status: 'DRAFT',
    postedAt: null,
    toName: 'Cliente Teste',
    toCpf: '12345678901',
    toPhone: '11999999999',
    toCep: '20040020',
    toStreet: 'Av. Rio Branco',
    toNumber: '100',
    toDistrict: 'Centro',
    toCity: 'Rio de Janeiro',
    toState: 'RJ',
    toComplement: null,
    superfreteOrderId: null,
    packagingConfirmedAt: '2026-01-01T00:00:00.000Z',
    packagingConfirmedByUserId: 'admin-0',
    ...overrides,
  };
}

const PACKAGE_ROW = { id: 'pkg-1', heightMm: 100, widthMm: 80, lengthMm: 60, weightGrams: 300 };
const AUTHORIZED_FISCAL_DOCUMENT = { id: 'fiscal-1', status: 'AUTHORIZED', chave: '3'.repeat(44), numero: '123' };

describe('ShipmentService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStoreConfig();
    mockDb.orm.public.PackagingOption.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    mockDb.orm.public.PackagingOptionProduct.all.mockResolvedValue([]);
    mockDb.orm.public.ShipmentPackage.create.mockResolvedValue({ id: 'package-1' });
    mockDb.orm.public.ShipmentPackage.where.mockReturnValue({ all: jest.fn().mockResolvedValue([PACKAGE_ROW]) });
    mockRelock.mockResolvedValue(undefined);
    mockGetActiveDocument.mockResolvedValue(AUTHORIZED_FISCAL_DOCUMENT);
    mockGetUser.mockResolvedValue({ balance: 999, limits: { shipmentsAvailable: 5 } });
    mockRaise.mockImplementation(async (type: string) => ({ id: `task-${type}` }));
    mockCreateCart.mockResolvedValue({ orderId: 'sf-cart-1', price: 19.9, raw: {} });
    mockCheckout.mockResolvedValue([{ orderId: 'sf-cart-1', trackingCode: 'SF123', trackingUrl: 'https://t/SF123', labelUrl: null, price: 19.9 }]);
  });

  describe('createDraft', () => {
    it('is idempotent — a second call for an order that already has a shipment makes no change', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain(shipmentFixture()));

      const result = await ShipmentService.createDraft('order-1');

      expect(result.id).toBe('shipment-1');
      expect(mockDb.orm.public.Shipment.create).not.toHaveBeenCalled();
    });

    it('writes the shipment with a frozen address snapshot, the locked quote link, and its packages', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain(null));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.Shipment.create.mockResolvedValue(shipmentFixture());
      mockDb.orm.public.PackagingOption.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([
          // Correios-legal box dims (sorted desc: 30cm/20cm/10cm) that comfortably fit the 100x80x60mm/300g product.
          { id: 'box-1', innerHeightMm: 100, innerWidthMm: 200, innerLengthMm: 300, maxWeightGrams: 5000, emptyWeightGrams: 50 },
        ]),
      });

      const result = await ShipmentService.createDraft('order-1');

      expect(mockDb.orm.public.Shipment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'order-1',
          type: 'ORIGINAL',
          status: 'DRAFT',
          shippingQuoteId: 'quote-1',
          toName: 'Cliente Teste',
          toCep: '20040020',
        }),
      );
      expect(mockDb.orm.public.ShipmentPackage.create).toHaveBeenCalledTimes(1);
      expect(result.id).toBe('shipment-1');
      expect(mockRaise).not.toHaveBeenCalled();
    });

    it('falls back to one package from the quote dims and raises PACKING_NO_FIT when the solver cannot fit the items', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue(ormChain(null));
      mockDb.orm.public.Order.where.mockReturnValue(ormChain(orderFixture()));
      mockDb.orm.public.PackagingOption.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
      mockDb.orm.public.Shipment.create.mockResolvedValue(shipmentFixture());

      await ShipmentService.createDraft('order-1');

      expect(mockDb.orm.public.ShipmentPackage.create).toHaveBeenCalledWith(
        expect.objectContaining({ weightGrams: 300, heightMm: 100, widthMm: 80, lengthMm: 60, packagingOptionId: null }),
      );
      expect(mockRaise).toHaveBeenCalledWith('PACKING_NO_FIT', expect.objectContaining({ orderId: 'order-1' }));
    });
  });

  describe('dispatch', () => {
    it('happy path: buys a label and sets LABEL_PURCHASED with tracking', async () => {
      const shipmentChain = ormChain(shipmentFixture());
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockCreateCart).toHaveBeenCalledWith(
        expect.objectContaining({ serviceId: 1, tag: 'order-1', invoiceKey: AUTHORIZED_FISCAL_DOCUMENT.chave }),
      );
      expect(mockCheckout).toHaveBeenCalledWith(['sf-cart-1']);
      expect(shipmentChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'LABEL_PURCHASED', trackingCode: 'SF123', superfreteOrderId: 'sf-cart-1' }),
      );
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true, trackingCode: 'SF123' }]);
    });

    it('skips a shipment with a pre-sale item, raises PRE_SALE_ITEM_PENDING, and never calls SuperFrete for it — other shipments still process', async () => {
      const pendingOrder = orderFixture({ id: 'order-pending', orderItems: [orderItem({ batch: { id: 'batch-2', status: 'PRE_SALE' } })] });
      const readyOrder = orderFixture({ id: 'order-ready' });

      mockDb.orm.public.Shipment.where = byKey(
        {
          'shipment-pending': ormChain(shipmentFixture({ id: 'shipment-pending', orderId: 'order-pending' })),
          'shipment-ready': ormChain(shipmentFixture({ id: 'shipment-ready', orderId: 'order-ready' })),
        },
        'id',
      );
      mockDb.orm.public.Order.where = byKey({ 'order-pending': ormChain(pendingOrder), 'order-ready': ormChain(readyOrder) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-pending', 'shipment-ready'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('PRE_SALE_ITEM_PENDING', expect.objectContaining({ orderId: 'order-pending' }));
      expect(mockCreateCart).toHaveBeenCalledTimes(1);
      expect(results.find((r) => r.shipmentId === 'shipment-pending')).toEqual(
        expect.objectContaining({ ok: false, error: 'PRE_SALE_ITEM_PENDING' }),
      );
      expect(results.find((r) => r.shipmentId === 'shipment-ready')).toEqual(expect.objectContaining({ ok: true }));
    });

    it('skips on insufficient wallet balance and raises WALLET_LOW_BALANCE, still dispatching what fits', async () => {
      const cheapOrder = orderFixture({ id: 'order-cheap', shippingQuote: { ...orderFixture().shippingQuote, price: '10.00' } });
      const pricyOrder = orderFixture({ id: 'order-pricy', shippingQuote: { ...orderFixture().shippingQuote, price: '500.00' } });
      mockGetUser.mockResolvedValue({ balance: 50, limits: { shipmentsAvailable: 5 } });

      mockDb.orm.public.Shipment.where = byKey(
        {
          'shipment-pricy': ormChain(shipmentFixture({ id: 'shipment-pricy', orderId: 'order-pricy' })),
          'shipment-cheap': ormChain(shipmentFixture({ id: 'shipment-cheap', orderId: 'order-cheap' })),
        },
        'id',
      );
      mockDb.orm.public.Order.where = byKey({ 'order-pricy': ormChain(pricyOrder), 'order-cheap': ormChain(cheapOrder) }, 'id');

      // Order matters here: the pricier shipment must be evaluated first to exhaust the balance.
      const results = await ShipmentService.dispatch(['shipment-pricy', 'shipment-cheap'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('WALLET_LOW_BALANCE', expect.objectContaining({ orderId: 'order-pricy' }));
      expect(results.find((r) => r.shipmentId === 'shipment-pricy')).toEqual(expect.objectContaining({ ok: false, error: 'WALLET_LOW_BALANCE' }));
      expect(results.find((r) => r.shipmentId === 'shipment-cheap')).toEqual(expect.objectContaining({ ok: true }));
    });

    it('defers with LABEL_CAP_REACHED when shipments_available is zero', async () => {
      mockGetUser.mockResolvedValue({ balance: 999, limits: { shipmentsAvailable: 0 } });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('LABEL_CAP_REACHED', expect.objectContaining({ orderId: 'order-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'LABEL_CAP_REACHED' })]);
    });

    it('skips when the NF-e is not authorized and raises NFE_EMISSION_FAILED', async () => {
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZATION_ERROR', chave: null });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('NFE_EMISSION_FAILED', expect.objectContaining({ orderId: 'order-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'NFE_EMISSION_FAILED' })]);
    });

    it('is a no-op for a shipment already LABEL_PURCHASED — no second cart/checkout', async () => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status: 'LABEL_PURCHASED' })) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(mockCheckout).not.toHaveBeenCalled();
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true }]);
    });

    it('skips a shipment whose packaging is not confirmed, raises PACKAGING_NOT_CONFIRMED, and never calls SuperFrete', async () => {
      mockDb.orm.public.Shipment.where = byKey(
        { 'shipment-1': ormChain(shipmentFixture({ packagingConfirmedAt: null })) },
        'id',
      );
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('PACKAGING_NOT_CONFIRMED', expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(mockCheckout).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'PACKAGING_NOT_CONFIRMED' })]);
    });

    it('proceeds past the packaging check to buy the label when packagingConfirmedAt is set', async () => {
      mockDb.orm.public.Shipment.where = byKey(
        { 'shipment-1': ormChain(shipmentFixture({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' })) },
        'id',
      );
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).not.toHaveBeenCalledWith('PACKAGING_NOT_CONFIRMED', expect.anything());
      expect(mockCreateCart).toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: true })]);
    });
  });

  describe('printLabels', () => {
    it('prints a LABEL_PURCHASED shipment and moves it to PRINTED', async () => {
      const shipmentChain = ormChain(shipmentFixture({ status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-cart-1' }));
      shipmentChain.update.mockResolvedValue({ id: 'shipment-1', status: 'PRINTED', labelUrl: 'https://label.pdf' });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockPrintTag.mockResolvedValue({ url: 'https://label.pdf', raw: {} });

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(mockPrintTag).toHaveBeenCalledWith(['sf-cart-1']);
      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'PRINTED', labelUrl: 'https://label.pdf' }));
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true, labelUrl: 'https://label.pdf' }]);
    });
  });

  describe('cancelShipment', () => {
    it('cancels an unposted, LABEL_PURCHASED shipment', async () => {
      const shipmentChain = ormChain(shipmentFixture({ status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-cart-1', postedAt: null }));
      shipmentChain.update.mockResolvedValue({ id: 'shipment-1', status: 'CANCELLED' });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockCancelOrder.mockResolvedValue({ ok: true });

      const result = await ShipmentService.cancelShipment('shipment-1', 'Cliente desistiu.');

      expect(mockCancelOrder).toHaveBeenCalledWith('sf-cart-1', 'Cliente desistiu.');
      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'CANCELLED', cancelReason: 'Cliente desistiu.' }));
      expect(result.status).toBe('CANCELLED');
    });

    it('refuses to cancel a posted shipment', async () => {
      mockDb.orm.public.Shipment.where = byKey(
        { 'shipment-1': ormChain(shipmentFixture({ postedAt: new Date().toISOString() })) },
        'id',
      );

      await expect(ShipmentService.cancelShipment('shipment-1', 'Motivo qualquer.')).rejects.toThrow(ConflictError);
      expect(mockCancelOrder).not.toHaveBeenCalled();
    });

    it('throws NotFoundError for a missing shipment', async () => {
      mockDb.orm.public.Shipment.where = byKey({ missing: ormChain(null) }, 'id');
      await expect(ShipmentService.cancelShipment('missing', 'Motivo qualquer.')).rejects.toThrow(NotFoundError);
    });
  });
});
