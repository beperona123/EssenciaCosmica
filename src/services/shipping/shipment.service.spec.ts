import { ConflictError, ExternalServiceError, InfrastructureError, NotFoundError, ServiceUnavailableError, ValidationError } from '@/lib/errors';

/** A `.where(...)` result supporting `.include().first()/.all()` and `.update()`, keyed by nothing — one instance per fixture. */
function ormChain(result: unknown) {
  const chain: Record<string, jest.Mock> = {};
  chain.include = jest.fn().mockReturnValue(chain);
  chain.first = jest.fn().mockResolvedValue(result);
  chain.all = jest.fn().mockResolvedValue(Array.isArray(result) ? result : result ? [result] : []);
  chain.where = jest.fn(() => chain);
  chain.update = jest.fn().mockResolvedValue(result);
  chain.updateAll = jest.fn(async (updates: unknown) => {
    const row = await chain.update!(updates);
    return row ? [row] : [];
  });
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
      Shipment: { where: jest.fn(), create: jest.fn(), all: jest.fn() },
      ShipmentPackage: { where: jest.fn(), create: jest.fn(), all: jest.fn() },
      ShipmentEvent: { where: jest.fn(), create: jest.fn() },
      Order: { where: jest.fn() },
      AdminTask: { where: jest.fn() },
      PackagingOption: { where: jest.fn(), all: jest.fn(), create: jest.fn() },
      PackagingOptionProduct: { all: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));
// The ORM client is an ES module Jest cannot load; the mocked `where` chains never run the predicate.
jest.mock('@prisma/orm-postgres/orm-client', () => ({
  and: (...args: boolean[]) => args.every(Boolean),
  or: (...args: boolean[]) => args.some(Boolean),
}));

const mockGetStoreConfig = jest.fn();
const mockAssertConfigured = jest.fn();
jest.mock('@/services/config/store-config.service', () => ({
  get: (...args: unknown[]) => mockGetStoreConfig(...args),
  assertConfigured: (...args: unknown[]) => mockAssertConfigured(...args),
}));

const mockCreateCart = jest.fn();
const mockCheckout = jest.fn();
const mockPrintTag = jest.fn();
const mockCancelOrder = jest.fn();
const mockGetUser = jest.fn();
const mockGetOrderInfo = jest.fn();
jest.mock('./superfrete.service', () => ({
  SuperFreteService: {
    createCart: (...args: unknown[]) => mockCreateCart(...args),
    checkout: (...args: unknown[]) => mockCheckout(...args),
    printTag: (...args: unknown[]) => mockPrintTag(...args),
    cancelOrder: (...args: unknown[]) => mockCancelOrder(...args),
    getUser: (...args: unknown[]) => mockGetUser(...args),
    getOrderInfo: (...args: unknown[]) => mockGetOrderInfo(...args),
  },
}));

const mockCaptureException = jest.fn();
jest.mock('@sentry/nextjs', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  getClient: () => ({}),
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

const mockAdvanceOrderSystem = jest.fn();
const mockAdvanceStatus = jest.fn();
jest.mock('@/services/orders/order.service', () => ({
  OrderService: {
    advanceOrderSystem: (...args: unknown[]) => mockAdvanceOrderSystem(...args),
    advanceStatus: (...args: unknown[]) => mockAdvanceStatus(...args),
  },
}));

const mockSendShippedEmail = jest.fn();
const mockSendDeliveredEmail = jest.fn();
const mockSendAdminOrderShippedEmail = jest.fn();
const mockSendAdminOrderDeliveredEmail = jest.fn();
jest.mock('@/services/notifications/order-notification.service', () => ({
  sendShippedEmail: (...args: unknown[]) => mockSendShippedEmail(...args),
  sendDeliveredEmail: (...args: unknown[]) => mockSendDeliveredEmail(...args),
  sendAdminOrderShippedEmail: (...args: unknown[]) => mockSendAdminOrderShippedEmail(...args),
  sendAdminOrderDeliveredEmail: (...args: unknown[]) => mockSendAdminOrderDeliveredEmail(...args),
}));

const mockScheduleDevShipmentSimulation = jest.fn();
jest.mock('./devShipmentSimulator', () => ({
  scheduleDevShipmentSimulation: (...args: unknown[]) => mockScheduleDevShipmentSimulation(...args),
}));

import { ShipmentService, dispatchResultMessage, type DispatchResultCode } from './shipment.service';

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
    mockAssertConfigured.mockResolvedValue(undefined);
    mockDb.orm.public.PackagingOption.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    // A pre-existing (deactivated) row — keeps the packaging-catalog accessor's
    // whole-table emptiness check from seeding a placeholder mid-test; that
    // seed path has its own coverage in packaging-catalog.service.spec.ts.
    mockDb.orm.public.PackagingOption.all.mockResolvedValue([{ id: 'existing-inactive-box', isActive: false }]);
    mockDb.orm.public.PackagingOptionProduct.all.mockResolvedValue([]);
    mockDb.orm.public.ShipmentPackage.create.mockResolvedValue({ id: 'package-1' });
    mockDb.orm.public.ShipmentPackage.where.mockReturnValue({ all: jest.fn().mockResolvedValue([PACKAGE_ROW]) });
    mockRelock.mockResolvedValue(undefined);
    mockGetActiveDocument.mockResolvedValue(AUTHORIZED_FISCAL_DOCUMENT);
    mockGetUser.mockResolvedValue({ balance: 999, limits: { shipmentsAvailable: 5 } });
    mockRaise.mockImplementation(async (type: string) => ({ id: `task-${type}` }));
    mockCreateCart.mockResolvedValue({ orderId: 'sf-cart-1', price: 19.9, raw: {} });
    mockCheckout.mockResolvedValue([{ orderId: 'sf-cart-1', trackingCode: 'SF123', trackingUrl: 'https://t/SF123', labelUrl: null, price: 19.9 }]);
    mockAdvanceOrderSystem.mockResolvedValue({ order: {}, changed: false });
    mockSendShippedEmail.mockResolvedValue(undefined);
    mockSendDeliveredEmail.mockResolvedValue(undefined);
    mockSendAdminOrderShippedEmail.mockResolvedValue(undefined);
    mockSendAdminOrderDeliveredEmail.mockResolvedValue(undefined);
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
    it('fails closed on incomplete store configuration: every shipment gets STORE_CONFIG_INCOMPLETE, nothing is packed or purchased', async () => {
      mockAssertConfigured.mockRejectedValue(new InfrastructureError('Configuração da loja incompleta.'));

      const results = await ShipmentService.dispatch(['shipment-1', 'shipment-2'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('STORE_CONFIG_INCOMPLETE', expect.objectContaining({ shipmentId: 'shipment-1' }));
      expect(mockRaise).toHaveBeenCalledWith('STORE_CONFIG_INCOMPLETE', expect.objectContaining({ shipmentId: 'shipment-2' }));
      expect(results).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'STORE_CONFIG_INCOMPLETE', taskId: 'task-STORE_CONFIG_INCOMPLETE', message: expect.stringMatching(/\S+/) }),
        expect.objectContaining({ shipmentId: 'shipment-2', ok: false, error: 'STORE_CONFIG_INCOMPLETE', taskId: 'task-STORE_CONFIG_INCOMPLETE', message: expect.stringMatching(/\S+/) }),
      ]);
      expect(mockDb.orm.public.Shipment.where).not.toHaveBeenCalled();
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(mockCheckout).not.toHaveBeenCalled();
    });

    // fix-carrier-min-dimensions: orders packed before the fix carry a 0 × 0 × 0 package (flat-rule quote).
    it('refuses a package with no dimensions before SuperFrete, telling the admin to choose the box', async () => {
      mockDb.orm.public.ShipmentPackage.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([{ ...PACKAGE_ROW, heightMm: 0, widthMm: 0, lengthMm: 0, weightGrams: 0 }]),
      });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(results[0]).toEqual(expect.objectContaining({ ok: false, message: expect.stringMatching(/caixa/i) }));
    });

    it('happy path: reserves the shipment, pays once and waits for confirmation, writing no status', async () => {
      const shipmentChain = ormChain(shipmentFixture());
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockCreateCart).toHaveBeenCalledWith(
        expect.objectContaining({ serviceId: 1, tag: 'order-1', invoiceKey: AUTHORIZED_FISCAL_DOCUMENT.chave }),
      );
      expect(mockCheckout).toHaveBeenCalledWith(['sf-cart-1']);
      expect(shipmentChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ superfreteOrderId: 'sf-cart-1' }),
      );
      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ trackingCode: 'SF123' }));
      expect(shipmentChain.update).not.toHaveBeenCalledWith(expect.objectContaining({ status: expect.anything() }));
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true, trackingCode: 'SF123', awaitingConfirmation: true }]);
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
        expect.objectContaining({ ok: false, error: 'PRE_SALE_ITEM_PENDING', message: expect.stringMatching(/\S+/) }),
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
      const pricyResult = results.find((r) => r.shipmentId === 'shipment-pricy');
      expect(pricyResult).toEqual(
        expect.objectContaining({
          ok: false,
          error: 'WALLET_LOW_BALANCE',
          actionUrl: 'https://sandbox.superfrete.com/#/account/credits',
        }),
      );
      expect(pricyResult?.message).toMatch(/50\.00|50,00/);
      expect(pricyResult?.message).toMatch(/500\.00|500,00/);
      expect(results.find((r) => r.shipmentId === 'shipment-cheap')).toEqual(expect.objectContaining({ ok: true }));
    });

    it('WALLET_LOW_BALANCE uses the production credits URL in the production tier', async () => {
      const prevEnv = process.env.APP_ENV;
      process.env.APP_ENV = 'production';
      try {
        const pricyOrder = orderFixture({ id: 'order-pricy', shippingQuote: { ...orderFixture().shippingQuote, price: '500.00' } });
        mockGetUser.mockResolvedValue({ balance: 50, limits: { shipmentsAvailable: 5 } });
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-pricy': ormChain(shipmentFixture({ id: 'shipment-pricy', orderId: 'order-pricy' })) }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-pricy': ormChain(pricyOrder) }, 'id');

        const [result] = await ShipmentService.dispatch(['shipment-pricy'], { actorUserId: 'admin-1' });
        expect(result).toEqual(
          expect.objectContaining({
            ok: false,
            error: 'WALLET_LOW_BALANCE',
            actionUrl: 'https://app.superfrete.com/#/account/credits',
          }),
        );
      } finally {
        process.env.APP_ENV = prevEnv;
      }
    });

    describe('the wallet balance and label slots a bulk dispatch counts as spent', () => {
      /** Two orders of R$ 10.00, a wallet for one and room for one label: what the first leaves unspent goes to the second. */
      function twoOrders(first: { first?: unknown[] } = {}) {
        mockGetUser.mockResolvedValue({ balance: 10, limits: { shipmentsAvailable: 1 } });
        const quote = { ...orderFixture().shippingQuote, price: '10.00' };
        const chainA = ormChain(shipmentFixture({ id: 'shipment-a', orderId: 'order-a' }));
        const chainB = ormChain(shipmentFixture({ id: 'shipment-b', orderId: 'order-b' }));
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-a': chainA, 'shipment-b': chainB }, 'id');
        mockDb.orm.public.Order.where = byKey({
          'order-a': ormChain(orderFixture({ id: 'order-a', shippingQuote: quote })),
          'order-b': ormChain(orderFixture({ id: 'order-b', shippingQuote: quote })),
        }, 'id');
        for (const row of first.first ?? []) chainA.first.mockResolvedValueOnce(row);
        return { chainA, chainB };
      }

      it('hands them back when the packaging changed during the dispatch (nothing was bought), so the next order can use them', async () => {
        const { chainA } = twoOrders({
          first: [shipmentFixture({ id: 'shipment-a', orderId: 'order-a' }), shipmentFixture({ id: 'shipment-a', orderId: 'order-a', packagingConfirmedAt: '2026-02-02T00:00:00.000Z' })],
        });
        chainA.update.mockResolvedValue(null); // the reservation matches nothing: the confirmation moved

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'PACKAGING_NOT_CONFIRMED' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: true }));
        expect(mockRaise).not.toHaveBeenCalledWith('WALLET_LOW_BALANCE', expect.anything());
        expect(mockRaise).not.toHaveBeenCalledWith('LABEL_CAP_REACHED', expect.anything());
        expect(mockCheckout).toHaveBeenCalledTimes(1);
      });

      it('hands them back when the cart could not be created (nothing was bought)', async () => {
        twoOrders();
        mockCreateCart.mockRejectedValueOnce(new ExternalServiceError('SuperFrete fora do ar'));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: true }));
        expect(mockRaise).not.toHaveBeenCalledWith('WALLET_LOW_BALANCE', expect.anything());
      });

      it('keeps them spent when the payment may have gone through (checkout failed with no verdict), so the next order is deferred', async () => {
        twoOrders();
        mockCheckout.mockRejectedValueOnce(new ExternalServiceError('timeout'));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'LABEL_CAP_REACHED' }));
        expect(mockCreateCart).toHaveBeenCalledTimes(1);
      });

      /** Room for both labels, a wallet for one: what the first order spent, or may have spent, decides the second. */
      function walletForOne() {
        const fixtures = twoOrders();
        mockGetUser.mockResolvedValue({ balance: 10, limits: { shipmentsAvailable: 5 } });
        return fixtures;
      }

      /** The wallet as SuperFrete reports it: first read before the batch, later reads after a refusal. */
      function walletReads(...reads: Array<{ balance: number; slots: number } | Error>) {
        mockGetUser.mockReset();
        for (const read of reads) {
          if (read instanceof Error) mockGetUser.mockRejectedValueOnce(read);
          else mockGetUser.mockResolvedValueOnce({ balance: read.balance, limits: { shipmentsAvailable: read.slots } });
        }
      }
      const refused = (status: number) => new ExternalServiceError('recusado', { provider: { provider: 'superfrete', operation: 'checkout', status } });

      it.each([402, 400, 422])('after a refusal with %s, reads the wallet again: when it reports the debit the next order is deferred, no cart for it', async (status) => {
        walletForOne();
        walletReads({ balance: 10, slots: 5 }, { balance: 0, slots: 4 });
        mockCheckout.mockRejectedValueOnce(refused(status));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'WALLET_LOW_BALANCE' }));
        expect(mockGetUser).toHaveBeenCalledTimes(2);
        expect(mockCreateCart).toHaveBeenCalledTimes(1);
      });

      it.each([402, 400, 422])('after a refusal with %s, buys the next order when the wallet is unchanged (the refusal debited nothing)', async (status) => {
        walletForOne();
        walletReads({ balance: 10, slots: 5 }, { balance: 10, slots: 5 });
        mockCheckout.mockRejectedValueOnce(refused(status));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: true }));
        expect(mockCreateCart).toHaveBeenCalledTimes(2);
      });

      it('after a 429 checkout, still treats it as a refusal: reads the wallet again', async () => {
        walletForOne();
        walletReads({ balance: 10, slots: 5 }, { balance: 10, slots: 5 });
        mockCheckout.mockRejectedValueOnce(refused(429));

        await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(mockGetUser).toHaveBeenCalledTimes(2);
      });

      it('after a refusal, defers the next order when the wallet cannot be read again (the share stays counted)', async () => {
        walletForOne();
        walletReads({ balance: 10, slots: 5 }, new Error('SuperFrete fora do ar'));
        mockCheckout.mockRejectedValueOnce(refused(402));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'WALLET_LOW_BALANCE' }));
        expect(mockCreateCart).toHaveBeenCalledTimes(1);
      });

      it.each([408, 409, 500, 503])('does not read the wallet again after a checkout that ended with %s (it may have debited): the next order is deferred', async (status) => {
        walletForOne();
        walletReads({ balance: 10, slots: 5 }, { balance: 10, slots: 5 });
        mockCheckout.mockRejectedValueOnce(new ExternalServiceError('sem veredito', { provider: { provider: 'superfrete', operation: 'checkout', status } }));

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'WALLET_LOW_BALANCE' }));
        expect(mockGetUser).toHaveBeenCalledTimes(1);
      });

      it('handles an id listed twice once: one result, one purchase', async () => {
        twoOrders();

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b', 'shipment-a'], { actorUserId: 'admin-1' });

        expect(results.map((r) => r.shipmentId)).toEqual(['shipment-a', 'shipment-b']);
        expect(results.filter((r) => r.shipmentId === 'shipment-a')).toHaveLength(1);
      });

      it('keeps the share counted when the reservation was lost to a change of the shipment (the cart exists, the payment was never sent but nothing proves the wallet is free)', async () => {
        const { chainA } = twoOrders({
          first: [shipmentFixture({ id: 'shipment-a', orderId: 'order-a' }), shipmentFixture({ id: 'shipment-a', orderId: 'order-a' })],
        });
        chainA.update.mockResolvedValue(null); // the reservation matches nothing, the shipment holds no label and the same packaging

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'LABEL_CAP_REACHED' }));
        expect(mockCheckout).not.toHaveBeenCalled();
        expect(mockCreateCart).toHaveBeenCalledTimes(1);
      });

      it('keeps the balance spent when a concurrent dispatch won the shipment (nothing was bought here, the winner spent the same wallet)', async () => {
        const { chainA } = twoOrders({
          first: [shipmentFixture({ id: 'shipment-a', orderId: 'order-a' }), shipmentFixture({ id: 'shipment-a', orderId: 'order-a', superfreteOrderId: 'sf-winner' })],
        });
        mockGetUser.mockResolvedValue({ balance: 10, limits: { shipmentsAvailable: 5 } });
        chainA.update.mockResolvedValue(null); // the reservation matches nothing: another dispatch linked its label

        const results = await ShipmentService.dispatch(['shipment-a', 'shipment-b'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-a')).toEqual(expect.objectContaining({ ok: true }));
        expect(results.find((r) => r.shipmentId === 'shipment-b')).toEqual(expect.objectContaining({ ok: false, error: 'WALLET_LOW_BALANCE' }));
        expect(mockCheckout).not.toHaveBeenCalled();
      });

      it('reports the original provider error when unlinking the refused label fails too', async () => {
        const { chainA } = walletForOne();
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        mockCheckout.mockRejectedValueOnce(new ExternalServiceError('Pagamento recusado pela SuperFrete', { provider: { provider: 'superfrete', operation: 'checkout', status: 402 } }));
        // The reservation matches, the unlink after the refusal fails.
        chainA.update.mockResolvedValueOnce({ id: 'shipment-a' }).mockRejectedValueOnce(new Error('db fora do ar'));

        const results = await ShipmentService.dispatch(['shipment-a'], { actorUserId: 'admin-1' });

        expect(results).toEqual([expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION', message: expect.stringMatching(/confira os dados do pedido e da nota fiscal/i) })]);
        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ detail: results[0]?.message }));
        expect(mockRaise.mock.calls.flat().map((c) => JSON.stringify(c)).join(' ')).not.toContain('Pagamento recusado pela SuperFrete');
        expect(errorSpy.mock.calls.flat().join(' ')).toContain('shipment-a');
        errorSpy.mockRestore();
      });
    });

    describe('failures after the payment may have been sent', () => {
      it('tells the admin to check the shipment when the update after the checkout fails', async () => {
        mockGetUser.mockResolvedValue({ balance: 99, limits: { shipmentsAvailable: 5 } });
        const chainA = ormChain(shipmentFixture());
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': chainA }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');
        mockCheckout.mockResolvedValueOnce([{ orderId: 'sf-cart-1', trackingCode: 'X', trackingUrl: null, labelUrl: null, price: 1 }]);
        chainA.update.mockResolvedValueOnce({ id: 'shipment-1' }).mockRejectedValueOnce(new InfrastructureError('db fora do ar'));

        const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

        expect(results[0]).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION', message: expect.stringMatching(/confira o envio antes de tentar de novo/i) }));
        expect(results[0]?.message).not.toMatch(/SuperFrete/);
      });

      it('keeps the generic sentence when the failure is before any label', async () => {
        mockGetUser.mockResolvedValue({ balance: 99, limits: { shipmentsAvailable: 5 } });
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');
        mockCreateCart.mockRejectedValueOnce(new InfrastructureError('db fora do ar'));

        const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

        expect(results[0]?.message).toMatch(/Tente de novo/);
      });
    });

    it('defers with LABEL_CAP_REACHED when shipments_available is zero', async () => {
      mockGetUser.mockResolvedValue({ balance: 999, limits: { shipmentsAvailable: 0 } });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('LABEL_CAP_REACHED', expect.objectContaining({ orderId: 'order-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'LABEL_CAP_REACHED', message: expect.stringMatching(/\S+/) })]);
    });

    it('skips when the NF-e is not authorized and raises NFE_EMISSION_FAILED', async () => {
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZATION_ERROR', chave: null });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('NFE_EMISSION_FAILED', expect.objectContaining({ orderId: 'order-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ ok: false, error: 'NFE_EMISSION_FAILED', message: expect.stringMatching(/\S+/) })]);
    });

    // fix-manual-nfe-chave-check-digit: the stored manual chave is checked again before any label is bought.
    describe('the manual NF-e chave preflight', () => {
      const INVALID_CHAVE_DETAIL =
        'A chave de acesso da NF-e não é válida (o dígito verificador não confere). Confira se o arquivo XML é o da nota certa.';
      const VALID_CHAVE = `${'3'.repeat(43)}6`;

      it.each([
        ['a wrong check digit', '3'.repeat(44)],
        ['fewer than 44 digits', '3'.repeat(43)],
      ])('refuses a stored MANUAL chave with %s: task detail is the fixed sentence, no cart, no wallet spent', async (_label, chave) => {
        mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED', source: 'MANUAL', chave, numero: '123' });
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

        const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ orderId: 'order-1', detail: INVALID_CHAVE_DETAIL }));
        expect(results).toEqual([expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION', message: INVALID_CHAVE_DETAIL })]);
        expect(INVALID_CHAVE_DETAIL).not.toMatch(/\d|SHIPMENT|CHAVE_/);
        expect(mockCreateCart).not.toHaveBeenCalled();
        expect(mockCheckout).not.toHaveBeenCalled();
      });

      it('does not count a refused shipment against the wallet or label slots of the next one', async () => {
        mockGetActiveDocument.mockImplementation(async (orderId: string) =>
          orderId === 'order-1'
            ? { id: 'fiscal-1', status: 'AUTHORIZED', source: 'MANUAL', chave: '3'.repeat(44), numero: '1' }
            : { id: 'fiscal-2', status: 'AUTHORIZED', source: 'MANUAL', chave: VALID_CHAVE, numero: '2' },
        );
        mockDb.orm.public.Shipment.where = byKey(
          { 'shipment-1': ormChain(shipmentFixture()), 'shipment-2': ormChain(shipmentFixture({ id: 'shipment-2', orderId: 'order-2' })) },
          'id',
        );
        mockDb.orm.public.Order.where = byKey(
          { 'order-1': ormChain(orderFixture()), 'order-2': ormChain(orderFixture({ id: 'order-2' })) },
          'id',
        );

        const results = await ShipmentService.dispatch(['shipment-1', 'shipment-2'], { actorUserId: 'admin-1' });

        expect(results.find((r) => r.shipmentId === 'shipment-1')).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
        expect(mockRaise).not.toHaveBeenCalledWith('WALLET_LOW_BALANCE', expect.anything());
        expect(mockRaise).not.toHaveBeenCalledWith('LABEL_CAP_REACHED', expect.anything());
      });

      it('lets a valid MANUAL chave and a non-manual mock chave through to the carrier', async () => {
        for (const doc of [
          { id: 'fiscal-1', status: 'AUTHORIZED', source: 'MANUAL', chave: VALID_CHAVE, numero: '123' },
          { id: 'fiscal-1', status: 'AUTHORIZED', source: 'PROVIDER', chave: 'mock-chave-order-1', numero: '123' },
        ]) {
          mockCreateCart.mockClear();
          mockGetActiveDocument.mockResolvedValue(doc);
          mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
          mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

          await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

          expect(mockRaise).not.toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ detail: INVALID_CHAVE_DETAIL }));
          expect(mockCreateCart).toHaveBeenCalled();
        }
      });
    });

    it('is a no-op for a shipment already LABEL_PURCHASED — no second cart/checkout', async () => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status: 'LABEL_PURCHASED' })) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(mockCheckout).not.toHaveBeenCalled();
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true }]);
    });

    it('skips a shipment whose packaging is not confirmed, raises PACKAGING_NOT_CONFIRMED, and says to confirm packaging', async () => {
      mockDb.orm.public.Shipment.where = byKey(
        { 'shipment-1': ormChain(shipmentFixture({ packagingConfirmedAt: null })) },
        'id',
      );
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      expect(mockRaise).toHaveBeenCalledWith('PACKAGING_NOT_CONFIRMED', expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(mockCheckout).not.toHaveBeenCalled();
      const result = results[0];
      expect(result).toEqual(expect.objectContaining({ ok: false, error: 'PACKAGING_NOT_CONFIRMED' }));
      expect(result.message).toMatch(/embalagem/i);
      expect(result.message).toMatch(/confirm/i);
    });

    it('returns a non-empty pt-BR message when shipment or order is not found or when SuperFrete raises exception', async () => {
      // NOT_FOUND
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-missing': ormChain(null) }, 'id');
      const notFoundResults = await ShipmentService.dispatch(['shipment-missing'], { actorUserId: 'admin-1' });
      expect(notFoundResults).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-missing', ok: false, error: 'NOT_FOUND', message: expect.stringMatching(/\S+/) }),
      ]);

      // ORDER_NOT_FOUND
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ orderId: 'order-missing' })) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-missing': ormChain(null) }, 'id');
      const orderNotFoundResults = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(orderNotFoundResults).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'ORDER_NOT_FOUND', message: expect.stringMatching(/\S+/) }),
      ]);

      // SHIPMENT_EXCEPTION (getUser throws)
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');
      mockGetUser.mockRejectedValueOnce(new Error('SuperFrete fora do ar'));
      const exceptionResults = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(exceptionResults).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'SHIPMENT_EXCEPTION', message: expect.stringMatching(/\S+/) }),
      ]);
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

    it('schedules simulated tracking webhook progression only in dev tier', async () => {
      const originalTier = process.env.APP_ENV;
      process.env.APP_ENV = 'dev';
      try {
        mockScheduleDevShipmentSimulation.mockClear();
        const shipmentChain = ormChain(shipmentFixture({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' }));
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

        await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

        expect(mockScheduleDevShipmentSimulation).toHaveBeenCalledWith(
          expect.objectContaining({
            shipmentId: 'shipment-1',
            superfreteOrderId: 'sf-cart-1',
            orderId: 'order-1',
            trackingCode: 'SF123',
          }),
        );
      } finally {
        process.env.APP_ENV = originalTier;
      }
    });

    it('does not schedule simulation in non-dev tiers (e.g. test or production)', async () => {
      const originalTier = process.env.APP_ENV;
      process.env.APP_ENV = 'test';
      try {
        mockScheduleDevShipmentSimulation.mockClear();
        const shipmentChain = ormChain(shipmentFixture({ packagingConfirmedAt: '2026-01-01T00:00:00.000Z' }));
        mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
        mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');

        await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

        expect(mockScheduleDevShipmentSimulation).not.toHaveBeenCalled();
      } finally {
        process.env.APP_ENV = originalTier;
      }
    });
  });


  describe('printLabels', () => {
    it('prints a LABEL_PURCHASED shipment and moves it to PRINTED', async () => {
      const shipmentChain = ormChain(shipmentFixture({ status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-cart-1' }));
      shipmentChain.updateAll.mockResolvedValue([{ id: 'shipment-1' }]);
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockPrintTag.mockResolvedValue({ url: 'https://label.pdf', raw: {} });

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(mockPrintTag).toHaveBeenCalledWith(['sf-cart-1']);
      expect(shipmentChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({ labelUrl: 'https://label.pdf' }));
      expect(shipmentChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({ status: 'PRINTED' }));
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true, labelUrl: 'https://label.pdf' }]);
    });

    it('prints a PRINTED shipment SuperFrete generated by itself: stores the label file, status stays PRINTED', async () => {
      const shipmentChain = ormChain(shipmentFixture({ status: 'PRINTED', superfreteOrderId: 'sf-cart-1', labelUrl: null }));
      shipmentChain.updateAll.mockResolvedValue([{ id: 'shipment-1' }]);
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockPrintTag.mockResolvedValue({ url: 'https://label.pdf', raw: {} });

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(mockPrintTag).toHaveBeenCalledWith(['sf-cart-1']);
      expect(shipmentChain.updateAll).toHaveBeenCalledTimes(1);
      expect(shipmentChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({ labelUrl: 'https://label.pdf' }));
      expect(shipmentChain.updateAll).not.toHaveBeenCalledWith(expect.objectContaining({ status: expect.anything() }));
      expect(results).toEqual([{ shipmentId: 'shipment-1', ok: true, labelUrl: 'https://label.pdf' }]);
    });

    it('a PRINTED shipment with no SuperFrete label is NOT_PRINTABLE', async () => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status: 'PRINTED', superfreteOrderId: null })) }, 'id');

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(mockPrintTag).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'NOT_PRINTABLE' })]);
    });

    it.each(['POSTED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'])('a %s shipment is NOT_PRINTABLE and SuperFrete is not called', async (status) => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status, superfreteOrderId: 'sf-cart-1' })) }, 'id');

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(mockPrintTag).not.toHaveBeenCalled();
      expect(results).toEqual([expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'NOT_PRINTABLE' })]);
    });

    it('returns NOT_PRINTABLE with a non-empty pt-BR message when shipment cannot be printed', async () => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status: 'DRAFT' })) }, 'id');

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(results).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'NOT_PRINTABLE', message: expect.stringMatching(/\S+/) }),
      ]);
    });

    it('returns PRINT_FAILED with a non-empty pt-BR message when SuperFrete print fails', async () => {
      const shipmentChain = ormChain(shipmentFixture({ status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-cart-1' }));
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockPrintTag.mockRejectedValueOnce(new Error('SuperFrete print failure'));

      const results = await ShipmentService.printLabels(['shipment-1']);

      expect(results).toEqual([
        expect.objectContaining({ shipmentId: 'shipment-1', ok: false, error: 'PRINT_FAILED', message: expect.stringMatching(/\S+/) }),
      ]);
    });
  });

  describe('a failed dispatch step is logged and explained in plain language (fix-dispatch-error-capture)', () => {
    const PII_BODY = '{"error":"Nota 99 invalida","cpf":"123.456.789-09","email":"maria@example.com","t":"eyJhbGciOi.eyJzdWIiOi.abcdef12345","h":"Bearer abc123def"}';
    const FORBIDDEN = /123\.456\.789-09|maria@example\.com|eyJhbGciOi|abc123def/;
    const UNREACHABLE = 'A SuperFrete não respondeu. Aguarde alguns minutos, atualize a página e confira o envio antes de tentar de novo.';
    let errorSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    function setupOne() {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture()) }, 'id');
      mockDb.orm.public.Order.where = byKey({ 'order-1': ormChain(orderFixture()) }, 'id');
    }
    const providerError = (status?: number, cause?: unknown) =>
      new ExternalServiceError('SuperFrete checkout failed', { provider: { provider: 'superfrete', operation: 'checkout', status, body: PII_BODY, cause } });
    const everythingWritten = (...extra: unknown[]) =>
      JSON.stringify([errorSpy.mock.calls, warnSpy.mock.calls, mockRaise.mock.calls, mockCaptureException.mock.calls.map((c) => c[1]), ...extra]);

    beforeEach(() => {
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      setupOne();
    });
    afterEach(() => {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('purchase 400 with PII: one redacted log with status, one report, the fixed sentence in task and result', async () => {
      mockCheckout.mockRejectedValueOnce(providerError(400, new Error('cpf 123.456.789-09 maria@example.com Bearer abc123def')));

      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });

      const sentence = results[0]?.message ?? '';
      expect(results[0]).toEqual(expect.objectContaining({ ok: false, error: 'SHIPMENT_EXCEPTION' }));
      expect(sentence).toMatch(/confira os dados do pedido e da nota fiscal/i);
      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ detail: sentence }));
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(errorSpy.mock.calls[0]);
      expect(logged).toContain('shipment-1');
      expect(logged).toContain('400');
      expect(logged).toContain('[REDACTED]');
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
      expect(everythingWritten(results)).not.toMatch(FORBIDDEN);
      expect(JSON.stringify([mockRaise.mock.calls, results])).not.toContain('Nota 99');
    });

    it('a 5xx or a status-less failure says the payment may be pending', async () => {
      mockCheckout.mockRejectedValueOnce(providerError(503));
      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(results[0]?.message).toBe(UNREACHABLE);
      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ detail: UNREACHABLE }));
    });

    it('a TypeError gets the generic sentence, with the cause only in the log and the tracker', async () => {
      mockCheckout.mockRejectedValueOnce(new TypeError('x.y is undefined'));
      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(results[0]?.message).toMatch(/confira o envio antes de tentar de novo/);
      expect(results[0]?.message).not.toMatch(/undefined|TypeError/);
      expect(JSON.stringify(mockRaise.mock.calls)).not.toMatch(/undefined|TypeError/);
      expect(JSON.stringify(errorSpy.mock.calls[0])).toContain('x.y is undefined');
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
    });

    it('a conflict from a concurrent dispatch keeps its own message, as a warning, unreported', async () => {
      mockCheckout.mockRejectedValueOnce(new ConflictError('O envio mudou durante o despacho. Recarregue a página.'));
      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(results[0]?.message).toBe('O envio mudou durante o despacho. Recarregue a página.');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    it('the wallet check failing for three shipments logs once, raises three fixed tasks and buys nothing', async () => {
      const ids = ['shipment-1', 'shipment-2', 'shipment-3'];
      mockDb.orm.public.Shipment.where = byKey(Object.fromEntries(ids.map((id) => [id, ormChain(shipmentFixture({ id }))])), 'id');
      mockGetUser.mockRejectedValueOnce(providerError(400));

      const results = await ShipmentService.dispatch(ids, { actorUserId: 'admin-1' });

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
      expect(mockRaise).toHaveBeenCalledTimes(3);
      for (const call of mockRaise.mock.calls) expect(call[1].detail).toMatch(/confira os dados do pedido e da nota fiscal/i);
      expect(results.map((r) => r.message)).toEqual(Array(3).fill(results[0]?.message));
      expect(mockCreateCart).not.toHaveBeenCalled();
      expect(everythingWritten(results)).not.toMatch(FORBIDDEN);
    });

    it('the config check failing keeps STORE_CONFIG_INCOMPLETE and records the cause once per batch', async () => {
      mockAssertConfigured.mockRejectedValue(new InfrastructureError('Configuração da loja incompleta.'));
      const results = await ShipmentService.dispatch(['shipment-1', 'shipment-2'], { actorUserId: 'admin-1' });
      expect(results.map((r) => r.error)).toEqual(['STORE_CONFIG_INCOMPLETE', 'STORE_CONFIG_INCOMPLETE']);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
    });

    it('a failing quote relock is recorded and the dispatch goes on', async () => {
      mockRelock.mockRejectedValueOnce(providerError(400));
      const results = await ShipmentService.dispatch(['shipment-1'], { actorUserId: 'admin-1' });
      expect(results[0]?.ok).toBe(true);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(errorSpy.mock.calls[0])).toContain('400');
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
      expect(everythingWritten(results)).not.toMatch(FORBIDDEN);
    });

    it('a failing label print records the cause and keeps the fixed PRINT_FAILED message', async () => {
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': ormChain(shipmentFixture({ status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-cart-1' })) }, 'id');
      mockPrintTag.mockRejectedValueOnce(providerError(400));
      const results = await ShipmentService.printLabels(['shipment-1']);
      expect(results[0]).toEqual(expect.objectContaining({ ok: false, error: 'PRINT_FAILED', message: dispatchResultMessage('PRINT_FAILED').message }));
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).toHaveBeenCalledTimes(1);
      expect(everythingWritten(results)).not.toMatch(FORBIDDEN);
    });

    it('dispatchResultMessage(SHIPMENT_EXCEPTION) never prefixes or appends error text', () => {
      expect(dispatchResultMessage('SHIPMENT_EXCEPTION').message).toBe('Falha ao processar envio com a SuperFrete.');
      expect(dispatchResultMessage('SHIPMENT_EXCEPTION', { detail: UNREACHABLE }).message).toBe(UNREACHABLE);
    });
  });

  describe('dispatchResultMessage', () => {
    const codes: DispatchResultCode[] = [
      'WALLET_LOW_BALANCE',
      'LABEL_CAP_REACHED',
      'NFE_EMISSION_FAILED',
      'PACKAGING_NOT_CONFIRMED',
      'PRE_SALE_ITEM_PENDING',
      'STORE_CONFIG_INCOMPLETE',
      'SHIPMENT_EXCEPTION',
      'NOT_FOUND',
      'ORDER_NOT_FOUND',
      'NOT_PRINTABLE',
      'PRINT_FAILED',
    ];

    it.each(codes)('returns a non-empty pt-BR message for %s', (code) => {
      const res = dispatchResultMessage(code, { balance: 10, cost: 20 });
      expect(typeof res.message).toBe('string');
      expect(res.message.trim().length).toBeGreaterThan(0);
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

  describe('appendEvent', () => {
    it('inserts a new event and returns duplicate: false', async () => {
      mockDb.orm.public.ShipmentEvent.where.mockReturnValue(ormChain(null));
      mockDb.orm.public.ShipmentEvent.create.mockResolvedValue({ id: 'event-1' });

      const result = await ShipmentService.appendEvent({
        shipmentId: 'shipment-1',
        source: 'WEBHOOK',
        superfreteEvent: 'order.posted',
        dedupeKey: 'key-1',
      });

      expect(result).toEqual({ id: 'event-1', duplicate: false, applied: false });
      expect(mockDb.orm.public.ShipmentEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({ shipmentId: 'shipment-1', source: 'WEBHOOK', dedupeKey: 'key-1' }),
      );
    });

    it('is a no-op — same dedupeKey already exists', async () => {
      mockDb.orm.public.ShipmentEvent.where.mockReturnValue(ormChain({ id: 'event-existing' }));

      const result = await ShipmentService.appendEvent({
        shipmentId: 'shipment-1',
        source: 'WEBHOOK',
        dedupeKey: 'key-1',
      });

      expect(result).toEqual({ id: 'event-existing', duplicate: true, applied: false });
      expect(mockDb.orm.public.ShipmentEvent.create).not.toHaveBeenCalled();
    });

    it('tells a duplicate that was applied (it carries its normalizedStatus) from one that crashed before', async () => {
      mockDb.orm.public.ShipmentEvent.where.mockReturnValue(ormChain({ id: 'event-done', normalizedStatus: 'POSTED' }));

      const result = await ShipmentService.appendEvent({ shipmentId: 'shipment-1', source: 'WEBHOOK', dedupeKey: 'key-1' });

      expect(result).toEqual({ id: 'event-done', duplicate: true, applied: true });
    });
  });

  describe('findForCarrierEvent', () => {
    /** First read (by the event's label) finds nothing; the second (by order) finds `byOrder`. */
    function mockLookups(byOrder: Record<string, unknown>) {
      mockDb.orm.public.Shipment.where = jest.fn((query: Record<string, unknown>) =>
        ormChain('superfreteOrderId' in query ? null : byOrder));
    }
    const event = { name: 'order.released', superfreteOrderId: 'sf-1', orderId: 'order-1' };

    it('returns the shipment a concurrent event linked to this same label between the two reads', async () => {
      const shipment = { id: 'shipment-1', orderId: 'order-1', status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-1' };
      mockLookups(shipment);

      await expect(ShipmentService.findForCarrierEvent(event)).resolves.toBe(shipment);
    });

    it('returns nothing for a shipment that holds a different label', async () => {
      mockLookups({ id: 'shipment-1', orderId: 'order-1', status: 'LABEL_PURCHASED', superfreteOrderId: 'sf-other' });

      await expect(ShipmentService.findForCarrierEvent(event)).resolves.toBeNull();
    });
  });

  describe('applyCarrierEvent', () => {
    /** The shipment is linked to label `sf-1`, the label every event below carries (`data.id`). */
    function mockShipmentAndEvent(shipment: Record<string, unknown>) {
      shipment = { superfreteOrderId: 'sf-1', ...shipment };
      const shipmentChain = ormChain(shipment);
      const eventChain = ormChain({ id: 'event-1' });
      mockDb.orm.public.Shipment.where = byKey({ [shipment.id as string]: shipmentChain }, 'id');
      mockDb.orm.public.ShipmentEvent.where = byKey({ 'event-1': eventChain }, 'id');
      mockDb.orm.public.Order.where.mockReturnValue(ormChain({ id: 'order-1' }));
      return { shipmentChain, eventChain };
    }

    it('maps order.released → LABEL_PURCHASED and records normalizedStatus on the event', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'DRAFT' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } });

      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'LABEL_PURCHASED' }));
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'LABEL_PURCHASED', orderStatusApplied: null });
      expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
    });

    it('never moves a shipment backwards — a late order.posted after delivered is a no-op', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'DELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.posted', data: { id: 'sf-1' } });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'POSTED', orderStatusApplied: null });
      expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
    });

    it('order.posted sets Shipment.postedAt, Order.postedAt, and advances the order to SHIPPED as system', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED' });
      mockAdvanceOrderSystem.mockResolvedValue({ order: { id: 'order-1', status: 'SHIPPED' }, changed: true });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', {
        name: 'order.posted',
        data: { id: 'sf-1', posted_at: '2026-09-17T12:00:00.000Z' },
      });

      expect(shipmentChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'POSTED', postedAt: new Date('2026-09-17T12:00:00.000Z') }),
      );
      expect(mockDb.orm.public.Order.where).toHaveBeenCalledWith({ id: 'order-1' });
      expect(mockAdvanceOrderSystem).toHaveBeenCalledWith('order-1', 'SHIPPED');
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'POSTED', orderStatusApplied: 'SHIPPED' });
      expect(mockSendShippedEmail).toHaveBeenCalledWith('order-1');
      expect(mockSendAdminOrderShippedEmail).toHaveBeenCalledWith('order-1');
    });

    it('order.delivered advances the order to DELIVERED as system', async () => {
      const { eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'POSTED' });
      mockAdvanceOrderSystem.mockResolvedValue({ order: { id: 'order-1', status: 'DELIVERED' }, changed: true });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.delivered', data: { id: 'sf-1' } });

      expect(mockAdvanceOrderSystem).toHaveBeenCalledWith('order-1', 'DELIVERED');
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'DELIVERED', orderStatusApplied: 'DELIVERED' });
      expect(mockSendDeliveredEmail).toHaveBeenCalledWith('order-1');
      expect(mockSendAdminOrderDeliveredEmail).toHaveBeenCalledWith('order-1');
    });

    describe("an event of a label the shipment does not hold", () => {
      let warn: jest.SpyInstance;
      beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
      afterEach(() => warn.mockRestore());

      it.each([
        ['another label', 'sf-other', { status: 'DRAFT' }],
        ['no label at all, and no longer open', 'sf-1', { status: 'LABEL_PURCHASED', superfreteOrderId: null }],
      ])('is ignored, logged and not recorded as applied (%s)', async (_label, eventLabel, shipment) => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', ...shipment });

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', {
          name: 'order.posted',
          data: { id: eventLabel, tracking: 'SF1BR', tracking_url: 'https://t.test/SF1BR' },
        });

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(shipmentChain.updateAll).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
        expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
        expect(mockRaise).not.toHaveBeenCalled();
        expect(warn.mock.calls.flat().join(' ')).toContain('shipment-1');
      });

      it('is ignored when the event carries no label', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'DRAFT' });
        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.posted', data: {} });
        expect(shipmentChain.updateAll).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
      });
    });

    describe('a shipment whose label was released between the lookup and the read', () => {
      let warn: jest.SpyInstance;
      let find: jest.SpyInstance;
      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        find = jest.spyOn(ShipmentService, 'findForCarrierEvent');
      });
      afterEach(() => { warn.mockRestore(); find.mockRestore(); });
      const released = { id: 'shipment-1', orderId: 'order-1', status: 'DRAFT', superfreteOrderId: null };

      it('adopts the label again and applies the event', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(released);
        find.mockResolvedValue({ ...released, superfreteOrderId: 'sf-1' });

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } });

        expect(find).toHaveBeenCalledWith({ name: 'order.released', superfreteOrderId: 'sf-1', orderId: 'order-1' });
        expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', superfreteOrderId: 'sf-1', status: 'DRAFT' });
        expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'LABEL_PURCHASED' }));
        expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'LABEL_PURCHASED', orderStatusApplied: null });
      });

      it('throws a retriable error, and records nothing, when it is still open with no label after the adoption failed', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(released);
        find.mockResolvedValue(null);

        await expect(
          ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } }),
        ).rejects.toBeInstanceOf(ServiceUnavailableError);

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
      });

      it('ignores the event with no error when the shipment took another label meanwhile', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(released);
        find.mockResolvedValue(null);
        shipmentChain.first
          .mockResolvedValueOnce(released)
          .mockResolvedValueOnce({ ...released, superfreteOrderId: 'sf-other' });

        await expect(
          ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } }),
        ).resolves.toBeUndefined();

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
      });

      it.each(['order.cancelled', 'order.created'])('ignores %s with no error and no adoption (it says nothing about a shipment without a label)', async (name) => {
        const { eventChain } = mockShipmentAndEvent(released);

        await expect(
          ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } }),
        ).resolves.toBeUndefined();

        expect(find).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
      });
    });

    describe('a shipment released from the event\'s label between the read and the claim', () => {
      let warn: jest.SpyInstance;
      let find: jest.SpyInstance;
      beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        find = jest.spyOn(ShipmentService, 'findForCarrierEvent');
      });
      afterEach(() => { warn.mockRestore(); find.mockRestore(); });
      const linked = { id: 'shipment-1', orderId: 'order-1', status: 'DRAFT', superfreteOrderId: 'sf-1' };
      const released = { ...linked, superfreteOrderId: null };

      it('adopts the paid label again and applies the event, instead of dropping it with a 200', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(linked);
        // The first claim matches nothing (a release unlinked the label); the second one, under the adopted label, does.
        shipmentChain.update.mockResolvedValueOnce(null);
        shipmentChain.first.mockResolvedValueOnce(linked).mockResolvedValue(released);
        find.mockResolvedValue(linked);

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } });

        expect(find).toHaveBeenCalledWith({ name: 'order.released', superfreteOrderId: 'sf-1', orderId: 'order-1' });
        expect(shipmentChain.update).toHaveBeenCalledTimes(2);
        expect(shipmentChain.update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'LABEL_PURCHASED', generatedAt: expect.any(Date) }));
        expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'LABEL_PURCHASED', orderStatusApplied: null });
      });

      it('throws the retriable error, and records nothing, when it is unlinked again and the shipment is still open and unlabelled', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(linked);
        shipmentChain.update.mockResolvedValue(null);
        shipmentChain.first.mockResolvedValueOnce(linked).mockResolvedValue(released);
        find.mockResolvedValue(linked);

        await expect(
          ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } }),
        ).rejects.toMatchObject({ code: 'SHIPMENT_LABEL_RELEASED' });

        expect(shipmentChain.update).toHaveBeenCalledTimes(2);
        expect(eventChain.update).not.toHaveBeenCalled();
      });

      it('ignores the event, and records nothing, when the shipment holds another label by then', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent(linked);
        shipmentChain.update.mockResolvedValue(null);
        shipmentChain.first.mockResolvedValueOnce(linked).mockResolvedValue({ ...linked, superfreteOrderId: 'sf-other' });

        await expect(
          ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } }),
        ).resolves.toBeUndefined();

        expect(shipmentChain.update).toHaveBeenCalledTimes(1);
        expect(find).not.toHaveBeenCalled();
        expect(eventChain.update).not.toHaveBeenCalled();
      });
    });

    it("writes the status only under the event's own label", async () => {
      mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'DRAFT' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.released', data: { id: 'sf-1' } });

      expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', superfreteOrderId: 'sf-1', status: 'DRAFT' });
    });

    it('order.cancelled sets the side status + exceptionFlaggedAt, raises SHIPMENT_EXCEPTION, and never touches the order', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'POSTED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.cancelled', data: { id: 'sf-1' } });

      expect(shipmentChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'CANCELLED', exceptionFlaggedAt: expect.any(Date) }),
      );
      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }));
      expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'CANCELLED', orderStatusApplied: null });
    });

    it('a poll-derived "returned" status raises SHIPMENT_RETURNED, not SHIPMENT_EXCEPTION', async () => {
      mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { data: { id: 'sf-1', status: 'returned' } });

      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_RETURNED', expect.objectContaining({ orderId: 'order-1' }));
    });

    it('a poll-derived "undelivered" status is a side state even though there is no rank for it', async () => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'POSTED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { data: { id: 'sf-1', status: 'undelivered' } });

      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'UNDELIVERED' }));
      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.anything());
    });

    it.each(['order.undelivered', 'order.expired'])('a new %s on an already undelivered shipment keeps the status but still flags the exception and raises the task', async (name) => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } }, { source: 'WEBHOOK' });

      expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', superfreteOrderId: 'sf-1', status: 'UNDELIVERED' });
      expect(shipmentChain.update).toHaveBeenCalledTimes(1);
      expect(shipmentChain.update).toHaveBeenCalledWith({ exceptionFlaggedAt: expect.any(Date), updatedAt: expect.any(Date) });
      expect(mockRaise).toHaveBeenCalledTimes(1);
      expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }));
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: name === 'order.expired' ? 'EXPIRED' : 'UNDELIVERED', orderStatusApplied: null });
    });

    it('raises no task for that repeated event when the shipment moved or was released meanwhile (the flag is guarded by label and status)', async () => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });
      shipmentChain.update.mockResolvedValue(null);

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.undelivered', data: { id: 'sf-1' } }, { source: 'WEBHOOK' });

      expect(mockRaise).not.toHaveBeenCalled();
    });

    it.each(['order.undelivered', 'order.expired'])('the retry of %s on an undelivered shipment writes nothing and raises the task its first attempt may have missed exactly once', async (name) => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } }, { retry: true });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockRaise).toHaveBeenCalledTimes(1);
    });

    it.each(['POLL', undefined] as const)('a repeated undelivered report from the source %s flags nothing and raises nothing: only a webhook is a new report', async (source) => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { data: { id: 'sf-1', status: 'undelivered' } }, { source });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockRaise).not.toHaveBeenCalled();
    });

    describe('a webhook "undelivered" on a shipment already cancelled or expired (review round 4, D19)', () => {
      it.each(['CANCELLED', 'EXPIRED'])('keeps %s, flags the exception under the label and status it was decided on, and raises the task', async (current) => {
        const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.undelivered', data: { id: 'sf-1' } }, { source: 'WEBHOOK' });

        expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', superfreteOrderId: 'sf-1', status: current });
        expect(shipmentChain.update).toHaveBeenCalledTimes(1);
        expect(shipmentChain.update).toHaveBeenCalledWith({ exceptionFlaggedAt: expect.any(Date), updatedAt: expect.any(Date) });
        expect(mockRaise).toHaveBeenCalledTimes(1);
        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }));
      });

      it.each(['CANCELLED', 'EXPIRED'])('raises nothing when the %s shipment moved or was released meanwhile (the flag is guarded)', async (current) => {
        const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });
        shipmentChain.update.mockResolvedValue(null);

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.undelivered', data: { id: 'sf-1' } }, { source: 'WEBHOOK' });

        expect(mockRaise).not.toHaveBeenCalled();
      });

      it.each(['CANCELLED', 'EXPIRED'])('the retry on a %s shipment writes nothing and raises the task its crashed first attempt may have missed', async (current) => {
        const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.undelivered', data: { id: 'sf-1' } }, { source: 'WEBHOOK', retry: true });

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(mockRaise).toHaveBeenCalledTimes(1);
      });

      it.each(['CANCELLED', 'EXPIRED'])('says nothing for the same event from the poll on a %s shipment', async (current) => {
        const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });

        await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { data: { id: 'sf-1', status: 'undelivered' } }, { source: 'POLL' });

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(mockRaise).not.toHaveBeenCalled();
      });
    });

    it.each([
      ['DELIVERED', 'order.undelivered'], ['RETURNED', 'order.undelivered'],
      ['DELIVERED', 'order.expired'], ['RETURNED', 'order.expired'], ['CANCELLED', 'order.expired'], ['EXPIRED', 'order.expired'],
    ])('a webhook on a shipment already %s stays silent for %s: nothing flagged, no task', async (current, name) => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } }, { source: 'WEBHOOK' });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockRaise).not.toHaveBeenCalled();
    });

    it.each([
      ['DELIVERED', 'order.undelivered'], ['DELIVERED', 'order.expired'],
      ['RETURNED', 'order.undelivered'], ['RETURNED', 'order.expired'],
      ['CANCELLED', 'order.undelivered'], ['CANCELLED', 'order.expired'],
      ['EXPIRED', 'order.undelivered'], ['EXPIRED', 'order.expired'],
    ])('a shipment already %s is not moved by a late %s, and no task is raised', async (current, name) => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: current });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockRaise).not.toHaveBeenCalled();
    });

    it('an event whose label was released while it was being applied is not recorded as applied', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED' });
      // The claim finds nothing to update, and the shipment has since been released from this label and has
      // moved on to another one (a released DRAFT is covered by "released between the read and the claim").
      shipmentChain.update.mockResolvedValue(null);
      shipmentChain.first
        .mockResolvedValueOnce({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED', superfreteOrderId: 'sf-1' })
        .mockResolvedValue({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED', superfreteOrderId: 'sf-other' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.posted', data: { id: 'sf-1' } });

      expect(eventChain.update).not.toHaveBeenCalled();
      expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
    });

    it('an undelivered shipment is not final: order.delivered moves it to DELIVERED and the order with it', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });
      mockAdvanceOrderSystem.mockResolvedValue({ order: { id: 'order-1', status: 'DELIVERED' }, changed: true });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.delivered', data: { id: 'sf-1' } });

      expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', superfreteOrderId: 'sf-1', status: 'UNDELIVERED' });
      expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'DELIVERED' }));
      expect(mockAdvanceOrderSystem).toHaveBeenCalledWith('order-1', 'DELIVERED');
      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'DELIVERED', orderStatusApplied: 'DELIVERED' });
    });

    it.each(['order.posted', 'order.released'])('an undelivered shipment is not moved back to the happy path by %s', async (name) => {
      const { shipmentChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'UNDELIVERED' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } });

      expect(shipmentChain.update).not.toHaveBeenCalled();
    });

    it('an unmapped event (e.g. order.created) is a no-op', async () => {
      const { shipmentChain, eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'DRAFT' });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.created', data: { id: 'sf-1' } });

      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(eventChain.update).not.toHaveBeenCalled();
    });

    it('does not record orderStatusApplied when advanceOrderSystem is a no-op (concurrent guard) — and sends no shipped emails', async () => {
      const { eventChain } = mockShipmentAndEvent({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED' });
      mockAdvanceOrderSystem.mockResolvedValue({ order: { id: 'order-1' }, changed: false });

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.posted', data: { id: 'sf-1' } });

      expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'POSTED', orderStatusApplied: null });
      expect(mockSendShippedEmail).not.toHaveBeenCalled();
      expect(mockSendAdminOrderShippedEmail).not.toHaveBeenCalled();
    });
  });

  describe('applyCarrierEvent: the retry of an event whose first processing crashed', () => {
    function mockShipmentAndEvent(shipment: Record<string, unknown>) {
      shipment = { superfreteOrderId: 'sf-1', id: 'shipment-1', orderId: 'order-1', ...shipment };
      const shipmentChain = ormChain(shipment);
      const eventChain = ormChain({ id: 'event-1' });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': shipmentChain }, 'id');
      mockDb.orm.public.ShipmentEvent.where = byKey({ 'event-1': eventChain }, 'id');
      mockDb.orm.public.Order.where.mockReturnValue(ormChain({ id: 'order-1' }));
      return { shipmentChain, eventChain };
    }
    const retry = (name: string) => ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name, data: { id: 'sf-1' } }, { retry: true });

    describe('a side status', () => {
      it.each(['RETURNED', 'EXPIRED', 'DELIVERED'])(
        'neither moves a shipment already %s nor raises a task there',
        async (current) => {
          const { shipmentChain } = mockShipmentAndEvent({ status: current });

          await retry('order.cancelled');

          expect(shipmentChain.update).not.toHaveBeenCalled();
          expect(mockRaise).not.toHaveBeenCalled();
        },
      );

      it('an undelivered shipment is not final: the retry of a returned or cancelled event moves it and raises its task', async () => {
        const returned = mockShipmentAndEvent({ status: 'UNDELIVERED' });
        await retry('order.returned');
        expect(returned.shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'RETURNED' }));
        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_RETURNED', expect.objectContaining({ shipmentId: 'shipment-1' }));

        mockRaise.mockClear();
        const cancelled = mockShipmentAndEvent({ status: 'UNDELIVERED' });
        await retry('order.cancelled');
        expect(cancelled.shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'CANCELLED' }));
        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ shipmentId: 'shipment-1' }));
      });

      it.each(['order.expired', 'order.undelivered'])('an undelivered shipment is not moved by the retry of %s', async (name) => {
        const { shipmentChain } = mockShipmentAndEvent({ status: 'UNDELIVERED' });

        await retry(name);

        expect(shipmentChain.update).not.toHaveBeenCalled();
      });

      it('raises the task it missed, without writing the status again, when its own status is already stored', async () => {
        const { shipmentChain, eventChain } = mockShipmentAndEvent({ status: 'CANCELLED' });

        await retry('order.cancelled');

        expect(shipmentChain.update).not.toHaveBeenCalled();
        expect(mockRaise).toHaveBeenCalledTimes(1);
        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ shipmentId: 'shipment-1' }));
        expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'CANCELLED' });
      });

      it('still moves a shipment that is on the happy path, and raises the task', async () => {
        const { shipmentChain } = mockShipmentAndEvent({ status: 'POSTED' });

        await retry('order.cancelled');

        expect(shipmentChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'CANCELLED' }));
        expect(mockRaise).toHaveBeenCalledTimes(1);
      });
    });

    describe('a happy-path status', () => {
      it('runs the order steps when the shipment moved past it between the read and the write, and sends no "on its way" e-mail for a delivered one', async () => {
        const { shipmentChain } = mockShipmentAndEvent({ status: 'PRINTED' });
        // The claim finds nothing to update, and the shipment has been delivered in the meantime.
        shipmentChain.update.mockResolvedValue(null);
        shipmentChain.first
          .mockResolvedValueOnce({ id: 'shipment-1', orderId: 'order-1', status: 'PRINTED', superfreteOrderId: 'sf-1' })
          .mockResolvedValueOnce({ id: 'shipment-1', orderId: 'order-1', status: 'DELIVERED', superfreteOrderId: 'sf-1' });
        mockAdvanceOrderSystem.mockResolvedValue({ order: {}, changed: true });

        await retry('order.posted');

        expect(mockAdvanceOrderSystem).toHaveBeenCalledWith('order-1', 'SHIPPED');
        expect(mockAdvanceOrderSystem).toHaveBeenCalledWith('order-1', 'DELIVERED');
        expect(mockSendShippedEmail).not.toHaveBeenCalled();
        expect(mockSendAdminOrderShippedEmail).not.toHaveBeenCalled();
        expect(mockSendDeliveredEmail).toHaveBeenCalledTimes(1);
      });

      it('never overwrites the order step the first attempt stored with null', async () => {
        const { eventChain } = mockShipmentAndEvent({ status: 'POSTED' });
        // The first attempt already advanced the order and stored it: this pass changes nothing.
        mockAdvanceOrderSystem.mockResolvedValue({ order: {}, changed: false });

        await retry('order.posted');

        expect(eventChain.update).toHaveBeenCalledWith({ normalizedStatus: 'POSTED' });
        expect(mockSendShippedEmail).not.toHaveBeenCalled();
      });
    });
  });

  describe('reconcileOpenShipments', () => {
    beforeEach(() => {
      mockDb.orm.public.ShipmentEvent.where.mockReturnValue(ormChain(null));
      mockDb.orm.public.ShipmentEvent.create.mockResolvedValue({ id: 'event-poll-1' });
      mockDb.orm.public.Order.where.mockReturnValue(ormChain({ id: 'order-1' }));
    });

    it('is a no-op for an empty orderIds list', async () => {
      const result = await ShipmentService.reconcileOpenShipments([]);
      expect(result).toEqual({ checked: 0, changed: 0 });
      expect(mockGetOrderInfo).not.toHaveBeenCalled();
    });

    it('skips a terminal shipment and one with no superfreteOrderId', async () => {
      mockDb.orm.public.Shipment.where = byKey(
        {
          'order-terminal': ormChain([{ id: 's-terminal', orderId: 'order-terminal', status: 'DELIVERED', superfreteOrderId: 'sf-1' }]),
          'order-nolabel': ormChain([{ id: 's-nolabel', orderId: 'order-nolabel', status: 'DRAFT', superfreteOrderId: null }]),
        },
        'orderId',
      );

      const result = await ShipmentService.reconcileOpenShipments(['order-terminal', 'order-nolabel']);

      expect(result).toEqual({ checked: 0, changed: 0 });
      expect(mockGetOrderInfo).not.toHaveBeenCalled();
    });

    it('polls an open shipment, applies the mapped status, and reports it changed', async () => {
      const idChain = ormChain(null);
      idChain.first
        .mockResolvedValueOnce({ id: 's-open', orderId: 'order-open', status: 'PRINTED', superfreteOrderId: 'sf-open' })
        .mockResolvedValue({ id: 's-open', orderId: 'order-open', status: 'POSTED', superfreteOrderId: 'sf-open' });

      mockDb.orm.public.Shipment.where = jest.fn().mockImplementation((query: Record<string, unknown>) => {
        if ('orderId' in query) {
          return ormChain([{ id: 's-open', orderId: 'order-open', status: 'PRINTED', superfreteOrderId: 'sf-open' }]);
        }
        return idChain;
      });
      mockGetOrderInfo.mockResolvedValue({ id: 'sf-open', status: 'posted', trackingCode: null, raw: { updated_at: '2026-09-17T10:00:00.000Z' } });
      mockAdvanceOrderSystem.mockResolvedValue({ order: {}, changed: true });

      const result = await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(mockGetOrderInfo).toHaveBeenCalledWith('sf-open');
      expect(mockDb.orm.public.ShipmentEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({ shipmentId: 's-open', source: 'POLL' }),
      );
      expect(result).toEqual({ checked: 1, changed: 1 });
    });

    it('never throws when SuperFrete fails for one shipment — logs and skips it', async () => {
      mockDb.orm.public.Shipment.where = jest.fn().mockImplementation((query: Record<string, unknown>) => {
        if ('orderId' in query) return ormChain([{ id: 's-fail', orderId: 'order-fail', status: 'PRINTED', superfreteOrderId: 'sf-fail' }]);
        return ormChain({ id: 's-fail', orderId: 'order-fail', status: 'PRINTED', superfreteOrderId: 'sf-fail' });
      });
      mockGetOrderInfo.mockRejectedValue(new Error('SuperFrete indisponível'));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const result = await ShipmentService.reconcileOpenShipments(['order-fail']);

      expect(result).toEqual({ checked: 1, changed: 0 });
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });
  });

  describe('reconcileOpenShipments: a label the poll cannot make sense of', () => {
    const OLD = new Date(Date.now() - 60 * 60 * 1000);
    const open = (overrides: Record<string, unknown> = {}) => ({ id: 's-open', orderId: 'order-open', status: 'DRAFT', superfreteOrderId: 'sf-open', updatedAt: OLD, ...overrides });
    let errorSpy: jest.SpyInstance;
    beforeEach(() => {
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      mockDb.orm.public.ShipmentEvent.where.mockReturnValue(ormChain(null));
      mockDb.orm.public.ShipmentEvent.create.mockResolvedValue({ id: 'event-poll-1' });
      mockDb.orm.public.AdminTask.where.mockReturnValue(ormChain(null));
    });
    afterEach(() => errorSpy.mockRestore());

    function mockShipment(row: Record<string, unknown>, now: Record<string, unknown> = row) {
      const chain = ormChain(now);
      mockDb.orm.public.Shipment.where = jest.fn().mockImplementation((query: Record<string, unknown>) => ('orderId' in query ? ormChain([row]) : chain));
      return chain;
    }
    const http404 = () => new ExternalServiceError('Falha ao comunicar com a SuperFrete.', { provider: { provider: 'superfrete', operation: 'getOrderInfo', status: 404 } });

    it('an unrecognised HTTP 404 on an unpaid label past the window keeps the label and raises a plain pt-BR task naming the order, once the poll fails', async () => {
      const chain = mockShipment(open());
      mockGetOrderInfo.mockRejectedValue(http404());

      const result = await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(result).toEqual({ checked: 1, changed: 0 });
      expect(chain.updateAll).not.toHaveBeenCalled();
      expect(mockRaise).toHaveBeenCalledTimes(1);
      const [type, input] = mockRaise.mock.calls[0] as [string, { title: string; detail: string; orderId: string; shipmentId: string }];
      expect(type).toBe('SHIPMENT_EXCEPTION');
      expect(input).toMatchObject({ orderId: 'order-open', shipmentId: 's-open', title: 'A SuperFrete não reconheceu a etiqueta sf-open deste envio' });
      expect(input.detail).toContain('sf-open');
      expect(input.detail).toMatch(/painel da SuperFrete/);
      expect(`${input.title} ${input.detail}`).not.toMatch(/404|HTTP|SUPERFRETE_|EXTERNAL_|Falha ao comunicar/);
      expect(errorSpy).toHaveBeenCalled(); // still rethrown: the sweep logs it
    });

    it('does not raise it again when the admin already resolved or dismissed that task', async () => {
      mockShipment(open());
      mockGetOrderInfo.mockRejectedValue(http404());
      mockDb.orm.public.AdminTask.where.mockReturnValue(ormChain({ id: 'task-old', status: 'RESOLVED' }));

      await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(mockRaise).not.toHaveBeenCalled();
    });

    it('raises for a later, different unrecognised label of the same shipment although the admin settled the task of the first one', async () => {
      mockShipment(open({ superfreteOrderId: 'sf-b' }));
      mockGetOrderInfo.mockRejectedValue(http404());
      // Only the task of label A exists (resolved): a lookup by title that is not about label B finds it, and none is open.
      mockDb.orm.public.AdminTask.where.mockImplementation((query: Record<string, unknown>) =>
        ormChain(query.status === 'OPEN' || String(query.title).includes('sf-b') ? null : { id: 'task-a', status: 'RESOLVED' }));

      await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(mockRaise).toHaveBeenCalledTimes(1);
      expect((mockRaise.mock.calls[0] as [string, { title: string }])[1].title).toContain('sf-b');
    });

    it.each([
      ['inside the unpaid window', open({ updatedAt: new Date() })],
      ['on a label that is no longer open', open({ status: 'POSTED' })],
    ])('raises nothing for that 404 %s', async (_case, row) => {
      mockShipment(row);
      mockGetOrderInfo.mockRejectedValue(http404());

      await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(mockRaise).not.toHaveBeenCalled();
    });

    it('names the paid label in a task when the poll finds it released from the shipment, because later sweeps skip a shipment with no label', async () => {
      const find = jest.spyOn(ShipmentService, 'findForCarrierEvent').mockResolvedValue(null);
      mockShipment(open({ updatedAt: new Date() }), open({ superfreteOrderId: null, updatedAt: new Date() }));
      mockGetOrderInfo.mockResolvedValue({ id: 'sf-open', status: 'released', trackingCode: null, raw: { updated_at: '2026-09-17T10:00:00.000Z' } });

      const result = await ShipmentService.reconcileOpenShipments(['order-open']);

      expect(result).toEqual({ checked: 1, changed: 0 });
      expect(mockRaise).toHaveBeenCalledTimes(1);
      const [type, input] = mockRaise.mock.calls[0] as [string, { title: string; detail: string; shipmentId: string }];
      expect(type).toBe('SHIPMENT_EXCEPTION');
      expect(input.shipmentId).toBe('s-open');
      expect(input.title).toBe('A etiqueta sf-open foi paga na SuperFrete mas não ficou ligada ao envio');
      expect(input.detail).toMatch(/Não despache de novo/);
      expect(input.detail).toMatch(/painel da SuperFrete/);
      // Only the action the order page really offers: "Despachei por fora" with the SuperFrete id (no "ligue a etiqueta").
      expect(input.detail).toContain('Despachei por fora');
      expect(input.detail).toContain('Etiqueta da SuperFrete');
      expect(input.detail).not.toMatch(/ligue a etiqueta/);
      find.mockRestore();
    });

    describe('what the operator is already told (review round 4, C, D, E)', () => {
      const PAID_TITLE = 'A etiqueta sf-open foi paga na SuperFrete mas não ficou ligada ao envio';
      const pendingFor = () => mockGetOrderInfo.mockResolvedValue({ id: 'sf-open', status: 'pending', trackingCode: null, raw: { updated_at: '2026-09-17T10:00:00.000Z' } });
      const reconcileFailure = () => errorSpy.mock.calls.find((call) => String(call[0]).includes('reconcile failed'));

      it('C: does not tell the admin to dispatch again over an open "paid but not linked" task of that same label', async () => {
        mockShipment(open(), open({ superfreteOrderId: null }));
        pendingFor();
        mockDb.orm.public.AdminTask.where.mockImplementation((query: Record<string, unknown>) =>
          ormChain(query.status === 'OPEN' && query.title === PAID_TITLE && query.shipmentId === 's-open' ? { id: 'task-paid', status: 'OPEN' } : null));

        const result = await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(result).toEqual({ checked: 1, changed: 1 });
        expect(mockRaise).not.toHaveBeenCalled();
      });

      it('C: does not tell the admin to dispatch again when the shipment holds a label again by then', async () => {
        mockShipment(open(), open({ superfreteOrderId: 'sf-new' }));
        pendingFor();

        await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(mockRaise).not.toHaveBeenCalled();
      });

      it('C: still tells the admin to dispatch again when nothing else says otherwise', async () => {
        mockShipment(open(), open({ superfreteOrderId: null }));
        pendingFor();

        await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ title: 'Etiqueta não paga na SuperFrete: despache de novo', shipmentId: 's-open' }));
      });

      it('D: does not raise the "unrecognised label" task while another exception task of the shipment is open, so it cannot overwrite it', async () => {
        mockShipment(open());
        mockGetOrderInfo.mockRejectedValue(http404());
        mockDb.orm.public.AdminTask.where.mockImplementation((query: Record<string, unknown>) =>
          ormChain(query.status === 'OPEN' && query.type === 'SHIPMENT_EXCEPTION' && query.shipmentId === 's-open' ? { id: 'task-other', status: 'OPEN', title: 'Exceção reportada pela transportadora no rastreio' } : null));

        await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(mockRaise).not.toHaveBeenCalled();
      });

      it('E: a failing task write on the 404 path is logged and the poll still fails with the original SuperFrete error', async () => {
        mockShipment(open());
        mockGetOrderInfo.mockRejectedValue(http404());
        mockRaise.mockRejectedValueOnce(new Error('tarefa fora do ar'));

        const result = await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(result).toEqual({ checked: 1, changed: 0 });
        expect(JSON.stringify(errorSpy.mock.calls)).toContain('tarefa fora do ar');
        const failure = JSON.stringify(reconcileFailure());
        expect(failure).toContain('Falha ao comunicar com a SuperFrete.');
        expect(failure).not.toContain('tarefa fora do ar');
      });

      it('E: a failing task write for a label paid but lost is logged and the poll still fails with the original release error', async () => {
        const find = jest.spyOn(ShipmentService, 'findForCarrierEvent').mockResolvedValue(null);
        mockShipment(open({ updatedAt: new Date() }), open({ superfreteOrderId: null, updatedAt: new Date() }));
        mockGetOrderInfo.mockResolvedValue({ id: 'sf-open', status: 'released', trackingCode: null, raw: { updated_at: '2026-09-17T10:00:00.000Z' } });
        mockRaise.mockRejectedValueOnce(new Error('tarefa fora do ar'));

        await ShipmentService.reconcileOpenShipments(['order-open']);

        expect(JSON.stringify(errorSpy.mock.calls)).toContain('tarefa fora do ar');
        const failure = JSON.stringify(reconcileFailure());
        expect(failure).toContain('SHIPMENT_LABEL_RELEASED');
        expect(failure).not.toContain('tarefa fora do ar');
        find.mockRestore();
      });
    });
  });

  /** manual-fulfilment D4: "Despachei por fora" — a dispatch done outside the system, recorded on the order. */
  describe('recordExternalDispatch', () => {
    let shipmentChain: ReturnType<typeof ormChain>;
    /** The status-guarded write that claims the shipment (`where({ id, status })`). */
    let claimChain: ReturnType<typeof ormChain>;
    let orderChain: ReturnType<typeof ormChain>;
    let linkedShipment: Record<string, unknown> | null;

    function given({
      orderStatus = 'PAYMENT_APPROVED',
      shipmentStatus = 'DRAFT',
      batch = { status: 'ACTIVE', launchDate: null } as Record<string, unknown>,
    }: { orderStatus?: string; shipmentStatus?: string; batch?: Record<string, unknown> } = {}) {
      const shipmentRow = { id: 'shipment-1', orderId: 'order-1', type: 'ORIGINAL', status: shipmentStatus };
      shipmentChain = ormChain(shipmentRow);
      claimChain = ormChain(shipmentRow);
      claimChain.updateAll = jest.fn().mockResolvedValue([shipmentRow]);
      orderChain = ormChain({ id: 'order-1', status: orderStatus, orderItems: [{ productId: 'product-1', batch }] });
      mockDb.orm.public.Shipment.where = jest.fn().mockImplementation((query: Record<string, unknown>) => {
        if ('superfreteOrderId' in query) return ormChain(linkedShipment);
        return 'status' in query ? claimChain : shipmentChain;
      });
      mockDb.orm.public.Order.where = jest.fn().mockReturnValue(orderChain);
    }

    beforeEach(() => {
      linkedShipment = null;
      mockAdvanceStatus.mockResolvedValue({ order: {}, changed: true });
      mockGetOrderInfo.mockResolvedValue({ id: 'sf-123', status: 'posted', trackingCode: 'SF999BR', raw: {} });
    });

    it('with a SuperFrete order id: links it, takes the tracking code SuperFrete reports, and moves the order to SHIPPED through SEPARATING', async () => {
      given();

      await ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' });

      expect(mockGetOrderInfo).toHaveBeenCalledWith('sf-123');
      expect(claimChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({
        superfreteOrderId: 'sf-123',
        trackingCode: 'SF999BR',
        status: 'POSTED',
        postedAt: expect.any(Date),
      }));
      expect(orderChain.update).toHaveBeenCalledWith(expect.objectContaining({ postedAt: expect.any(Date) }));
      expect(mockAdvanceStatus.mock.calls).toEqual([
        ['order-1', 'SEPARATING', { actorUserId: 'admin-1' }],
        ['order-1', 'SHIPPED', { actorUserId: 'admin-1' }],
      ]);
    });

    it.each([
      ['a PRE_SALE batch', { status: 'PRE_SALE', launchDate: '2999-01-01T00:00:00.000Z' }],
      ['a SOLD_OUT batch whose launchDate is still in the future', { status: 'SOLD_OUT', launchDate: '2999-01-01T00:00:00.000Z' }],
    ])('refuses with a conflict and changes nothing while an item is on %s', async (_label, batch) => {
      given({ batch });

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(/pré-venda/);

      expect(claimChain.updateAll).not.toHaveBeenCalled();
      expect(orderChain.update).not.toHaveBeenCalled();
      expect(mockAdvanceStatus).not.toHaveBeenCalled();
    });

    it('records the dispatch for a batch that sold out after launch (SOLD_OUT, date passed)', async () => {
      given({ batch: { status: 'SOLD_OUT', launchDate: '2020-01-01T00:00:00.000Z' } });

      await ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' });

      expect(mockAdvanceStatus).toHaveBeenCalledWith('order-1', 'SHIPPED', { actorUserId: 'admin-1' });
    });

    it('writes the shipment (tracking code) before moving the order to SHIPPED, whose shipped email reads it', async () => {
      given();

      await ShipmentService.recordExternalDispatch(
        'order-1',
        { carrier: 'Correios', trackingCode: 'AA123456789BR' },
        { actorUserId: 'admin-1' },
      );

      const shipmentWrite = claimChain.updateAll.mock.invocationCallOrder[0]!;
      const shippedAdvance = mockAdvanceStatus.mock.invocationCallOrder[mockAdvanceStatus.mock.calls.length - 1]!;
      expect(shipmentWrite).toBeLessThan(shippedAdvance);
    });

    it('puts the shipment back when the status change fails, so the admin can retry', async () => {
      given({ orderStatus: 'SEPARATING' });
      mockAdvanceStatus.mockRejectedValue(new ConflictError('Pedido modificado concorrentemente.'));

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ConflictError);

      expect(shipmentChain.update).toHaveBeenLastCalledWith(expect.objectContaining({
        status: 'DRAFT',
        postedAt: null,
        superfreteOrderId: null,
        trackingCode: null,
        carrier: null,
      }));
      expect(orderChain.update).not.toHaveBeenCalled();
    });

    it('claims the shipment with one guarded UPDATE: only while it still has the status read (updateAll keeps the filter in the UPDATE; update() re-targets by id)', async () => {
      given();

      await ShipmentService.recordExternalDispatch('order-1', { carrier: 'Correios', trackingCode: 'AA1' }, { actorUserId: 'admin-1' });

      expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ id: 'shipment-1', status: 'DRAFT' });
      expect(claimChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({ status: 'POSTED', trackingCode: 'AA1' }));
      expect(claimChain.update).not.toHaveBeenCalled();
    });

    it('when a concurrent dispatch claimed the shipment first: refuses with a conflict, and neither advances the order nor puts the shipment back', async () => {
      given({ orderStatus: 'SEPARATING' });
      claimChain.updateAll.mockResolvedValue([]);

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { carrier: 'Correios', trackingCode: 'AA1' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ConflictError);

      expect(mockAdvanceStatus).not.toHaveBeenCalled();
      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(orderChain.update).not.toHaveBeenCalled();
    });

    it('sends no email itself: advanceStatus(SHIPPED) already sends the shipped email (nfe-at-dispatch)', async () => {
      given();

      await ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' });

      expect(mockSendShippedEmail).not.toHaveBeenCalled();
      expect(mockSendAdminOrderShippedEmail).not.toHaveBeenCalled();
    });

    it('skips the SEPARATING step for an order already in separation', async () => {
      given({ orderStatus: 'SEPARATING' });

      await ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' });

      expect(mockAdvanceStatus.mock.calls).toEqual([['order-1', 'SHIPPED', { actorUserId: 'admin-1' }]]);
    });

    it('with a carrier and tracking code only: records them without calling SuperFrete', async () => {
      given();

      await ShipmentService.recordExternalDispatch(
        'order-1',
        { carrier: 'Correios', trackingCode: 'AA123456789BR' },
        { actorUserId: 'admin-1' },
      );

      expect(mockGetOrderInfo).not.toHaveBeenCalled();
      expect(claimChain.updateAll).toHaveBeenCalledWith(expect.objectContaining({
        carrier: 'Correios',
        trackingCode: 'AA123456789BR',
        status: 'POSTED',
      }));
      expect(mockAdvanceStatus).toHaveBeenLastCalledWith('order-1', 'SHIPPED', { actorUserId: 'admin-1' });
    });

    it('refuses without an authorized NF-e, and changes nothing', async () => {
      given();
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'ERROR', chave: null });

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ConflictError);
      expect(claimChain.updateAll).not.toHaveBeenCalled();
      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockAdvanceStatus).not.toHaveBeenCalled();
    });

    it('refuses a SuperFrete id the account does not know, with a validation error, and changes nothing', async () => {
      given();
      mockGetOrderInfo.mockRejectedValue(new ExternalServiceError('Falha ao comunicar com a SuperFrete.', { code: 'SUPERFRETE_NOT_FOUND' }));

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-nope' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ValidationError);
      expect(claimChain.updateAll).not.toHaveBeenCalled();
      expect(shipmentChain.update).not.toHaveBeenCalled();
      expect(mockAdvanceStatus).not.toHaveBeenCalled();
    });

    it('lets a SuperFrete outage surface as-is (not as "unknown id")', async () => {
      given();
      mockGetOrderInfo.mockRejectedValue(new ExternalServiceError('Falha ao contatar a SuperFrete.'));

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ExternalServiceError);
    });

    it.each(['canceled', 'pending'])('refuses a SuperFrete order whose status is %s (no paid label to track)', async (status) => {
      given();
      mockGetOrderInfo.mockResolvedValue({ id: 'sf-123', status, trackingCode: null, raw: {} });

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ValidationError);
      expect(mockAdvanceStatus).not.toHaveBeenCalled();
    });

    it('refuses a SuperFrete id already linked to another shipment', async () => {
      given();
      linkedShipment = { id: 'shipment-other', orderId: 'order-other' };

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { superfreteOrderId: 'sf-123' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ConflictError);
    });

    it.each([
      ['the shipment already has a label', { shipmentStatus: 'LABEL_PURCHASED' }],
      ['the order is already SHIPPED', { orderStatus: 'SHIPPED' }],
      ['the order is CANCELLED', { orderStatus: 'CANCELLED' }],
    ])('refuses when %s', async (_label, state) => {
      given(state);

      await expect(
        ShipmentService.recordExternalDispatch('order-1', { carrier: 'Correios', trackingCode: 'AA1' }, { actorUserId: 'admin-1' }),
      ).rejects.toThrow(ConflictError);
      expect(mockAdvanceStatus).not.toHaveBeenCalled();
    });

    it('a carrier order.posted arriving after the recorded dispatch is a no-op', async () => {
      const posted = ormChain({ id: 'shipment-1', orderId: 'order-1', status: 'POSTED', superfreteOrderId: null });
      const eventChain = ormChain({ id: 'event-1' });
      mockDb.orm.public.Shipment.where = byKey({ 'shipment-1': posted }, 'id');
      mockDb.orm.public.ShipmentEvent.where = byKey({ 'event-1': eventChain }, 'id');

      await ShipmentService.applyCarrierEvent('shipment-1', 'event-1', { name: 'order.posted', data: { id: 'sf-1' } });

      expect(posted.update).not.toHaveBeenCalled();
      expect(mockAdvanceOrderSystem).not.toHaveBeenCalled();
      expect(mockSendShippedEmail).not.toHaveBeenCalled();
    });
  });
});
