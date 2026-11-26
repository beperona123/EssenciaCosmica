import { ServiceUnavailableError, ValidationError } from '@/lib/errors';

const mockInvalidateCatalog = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

// This suite only exercises priceCart(), which never touches the DB — but
// order.service.ts imports the real (ESM-only) @/prisma/db for its other
// methods, which the CJS unit-test runner can't require(). Stub it out.
const mockDb = {
  transaction: jest.fn(),
  raw: { sql: jest.fn() },
  orm: {
    public: {
      User: { where: jest.fn() },
      Order: { where: jest.fn(), create: jest.fn() },
      OrderStatusHistory: { where: jest.fn(), create: jest.fn() },
      OrderItem: { where: jest.fn(), create: jest.fn() },
      OrderPromotion: { create: jest.fn() },
      PromotionRedemption: { where: jest.fn(), create: jest.fn() },
      OrderShippingAddress: { create: jest.fn() },
      ShippingQuote: { where: jest.fn(), create: jest.fn() },
      Batch: { where: jest.fn() },
      Shipment: { where: jest.fn() },
    }
  }
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));
const mockCancelShipment = jest.fn();
jest.mock('@/services/shipping/shipment.service', () => ({
  ShipmentService: {
    cancelShipment: (...args: unknown[]) => mockCancelShipment(...args),
    reconcileOpenShipments: jest.fn().mockResolvedValue(undefined),
  },
}));
const mockGetActiveDocument = jest.fn();
const mockCancelForOrder = jest.fn();
const mockEmitForOrder = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    getActiveDocument: (...args: unknown[]) => mockGetActiveDocument(...args),
    cancelForOrder: (...args: unknown[]) => mockCancelForOrder(...args),
    emitForOrder: (...args: unknown[]) => mockEmitForOrder(...args),
    authorizedDanfeUrl: jest.fn().mockResolvedValue(null),
  },
}));
const mockRaiseAdminTask = jest.fn();
jest.mock('@/services/admin/admin-task.service', () => ({
  AdminTaskService: { raise: (...args: unknown[]) => mockRaiseAdminTask(...args) },
}));
jest.mock('./resolveBatch', () => ({
  resolveSellableBatch: jest.fn(),
  selectSellablePrice: (batch: { status: string; preSalePrice: number | null; regularPrice: number }) =>
    batch.status === 'PRE_SALE' ? batch.preSalePrice ?? batch.regularPrice : batch.regularPrice,
}));
jest.mock('@/services/promotions/promotion.service', () => ({
  PromotionService: { evaluate: jest.fn() },
}));
const mockQuoteForCart = jest.fn();
const mockLockForOrder = jest.fn();
jest.mock('@/services/shipping/shipping-quote.service', () => ({
  ShippingQuoteService: {
    quoteForCart: (...args: unknown[]) => mockQuoteForCart(...args),
    lockForOrder: (...args: unknown[]) => mockLockForOrder(...args),
  },
}));
// order.service.ts also imports ReservationService (for releaseCartHolds()),
// which imports the real @/lib/redis singleton — unmocked, that opens a real
// connection just from this spec importing order.service.ts, whether or not
// releaseCartHolds() is ever called. See
// openspec/specs/test-suite-integrity/spec.md.
jest.mock('@/services/cart/reservation.service', () => ({
  ReservationService: { releaseCartHolds: jest.fn() },
}));
// Same reason: order.service.ts → payment-expiry.service.ts → abacatepay.service.ts
// reaches MOCK_ABACATEPAY's Redis-backed memory of simulated payments.
jest.mock('@/services/payments/abacatepay.mock', () => ({
  isMockChargePaid: jest.fn(async () => false),
  markMockChargePaid: jest.fn(),
}));
const mockSendOrderConfirmedEmail = jest.fn();
const mockSendCancelledEmail = jest.fn();
const mockSendAdminOrderConfirmedEmail = jest.fn();
const mockSendShippedEmail = jest.fn();
jest.mock('@/services/notifications/order-notification.service', () => ({
  sendOrderConfirmedEmail: (...args: unknown[]) => mockSendOrderConfirmedEmail(...args),
  sendCancelledEmail: (...args: unknown[]) => mockSendCancelledEmail(...args),
  sendAdminOrderConfirmedEmail: (...args: unknown[]) => mockSendAdminOrderConfirmedEmail(...args),
  sendShippedEmail: (...args: unknown[]) => mockSendShippedEmail(...args),
}));

const mockCepLookup = jest.fn().mockResolvedValue({ ok: false, error: { kind: 'UNAVAILABLE' } });
jest.mock('@/services/address/cep.service', () => ({
  CepService: { lookup: (...args: unknown[]) => mockCepLookup(...args) },
}));

import { resolveSellableBatch } from './resolveBatch';
import { PromotionService } from '@/services/promotions/promotion.service';
import { FiscalService } from '@/services/fiscal/fiscal.service';
import { OrderService } from './order.service';

const mockResolve = resolveSellableBatch as jest.Mock;
const mockEvaluate = PromotionService.evaluate as jest.Mock;

/** A quote result offering one live option priced `price`. */
function fakeQuote(price: number) {
  return {
    options: [{ serviceId: 1, name: 'PAC', carrier: 'Correios', price, deliveryDays: 5, deliveryRangeMin: 4, deliveryRangeMax: 6, estimated: false }],
    estimated: false,
    fromCep: '01310100',
    toCep: '20040020',
    insuranceValue: 0,
    packages: [],
    rawResponseJson: null,
  };
}

describe('OrderService.priceCart', () => {
  beforeEach(() => {
    mockResolve.mockReset();
    mockEvaluate.mockReset();
    mockQuoteForCart.mockReset();
    mockEvaluate.mockResolvedValue({ applied: [], totalDiscount: 0 });
    mockQuoteForCart.mockResolvedValue(fakeQuote(0));
  });

  it('rejects an empty cart', async () => {
    await expect(
      OrderService.priceCart({ lines: [], couponCodes: [], userId: null, toCep: '20040020', toState: 'RJ' }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects a non-positive or fractional quantity', async () => {
    mockResolve.mockResolvedValue({ id: 'b1', status: 'ACTIVE', preSalePrice: null, regularPrice: 10, availableQuantity: 5 });
    await expect(
      OrderService.priceCart({
        lines: [{ productId: 'p1', quantity: 0 }],
        couponCodes: [],
        userId: null,
        toCep: '20040020',
        toState: 'RJ',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('resolves each line to a batch, prices a PRE_SALE batch at preSalePrice, and sums the subtotal', async () => {
    mockResolve.mockImplementation(async (productId: string) =>
      productId === 'p1'
        ? { id: 'batch-1', status: 'PRE_SALE', preSalePrice: 40, regularPrice: 50, availableQuantity: 10 }
        : { id: 'batch-2', status: 'ACTIVE', preSalePrice: null, regularPrice: 20, availableQuantity: 10 },
    );
    mockQuoteForCart.mockResolvedValue(fakeQuote(15));

    const result = await OrderService.priceCart({
      lines: [
        { productId: 'p1', quantity: 2 }, // 40 * 2 = 80
        { productId: 'p2', quantity: 3 }, // 20 * 3 = 60
      ],
      couponCodes: [],
      userId: 'user-1',
      toCep: '20040020',
      toState: 'RJ',
    });

    expect(result.lines).toEqual([
      { productId: 'p1', batchId: 'batch-1', quantity: 2, unitPrice: 40 },
      { productId: 'p2', batchId: 'batch-2', quantity: 3, unitPrice: 20 },
    ]);
    expect(result.subtotal).toBe(140);
    expect(result.shipping).toBe(15);
    expect(result.shippingServiceId).toBe(1);
    expect(result.shippingEstimated).toBe(false);
    expect(result.discount).toBe(0);
    expect(result.total).toBe(155);

    expect(mockEvaluate).toHaveBeenCalledWith({
      lines: [
        { productId: 'p1', unitPrice: 40, quantity: 2 },
        { productId: 'p2', unitPrice: 20, quantity: 3 },
      ],
      userId: 'user-1',
      enteredCodes: [],
    });
  });

  it('prices an ACTIVE batch at regularPrice even when a leftover preSalePrice is still set', async () => {
    mockResolve.mockResolvedValue({ id: 'batch-1', status: 'ACTIVE', preSalePrice: 40, regularPrice: 50, availableQuantity: 10 });
    mockQuoteForCart.mockResolvedValue(fakeQuote(0));

    const result = await OrderService.priceCart({
      lines: [{ productId: 'p1', quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '20040020',
      toState: 'RJ',
    });

    expect(result.lines).toEqual([
      { productId: 'p1', batchId: 'batch-1', quantity: 1, unitPrice: 50 },
    ]);
    expect(result.subtotal).toBe(50);
  });

  it('subtracts the promotion engine total from subtotal + shipping', async () => {
    mockResolve.mockResolvedValue({ id: 'batch-1', status: 'ACTIVE', preSalePrice: null, regularPrice: 100, availableQuantity: 10 });
    mockEvaluate.mockResolvedValue({
      applied: [{ promotionId: 'promo-1', code: null, name: 'Promo', discountType: 'PERCENTAGE', value: 10, targetType: 'CART_TOTAL', appliedAmount: 10 }],
      totalDiscount: 10,
    });
    mockQuoteForCart.mockResolvedValue(fakeQuote(20));

    const result = await OrderService.priceCart({
      lines: [{ productId: 'p1', quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '20040020',
      toState: 'RJ',
    });

    expect(result.subtotal).toBe(100);
    expect(result.discount).toBe(10);
    expect(result.total).toBe(110); // 100 + 20 - 10
    expect(result.applied).toHaveLength(1);
  });

  it('passes the items subtotal net of discount as the quote request declared value', async () => {
    mockResolve.mockResolvedValue({ id: 'batch-1', status: 'ACTIVE', preSalePrice: null, regularPrice: 100, availableQuantity: 10 });
    mockEvaluate.mockResolvedValue({
      applied: [{ promotionId: 'promo-1', code: null, name: 'Promo', discountType: 'PERCENTAGE', value: 10, targetType: 'CART_TOTAL', appliedAmount: 10 }],
      totalDiscount: 10,
    });

    await OrderService.priceCart({
      lines: [{ productId: 'p1', quantity: 1 }],
      couponCodes: [],
      userId: null,
      toCep: '20040020',
      toState: 'RJ',
    });

    expect(mockQuoteForCart).toHaveBeenCalledWith(
      expect.objectContaining({ toCep: '20040020', toState: 'RJ', declaredValue: 90 }),
    );
  });
});

import { db } from '@/prisma/db';
import { ConflictError } from '@/lib/errors';

describe('OrderService.advanceStatus', () => {
  const mockTx = {
    orm: {
      public: {
        Order: { where: jest.fn() },
        OrderStatusHistory: { create: jest.fn() },
      }
    },
    query: jest.fn(),
  };

  beforeEach(() => {
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockTx));
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'PAYMENT_APPROVED' })
    });
    mockTx.orm.public.OrderStatusHistory.create.mockResolvedValue({});
    (db.raw.sql as unknown as jest.Mock).mockReturnValue({
      returnsRow: () => ({ build: () => 'plan' })
    });
    mockTx.query.mockImplementation(async function* () { yield { id: 'order-1' }; });
    // Entering SEPARATING runs the post-commit NF-e step; see its own describe.
    itemsWithBatches('ACTIVE');
    mockEmitForOrder.mockReset().mockResolvedValue({ id: 'fiscal-1' });
    mockGetActiveDocument.mockReset().mockResolvedValue(null);
    mockRaiseAdminTask.mockReset().mockResolvedValue({ id: 'task-1' });
  });

  /** Post-commit read of the order (and its items/batches for legacy shape). */
  function itemsWithBatches(...statuses: string[]) {
    const orderPayload = {
      id: 'order-1',
      status: 'SEPARATING',
      orderItems: statuses.map((status, i) => ({ id: `item-${i}`, productId: `p${i}`, batch: { id: `b${i}`, status } })),
    };
    (db.orm.public.Order.where as jest.Mock).mockReturnValue({
      first: jest.fn().mockResolvedValue(orderPayload),
      include: () => ({
        first: jest.fn().mockResolvedValue(orderPayload),
      }),
    });
  }

  it('updates status and appends history row with actor: admin:<id>', async () => {
    const result = await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      orderId: 'order-1',
      status: 'SEPARATING',
      actor: 'admin:admin-1',
    }));
    expect(result.changed).toBe(true);
  });

  it('throws ConflictError on illegal edge', async () => {
    await expect(
      OrderService.advanceStatus('order-1', 'DELIVERED', { actorUserId: 'admin-1' })
    ).rejects.toThrow(ConflictError);
  });

  it('throws ConflictError on concurrent guard (no rows updated)', async () => {
    mockTx.query.mockImplementation(async function* () { /* yields nothing */ });
    await expect(
      OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' })
    ).rejects.toThrow(ConflictError);
  });

  describe('nothing leaves separation without an authorized NF-e (manual-fulfilment D5)', () => {
    beforeEach(() => {
      mockTx.query.mockClear();
      mockTx.orm.public.OrderStatusHistory.create.mockClear();
      mockSendShippedEmail.mockReset().mockResolvedValue(undefined);
    });

    function currentStatus(status: string) {
      mockTx.orm.public.Order.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'order-1', status }),
      });
    }

    it.each(['SHIPPED', 'DELIVERED'] as const)('refuses SEPARATING → %s without one, writing nothing', async (toStatus) => {
      currentStatus('SEPARATING');
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'ERROR' });

      await expect(OrderService.advanceStatus('order-1', toStatus, { actorUserId: 'admin-1' })).rejects.toThrow(ConflictError);
      expect(mockTx.query).not.toHaveBeenCalled();
      expect(mockTx.orm.public.OrderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('allows SEPARATING → SHIPPED with one', async () => {
      currentStatus('SEPARATING');
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });

      const result = await OrderService.advanceStatus('order-1', 'SHIPPED', { actorUserId: 'admin-1' });
      expect(result.changed).toBe(true);
    });

    it('still lets an already SHIPPED order be marked DELIVERED (orders shipped before this rule)', async () => {
      currentStatus('SHIPPED');
      mockGetActiveDocument.mockResolvedValue(null);

      const result = await OrderService.advanceStatus('order-1', 'DELIVERED', { actorUserId: 'admin-1' });
      expect(result.changed).toBe(true);
    });
  });

  describe('shipped email on an admin move to SHIPPED', () => {
    beforeEach(() => {
      mockSendShippedEmail.mockReset().mockResolvedValue(undefined);
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });
      mockTx.orm.public.Order.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SEPARATING' }),
      });
    });

    it('emails the buyer (with the nota fiscal) once the order is SHIPPED, like a carrier event does', async () => {
      await OrderService.advanceStatus('order-1', 'SHIPPED', { actorUserId: 'admin-1' });
      expect(mockSendShippedEmail).toHaveBeenCalledWith('order-1');
    });

    it('a failing send never undoes the transition', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      mockSendShippedEmail.mockRejectedValue(new Error('brevo down'));

      const result = await OrderService.advanceStatus('order-1', 'SHIPPED', { actorUserId: 'admin-1' });

      expect(result.changed).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      (console.error as jest.Mock).mockRestore();
    });

    it('sends nothing on other transitions (e.g. SEPARATING → DELIVERED)', async () => {
      await OrderService.advanceStatus('order-1', 'DELIVERED', { actorUserId: 'admin-1' });
      expect(mockSendShippedEmail).not.toHaveBeenCalled();
    });
  });

  describe('NF-e emission on entry to SEPARATING', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      (console.error as jest.Mock).mockRestore();
    });

    it('requests the NF-e once when every batch is ACTIVE', async () => {
      itemsWithBatches('ACTIVE', 'ACTIVE');

      await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });

      expect(mockEmitForOrder).toHaveBeenCalledTimes(1);
      expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
    });

    it('emits even when an item\'s batch is still PRE_SALE (no pre-sale deferral)', async () => {
      itemsWithBatches('ACTIVE', 'PRE_SALE');

      const result = await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });

      expect(mockEmitForOrder).toHaveBeenCalledTimes(1);
      expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
      expect(mockRaiseAdminTask).not.toHaveBeenCalled();
      expect(result.changed).toBe(true);
    });

    it('skips emission when the order already has an AUTHORIZED document', async () => {
      itemsWithBatches('ACTIVE');
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-0', status: 'AUTHORIZED' });

      await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });

      expect(mockEmitForOrder).not.toHaveBeenCalled();
      expect(mockRaiseAdminTask).not.toHaveBeenCalled();
    });

    it('a throw in emission raises NFE_EMISSION_FAILED and does not undo the transition', async () => {
      itemsWithBatches('ACTIVE');
      mockEmitForOrder.mockRejectedValue(new Error('produto sem classificação fiscal'));

      const result = await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });

      expect(result.changed).toBe(true);
      expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'SEPARATING' }));
      expect(mockRaiseAdminTask).toHaveBeenCalledWith('NFE_EMISSION_FAILED', expect.objectContaining({
        orderId: 'order-1',
        detail: 'produto sem classificação fiscal',
      }));
    });

    it.each(['PROCESSING', 'AUTHORIZED'])(
      'raises no task when the emission threw but the NF-e is %s afterwards (unknown outcome or found authorized)',
      async (status) => {
        itemsWithBatches('ACTIVE');
        mockGetActiveDocument.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'fiscal-1', status });
        mockEmitForOrder.mockRejectedValue(new Error('Falha ao contatar a Dados Jah.'));

        const result = await OrderService.advanceStatus('order-1', 'SEPARATING', { actorUserId: 'admin-1' });

        expect(result.changed).toBe(true);
        expect(mockRaiseAdminTask).not.toHaveBeenCalled();
      },
    );

    it('does not emit on other admin transitions (e.g. SEPARATING → DELIVERED)', async () => {
      itemsWithBatches('ACTIVE');
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });
      mockTx.orm.public.Order.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SEPARATING' }),
      });

      await OrderService.advanceStatus('order-1', 'DELIVERED', { actorUserId: 'admin-1' });

      expect(mockEmitForOrder).not.toHaveBeenCalled();
    });
  });
});

describe('OrderService.advanceOrderSystem', () => {
  const mockTx = {
    orm: {
      public: {
        Order: { where: jest.fn() },
        OrderStatusHistory: { create: jest.fn() },
      }
    },
    query: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockTx));
    mockTx.orm.public.OrderStatusHistory.create.mockResolvedValue({});
    (db.raw.sql as unknown as jest.Mock).mockReturnValue({
      returnsRow: () => ({ build: () => 'plan' })
    });
  });

  it('PAYMENT_APPROVED → SHIPPED writes two system history rows, through SEPARATING', async () => {
    const orderStates = ['PAYMENT_APPROVED', 'SEPARATING'];
    let stepIndex = 0;
    mockTx.orm.public.Order.where.mockImplementation(() => ({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: orderStates[stepIndex] }),
    }));
    mockTx.query.mockImplementation(async function* () {
      yield { id: 'order-1' };
      stepIndex++; // advance the fixture's status only after a step actually writes
    });

    const result = await OrderService.advanceOrderSystem('order-1', 'SHIPPED');

    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenNthCalledWith(1, expect.objectContaining({
      orderId: 'order-1', status: 'SEPARATING', actor: 'system',
    }));
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      orderId: 'order-1', status: 'SHIPPED', actor: 'system',
    }));
    expect(result.changed).toBe(true);
    // Goods already posted: the NF-e must already exist (emitted or uploaded).
    expect(mockEmitForOrder).not.toHaveBeenCalled();
  });

  it('SEPARATING → SHIPPED skips the SEPARATING step (order already past PAYMENT_APPROVED)', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SEPARATING' }),
    });
    mockTx.query.mockImplementation(async function* () { yield { id: 'order-1' }; });

    const result = await OrderService.advanceOrderSystem('order-1', 'SHIPPED');

    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      status: 'SHIPPED', actor: 'system',
    }));
    expect(result.changed).toBe(true);
  });

  it('is a no-op when a concurrent admin change already moved the order past the expected state', async () => {
    // Order reads back PAYMENT_APPROVED (stale from our point of view), but
    // the guarded UPDATE affects 0 rows because an admin already moved it —
    // the atomic guard, not a stale read, is what decides.
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SEPARATING' }),
    });
    mockTx.query.mockImplementation(async function* () { /* 0 rows affected */ });

    const result = await OrderService.advanceOrderSystem('order-1', 'SHIPPED');

    expect(mockTx.orm.public.OrderStatusHistory.create).not.toHaveBeenCalled();
    expect(result.changed).toBe(false);
  });

  it('is a no-op for a status advanceOrderSystem never touches (e.g. CANCELLED)', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'CANCELLED' }),
    });

    const result = await OrderService.advanceOrderSystem('order-1', 'SHIPPED');

    expect(mockTx.orm.public.OrderStatusHistory.create).not.toHaveBeenCalled();
    expect(mockTx.query).not.toHaveBeenCalled();
    expect(result.changed).toBe(false);
  });

  it('DELIVERED advances directly from SHIPPED (no SEPARATING pre-step)', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SHIPPED' }),
    });
    mockTx.query.mockImplementation(async function* () { yield { id: 'order-1' }; });

    const result = await OrderService.advanceOrderSystem('order-1', 'DELIVERED');

    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      status: 'DELIVERED', actor: 'system',
    }));
    expect(result.changed).toBe(true);
  });
});

describe('OrderService.cancelOrder', () => {
  const mockTx = {
    orm: {
      public: {
        Order: { where: jest.fn() },
        OrderStatusHistory: { create: jest.fn() },
        OrderItem: { where: jest.fn() },
        Batch: { where: jest.fn() },
      }
    },
    query: jest.fn(),
    execute: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockTx));
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'PAYMENT_APPROVED', postedAt: null })
    });
    mockTx.orm.public.OrderStatusHistory.create.mockResolvedValue({});
    mockTx.orm.public.OrderItem.where.mockReturnValue({
      all: jest.fn().mockResolvedValue([{ batchId: 'batch-1', productId: 'prod-1', quantity: 2 }])
    });
    mockTx.orm.public.Batch.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ availableQuantity: 10 }),
      update: jest.fn(),
    });
    (db.raw.sql as unknown as jest.Mock).mockReturnValue({
      returnsRow: () => ({ build: () => 'plan' }),
      affectedCount: () => ({ build: () => 'exec-plan' }),
    });
    mockTx.query.mockImplementation(async function* () { yield { id: 'order-1' }; });

    mockDb.orm.public.Shipment.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    mockGetActiveDocument.mockResolvedValue(null);
    mockCancelShipment.mockResolvedValue({});
    mockCancelForOrder.mockResolvedValue({});
    mockRaiseAdminTask.mockResolvedValue({});
    mockSendCancelledEmail.mockResolvedValue(undefined);
  });

  it('sets CANCELLED, appends history row, and returns stock from PAYMENT_APPROVED', async () => {
    const result = await OrderService.cancelOrder('order-1', 'Requested', { actor: 'admin', actorUserId: 'admin-1' });
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      orderId: 'order-1',
      status: 'CANCELLED',
      reason: 'Requested',
      actor: 'admin:admin-1',
    }));
    // fix-order-zero-stock-marks-sold-out D3: the return is one atomic UPDATE, not read-then-write.
    const sqlTexts = (db.raw.sql as unknown as jest.Mock).mock.calls.map((c) => (c[0] as readonly string[]).join('?'));
    expect(sqlTexts.some((t) => t.includes('"availableQuantity" = "availableQuantity" +'))).toBe(true);
    expect(mockTx.orm.public.Batch.where).not.toHaveBeenCalled();
    expect(result.returnedStock).toBe(true);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1']);
  });

  it('leaves batch quantities untouched when cancelled from SHIPPED', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SHIPPED', postedAt: null })
    });
    const result = await OrderService.cancelOrder('order-1', 'Lost', { actor: 'admin', actorUserId: 'admin-1' });
    expect(result.returnedStock).toBe(false);
    // Stock stays out, but the order leaves a paid status: the sales ranking changes
    // (catalog-availability-sales-order, "Sales changes refresh the listing order").
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1']);
  });

  it('throws ConflictError if cancelled from AWAITING_PAYMENT as admin', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'AWAITING_PAYMENT', postedAt: null })
    });
    await expect(
      OrderService.cancelOrder('order-1', 'Timeout', { actor: 'admin', actorUserId: 'admin-1' })
    ).rejects.toThrow(ConflictError);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('is a no-op if already CANCELLED', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'CANCELLED', postedAt: null })
    });
    const result = await OrderService.cancelOrder('order-1', 'Timeout', { actor: 'system' });
    expect(result.changed).toBe(false);
    expect(result.returnedStock).toBe(false);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('allows system cancellation from AWAITING_PAYMENT', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'AWAITING_PAYMENT', postedAt: null })
    });
    const result = await OrderService.cancelOrder('order-1', 'Timeout', { actor: 'system' });
    expect(result.changed).toBe(true);
    expect(result.returnedStock).toBe(true);
  });

  it('refuses to cancel if postedAt is set', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'SEPARATING', postedAt: '2023-10-01' })
    });
    await expect(
      OrderService.cancelOrder('order-1', 'Too late', { actor: 'admin', actorUserId: 'admin-1' })
    ).rejects.toThrow(ConflictError);
  });

  describe('post-commit cascade to shipment and NF-e', () => {
    it('cancels every non-posted shipment for the order', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([
          { id: 'shipment-1', postedAt: null, status: 'LABEL_PURCHASED' },
        ]),
      });

      await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(mockDb.orm.public.Shipment.where).toHaveBeenCalledWith({ orderId: 'order-1' });
      expect(mockCancelShipment).toHaveBeenCalledWith('shipment-1', 'Cliente desistiu da compra');
    });

    it('does not touch an already-posted or already-cancelled shipment', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([
          { id: 'shipment-posted', postedAt: '2023-10-01', status: 'POSTED' },
          { id: 'shipment-cancelled', postedAt: null, status: 'CANCELLED' },
        ]),
      });

      await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(mockCancelShipment).not.toHaveBeenCalled();
    });

    it('raises a SHIPMENT_EXCEPTION task, without failing the cancel, when the shipment cascade fails', async () => {
      mockDb.orm.public.Shipment.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([{ id: 'shipment-1', postedAt: null, status: 'LABEL_PURCHASED' }]),
      });
      mockCancelShipment.mockRejectedValue(new Error('SuperFrete indisponível'));

      const result = await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(result.changed).toBe(true);
      expect(mockRaiseAdminTask).toHaveBeenCalledWith(
        'SHIPMENT_EXCEPTION',
        expect.objectContaining({ orderId: 'order-1', shipmentId: 'shipment-1' }),
      );
    });

    it('cancels the NF-e when an AUTHORIZED document exists', async () => {
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });

      await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(mockCancelForOrder).toHaveBeenCalledWith('order-1', 'Cliente desistiu da compra');
    });

    it('does not attempt NF-e cancellation when there is no AUTHORIZED document', async () => {
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'PROCESSING' });

      await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(mockCancelForOrder).not.toHaveBeenCalled();
    });

    it('raises an NFE_EMISSION_FAILED task, without failing the cancel, when the NF-e cascade fails', async () => {
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });
      mockCancelForOrder.mockRejectedValue(new Error('Prazo para cancelamento da NF-e expirado.'));

      const result = await OrderService.cancelOrder('order-1', 'Cliente desistiu da compra', { actor: 'admin', actorUserId: 'admin-1' });

      expect(result.changed).toBe(true);
      expect(mockRaiseAdminTask).toHaveBeenCalledWith(
        'NFE_EMISSION_FAILED',
        expect.objectContaining({ orderId: 'order-1', fiscalDocumentId: 'fiscal-1' }),
      );
    });

    it('skips the cascade entirely when the order was already CANCELLED (no-op)', async () => {
      mockTx.orm.public.Order.where.mockReturnValue({
        first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'CANCELLED', postedAt: null })
      });
      mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });
      mockDb.orm.public.Shipment.where.mockReturnValue({
        all: jest.fn().mockResolvedValue([{ id: 'shipment-1', postedAt: null, status: 'LABEL_PURCHASED' }]),
      });

      const result = await OrderService.cancelOrder('order-1', 'Timeout', { actor: 'system' });

      expect(result.changed).toBe(false);
      expect(mockCancelShipment).not.toHaveBeenCalled();
      expect(mockCancelForOrder).not.toHaveBeenCalled();
    });
  });
});

describe('OrderService.confirmPayment (sales changes refresh the listing order)', () => {
  const mockTx = {
    orm: {
      public: {
        Order: { where: jest.fn() },
        OrderStatusHistory: { create: jest.fn() },
        OrderItem: { where: jest.fn() },
      },
    },
    query: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockTx));
    (db.raw.sql as unknown as jest.Mock).mockReturnValue({ returnsRow: () => ({ build: () => 'plan' }) });
    mockTx.orm.public.OrderStatusHistory.create.mockResolvedValue({});
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'order-1', status: 'PAYMENT_APPROVED' }),
    });
    mockTx.orm.public.OrderItem.where.mockReturnValue({
      all: jest.fn().mockResolvedValue([
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 1 },
        { productId: 'prod-1', quantity: 1 },
      ]),
    });
    mockSendOrderConfirmedEmail.mockResolvedValue(undefined);
    mockSendAdminOrderConfirmedEmail.mockResolvedValue(undefined);
  });

  it('Scenario: Payment confirmation reorders the list - invalidates the catalog for the order products once the update changed a row', async () => {
    mockTx.query.mockImplementation(async function* () {
      yield { id: 'order-1' };
    });

    const result = await OrderService.confirmPayment('order-1');

    expect(result.changed).toBe(true);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1', 'prod-2']);
  });

  it('Scenario: Duplicate confirmation counts once - an already-confirmed order changes no row and invalidates nothing', async () => {
    mockTx.query.mockImplementation(async function* () {
      // conditional UPDATE matched no row
    });

    const result = await OrderService.confirmPayment('order-1');

    expect(result.changed).toBe(false);
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
});

describe('OrderService.buildPixDescription', () => {
  it('formats a single item as "{category} {name} {quantity}x"', () => {
    const description = OrderService.buildPixDescription([
      { productName: 'Óleo de Sândalo Sagrado', productCategory: 'Óleo', quantity: 1 },
    ]);
    expect(description).toBe('Óleo Óleo de Sândalo Sagrado 1x');
  });

  it('comma-joins one segment per distinct item, in order', () => {
    const description = OrderService.buildPixDescription([
      { productName: 'Óleo de Sândalo Sagrado', productCategory: 'Óleo', quantity: 1 },
      { productName: 'Hidratante Corporal Cristais', productCategory: 'Hidratante', quantity: 2 },
    ]);
    expect(description).toBe('Óleo Óleo de Sândalo Sagrado 1x, Hidratante Hidratante Corporal Cristais 2x');
  });

  it('never emits the generic "Pedido #id" label this replaced', () => {
    const description = OrderService.buildPixDescription([
      { productName: 'Blend Foco e Clareza', productCategory: 'Óleo', quantity: 1 },
    ]);
    expect(description).not.toMatch(/Pedido/);
  });
});

describe('OrderService.createOrder', () => {
  const mockTx = {
    execute: jest.fn(),
    query: jest.fn(),
    orm: {
      public: {
        Order: { create: jest.fn(), where: jest.fn().mockReturnValue({ update: jest.fn() }) },
        OrderItem: { create: jest.fn() },
        OrderPromotion: { create: jest.fn() },
        PromotionRedemption: { where: jest.fn().mockReturnValue({ all: jest.fn().mockResolvedValue([]) }), create: jest.fn() },
        OrderStatusHistory: { create: jest.fn() },
        OrderShippingAddress: { create: jest.fn() },
        Batch: { where: jest.fn() },
        User: { where: jest.fn().mockReturnValue({ update: jest.fn() }) },
      },
    },
  };
  // The batch re-read under the lock (fix-cart-reprices-after-batch-launch).
  const lockedBatch = (row: Record<string, unknown>) =>
    mockTx.orm.public.Batch.where.mockReturnValue({ update: jest.fn(), first: jest.fn().mockResolvedValue(row) });

  beforeEach(() => {
    jest.clearAllMocks();
    lockedBatch({ status: 'ACTIVE', preSalePrice: null, regularPrice: '100.00' });
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockTx));
    // fix-one-pending-order-and-buyer-cancel: no order awaits payment, before or under the lock.
    mockDb.orm.public.Order.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    mockTx.orm.public.Order.where.mockReturnValue({ update: jest.fn(), first: jest.fn().mockResolvedValue(null) });
    mockDb.orm.public.User.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ id: 'user-1', name: 'User Test', phone: '11999999999', cpf: '12345678900' }),
    });
    jest.spyOn(OrderService, 'priceCart').mockResolvedValue({
      lines: [{ productId: 'prod-1', batchId: 'batch-1', quantity: 1, unitPrice: 100 }],
      subtotal: 100,
      shipping: 20,
      shippingServiceId: 1,
      shippingOptions: [],
      shippingEstimated: false,
      applied: [],
      rejected: [],
      discount: 0,
      total: 120,
      shippingQuote: {
        options: [],
        estimated: true,
        reason: 'NO_FIT',
        fromCep: '01001-000',
        toCep: '01001-000',
        insuranceValue: 100,
        packages: [],
        rawResponseJson: null,
      },
    });
    mockTx.query.mockImplementation(async function* () {
      yield { availableQuantity: 10, status: 'ACTIVE' }; // the lock re-reads the status too (fix-sold-out-batch-still-sells)
    });
    (db.raw.sql as unknown as jest.Mock).mockReturnValue({
      returnsRow: () => ({ build: () => 'plan' }),
      affectedCount: () => ({ build: () => 'plan' }),
    });
    mockLockForOrder.mockResolvedValue({ id: 'quote-1' });
  });

  afterEach(() => {
    (OrderService.priceCart as jest.Mock).mockRestore?.();
  });

  it('invalidates catalog cache for affected product after successful order creation commit', async () => {
    await OrderService.createOrder('user-1', {
      lines: [{ productId: 'prod-1', quantity: 1 }],
      couponCodes: [],
      address: {
        id: 'addr-1',
        cep: '01001000',
        street: 'Rua Direita',
        number: '10',
        complement: null,
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      },
      shippingServiceId: 1,
      expectedTotal: 120,
    });

    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1']);
  });

  it('persists OrderShippingAddress.ibge from owned address without calling CepService', async () => {
    await OrderService.createOrder('user-1', {
      lines: [{ productId: 'prod-1', quantity: 1 }],
      couponCodes: [],
      address: {
        id: 'addr-1',
        cep: '01310100',
        street: 'Av. Paulista',
        number: '10',
        complement: null,
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        ibge: '3550308',
      },
      shippingServiceId: 1,
      expectedTotal: 120,
    });

    expect(mockCepLookup).not.toHaveBeenCalled();
    expect(mockTx.orm.public.OrderShippingAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({ ibge: '3550308' }),
    );
  });

  it('resolves missing ibge via CepService.lookup outside db.transaction before persisting OrderShippingAddress', async () => {
    mockCepLookup.mockResolvedValueOnce({
      ok: true,
      value: { cep: '01310100', street: 'Av. Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', ibge: '3550308' },
    });

    await OrderService.createOrder('user-1', {
      lines: [{ productId: 'prod-1', quantity: 1 }],
      couponCodes: [],
      address: {
        id: 'addr-1',
        cep: '01310100',
        street: 'Av. Paulista',
        number: '10',
        complement: null,
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        ibge: null,
      },
      shippingServiceId: 1,
      expectedTotal: 120,
    });

    expect(mockCepLookup).toHaveBeenCalledWith('01310100');
    expect(mockCepLookup.mock.invocationCallOrder[0]).toBeLessThan(
      (db.transaction as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(mockTx.orm.public.OrderShippingAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({ ibge: '3550308' }),
    );
  });

  it('does not invalidate catalog cache if stock check fails and transaction aborts', async () => {
    mockTx.query.mockImplementation(async function* () {
      yield { availableQuantity: 0, status: 'ACTIVE' };
    });

    await expect(
      OrderService.createOrder('user-1', {
        lines: [{ productId: 'prod-1', quantity: 1 }],
        couponCodes: [],
        address: {
          id: 'addr-1',
          cep: '01001000',
          street: 'Rua Direita',
          number: '10',
          complement: null,
          district: 'Centro',
          city: 'São Paulo',
          state: 'SP',
        },
        shippingServiceId: 1,
        expectedTotal: 120,
      }),
    ).rejects.toThrow();

    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });
  describe('an order is placed only at the total the buyer confirmed (fix-cart-reprices-after-batch-launch)', () => {
    const address = {
      id: 'addr-1',
      cep: '01001000',
      street: 'Rua Direita',
      number: '10',
      complement: null,
      district: 'Centro',
      city: 'São Paulo',
      state: 'SP',
    };
    const input = (expectedTotal: number) => ({
      lines: [{ productId: 'prod-1', quantity: 1 }],
      couponCodes: [],
      address,
      shippingServiceId: 1,
      expectedTotal,
    });

    it('refuses with PRICE_CHANGED and the refreshed quote when the confirmed total is stale, writing nothing', async () => {
      const error = await OrderService.createOrder('user-1', input(100)).catch((e: unknown) => e);

      expect(error).toMatchObject({
        code: 'PRICE_CHANGED',
        statusCode: 409,
        message: 'O preço mudou. Confira o novo total antes de pagar.',
      });
      expect((error as { details?: { quote?: { total: number } } }).details?.quote?.total).toBe(120);
      expect(db.transaction).not.toHaveBeenCalled();
      expect(mockTx.orm.public.Order.create).not.toHaveBeenCalled();
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });

    it('creates the order when the confirmed total equals the server total', async () => {
      await OrderService.createOrder('user-1', input(120));

      expect(mockTx.orm.public.Order.create).toHaveBeenCalledWith(expect.objectContaining({ total: '120.00' }));
    });

    it('compares totals at cent precision (a float-noisy confirmed total still matches)', async () => {
      await OrderService.createOrder('user-1', input(119.99999999999999));

      expect(mockTx.orm.public.Order.create).toHaveBeenCalledTimes(1);
    });

    it('refuses when the batch launched between pricing and the stock lock (price moved under the lock)', async () => {
      lockedBatch({ status: 'ACTIVE', preSalePrice: '80.00', regularPrice: '100.00' }); // launched meanwhile
      (OrderService.priceCart as jest.Mock)
        .mockResolvedValueOnce({
          lines: [{ productId: 'prod-1', batchId: 'batch-1', quantity: 1, unitPrice: 80 }],
          subtotal: 80, shipping: 20, shippingServiceId: 1, shippingOptions: [], shippingEstimated: false,
          applied: [], discount: 0, total: 100,
          shippingQuote: { options: [], estimated: true, reason: 'NO_FIT', fromCep: '01001-000', toCep: '01001-000', insuranceValue: 80, packages: [], rawResponseJson: null },
        })
        .mockResolvedValueOnce({
          lines: [{ productId: 'prod-1', batchId: 'batch-1', quantity: 1, unitPrice: 100 }],
          subtotal: 100, shipping: 20, shippingServiceId: 1, shippingOptions: [], shippingEstimated: false,
          applied: [], discount: 0, total: 120,
          shippingQuote: { options: [], estimated: true, reason: 'NO_FIT', fromCep: '01001-000', toCep: '01001-000', insuranceValue: 100, packages: [], rawResponseJson: null },
        });

      const error = await OrderService.createOrder('user-1', input(100)).catch((e: unknown) => e);

      expect(error).toMatchObject({ code: 'PRICE_CHANGED', statusCode: 409 });
      expect((error as { details?: { quote?: { total: number } } }).details?.quote?.total).toBe(120);
      expect(mockTx.orm.public.Order.create).not.toHaveBeenCalled();
    });
  });

  describe('SERIALIZABLE serialization failure retry (fix-create-order-serialization-retry)', () => {
    const address = {
      id: 'addr-1',
      cep: '01001000',
      street: 'Rua Direita',
      number: '10',
      complement: null,
      district: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      ibge: '3550308',
    };
    const input = {
      lines: [{ productId: 'prod-1', quantity: 1 }],
      couponCodes: [],
      address,
      shippingServiceId: 1,
      expectedTotal: 120,
    };
    const serializationErr = () =>
      Object.assign(new Error('could not serialize access due to read/write dependencies among transactions'), {
        name: 'SqlQueryError',
        sqlState: '40001',
      });

    it('retries past repeated SQLSTATE 40001 serialization failures and completes on the third attempt', async () => {
      (db.transaction as jest.Mock)
        .mockRejectedValueOnce(serializationErr())
        .mockRejectedValueOnce({ cause: serializationErr() })
        .mockImplementationOnce(async (cb) => cb(mockTx));

      const created = await OrderService.createOrder('user-1', input);

      expect(created).toEqual({ id: expect.any(String), status: 'AWAITING_PAYMENT' });
      expect(db.transaction).toHaveBeenCalledTimes(3);
      expect(mockTx.orm.public.Order.create).toHaveBeenCalledTimes(1);
    });

    it('surfaces ServiceUnavailableError (503) instead of raw 500 when 40001 retries are exhausted', async () => {
      (db.transaction as jest.Mock).mockRejectedValue(serializationErr());

      const err = await OrderService.createOrder('user-1', input).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ServiceUnavailableError);
      expect(err).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
      expect(db.transaction).toHaveBeenCalledTimes(3);
      expect(mockInvalidateCatalog).not.toHaveBeenCalled();
    });

    it('does not retry non-serialization errors', async () => {
      (db.transaction as jest.Mock).mockRejectedValueOnce(new Error('connection terminated'));

      await expect(OrderService.createOrder('user-1', input)).rejects.toThrow('connection terminated');
      expect(db.transaction).toHaveBeenCalledTimes(1);
    });
  });
});

describe('OrderService.listForUser and OrderService.getForUser (customer-view mappers)', () => {
  const EXPECTED_LIST_KEYS = [
    'cancellationReason',
    'cancelledAt',
    'createdAt',
    'discount',
    'id',
    'orderItems',
    'paymentExpiresAt',
    'promotions',
    'recreatedFromOrderId',
    'replacedByOrderId',
    'shipping',
    'shippingAddress',
    'status',
    'subtotal',
    'total',
    'trackingCode',
    'trackingUrl',
  ].sort();

  const EXPECTED_DETAIL_KEYS = [
    ...EXPECTED_LIST_KEYS,
    'danfeUrl',
    'statusHistory',
  ].sort();

  const EXPECTED_ITEM_KEYS = [
    'price',
    'productCategory',
    'productId',
    'productName',
    'quantity',
  ].sort();

  const EXPECTED_PROMOTION_KEYS = [
    'appliedAmount',
    'code',
    'discountType',
    'id',
    'name',
    'value',
  ].sort();

  const EXPECTED_ADDRESS_KEYS = [
    'cep',
    'city',
    'complement',
    'district',
    'number',
    'state',
    'street',
  ].sort();

  const EXPECTED_HISTORY_KEYS = [
    'createdAt',
    'status',
  ].sort();

  const RAW_ROW_WITH_EXTRAS = {
    id: 'ord-1',
    userId: 'usr-1',
    status: 'AWAITING_PAYMENT',
    subtotal: '100.00',
    shipping: '10.00',
    discount: '5.00',
    total: '105.00',
    cancellationReason: null,
    cancelledAt: null,
    paymentExpiresAt: null,
    replacedByOrderId: null,
    recreatedFromOrderId: null,
    pixChargeId: 'chg-1',
    pixBrCode: 'pix-code-123',
    pixBrCodeBase64: 'pix-qr-base64',
    shippingQuoteId: 'quote-1',
    manualHandlingRequired: false,
    paidViaRecreation: false,
    freightEstimated: false,
    postedAt: null,
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    orderItems: [
      {
        id: 'item-1',
        productId: 'prod-1',
        batchId: 'batch-1',
        quantity: 2,
        price: '50.00',
        product: {
          name: 'Óleo Ritual',
          category: { name: 'Óleo' },
        },
      },
    ],
    promotions: [
      {
        id: 'promo-1',
        promotionId: 'prom-1',
        code: 'PROMO',
        name: 'Promo Teste',
        discountType: 'FIXED',
        value: '5.00',
        targetType: 'CART_TOTAL',
        appliedAmount: '5.00',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ],
    shippingAddress: {
      id: 'addr-1',
      recipientName: 'Secret Recipient',
      recipientCpf: '12345678909',
      recipientPhone: '11999999999',
      cep: '01001000',
      street: 'Rua Direita',
      number: '10',
      complement: 'Apto 1',
      district: 'Centro',
      city: 'São Paulo',
      state: 'SP',
    },
  };

  const RAW_HISTORY_ROWS = [
    {
      id: 'hist-1',
      orderId: 'ord-1',
      status: 'AWAITING_PAYMENT',
      actor: 'admin:admin-secret-id',
      reason: 'Created manually by admin',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
  ];

  beforeEach(() => {
    (mockDb.orm.public.Shipment.where as jest.Mock).mockReturnValue({
      first: jest.fn().mockResolvedValue({
        trackingCode: 'SF123456BR',
        trackingUrl: 'https://rastreio.example/SF123456BR',
      }),
    });
    (mockDb.orm.public.OrderStatusHistory.where as jest.Mock).mockReturnValue({
      all: jest.fn().mockResolvedValue(RAW_HISTORY_ROWS),
    });
  });

  it('getForUser returns exactly the D2 keys and strips extra columns including history actor/reason', async () => {
    (mockDb.orm.public.Order.where as jest.Mock).mockImplementation((_query: unknown) => ({
      include: () => ({
        include: () => ({
          include: () => ({
            first: jest.fn().mockResolvedValue(RAW_ROW_WITH_EXTRAS),
            all: jest.fn().mockResolvedValue([RAW_ROW_WITH_EXTRAS]),
          }),
        }),
      }),
      first: jest.fn().mockResolvedValue(RAW_ROW_WITH_EXTRAS),
    }));

    const result = await OrderService.getForUser('usr-1', 'ord-1');

    expect(Object.keys(result).sort()).toEqual(EXPECTED_DETAIL_KEYS);
    expect(Object.keys(result.orderItems[0]).sort()).toEqual(EXPECTED_ITEM_KEYS);
    expect(Object.keys(result.promotions[0]).sort()).toEqual(EXPECTED_PROMOTION_KEYS);
    expect(Object.keys(result.shippingAddress!).sort()).toEqual(EXPECTED_ADDRESS_KEYS);
    expect(Object.keys(result.statusHistory[0]).sort()).toEqual(EXPECTED_HISTORY_KEYS);

    expect(result).not.toHaveProperty('userId');
    expect(result).not.toHaveProperty('pixBrCode');
    expect(result).not.toHaveProperty('pixBrCodeBase64');
    expect(result).not.toHaveProperty('pixChargeId');
    expect(result.statusHistory[0]).not.toHaveProperty('actor');
    expect(result.statusHistory[0]).not.toHaveProperty('reason');
    expect(result.orderItems[0]).not.toHaveProperty('id');
    expect(result.orderItems[0]).not.toHaveProperty('batchId');
    expect(result.promotions[0]).not.toHaveProperty('promotionId');
    expect(result.promotions[0]).not.toHaveProperty('targetType');
    expect(result.shippingAddress).not.toHaveProperty('recipientName');
  });

  it('listForUser returns exactly the D2 keys and strips extra columns', async () => {
    (mockDb.orm.public.Order.where as jest.Mock).mockImplementation(() => ({
      include: () => ({
        include: () => ({
          include: () => ({
            all: jest.fn().mockResolvedValue([RAW_ROW_WITH_EXTRAS]),
          }),
        }),
      }),
      first: jest.fn().mockResolvedValue(RAW_ROW_WITH_EXTRAS),
    }));

    const result = await OrderService.listForUser('usr-1');
    const order = result.data[0];

    expect(Object.keys(order).sort()).toEqual(EXPECTED_LIST_KEYS);
    expect(Object.keys(order.orderItems[0]).sort()).toEqual(EXPECTED_ITEM_KEYS);
    expect(Object.keys(order.promotions[0]).sort()).toEqual(EXPECTED_PROMOTION_KEYS);
    expect(Object.keys(order.shippingAddress!).sort()).toEqual(EXPECTED_ADDRESS_KEYS);

    expect(order).not.toHaveProperty('userId');
    expect(order).not.toHaveProperty('pixBrCode');
    expect(order).not.toHaveProperty('pixBrCodeBase64');
    expect(order).not.toHaveProperty('pixChargeId');
    expect(order.orderItems[0]).not.toHaveProperty('id');
    expect(order.orderItems[0]).not.toHaveProperty('batchId');
    expect(order.promotions[0]).not.toHaveProperty('promotionId');
    expect(order.promotions[0]).not.toHaveProperty('targetType');
    expect(order.shippingAddress).not.toHaveProperty('recipientName');
  });

  it.each(['PAYMENT_APPROVED', 'SEPARATING'] as const)(
    'getForUser exposes danfeUrl when %s already has an authorized NF-e before dispatch',
    async (status) => {
      const paidRow = { ...RAW_ROW_WITH_EXTRAS, status };
      (mockDb.orm.public.Order.where as jest.Mock).mockImplementation(() => ({
        include: () => ({
          include: () => ({
            include: () => ({
              first: jest.fn().mockResolvedValue(paidRow),
            }),
          }),
        }),
        first: jest.fn().mockResolvedValue(paidRow),
      }));
      (FiscalService.authorizedDanfeUrl as jest.Mock).mockResolvedValueOnce('/api/orders/ord-1/danfe');

      const result = await OrderService.getForUser('usr-1', 'ord-1');

      expect(result.danfeUrl).toBe('/api/orders/ord-1/danfe');
    },
  );
});
