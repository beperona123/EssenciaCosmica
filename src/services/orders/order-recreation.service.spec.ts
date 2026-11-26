import { ConflictError, ServiceUnavailableError } from '@/lib/errors';

const mockTx = {
  execute: jest.fn(),
  query: jest.fn(),
  orm: {
    public: {
      Order: { where: jest.fn(), create: jest.fn() },
      OrderItem: { where: jest.fn(), create: jest.fn() },
      OrderPromotion: { where: jest.fn(), create: jest.fn() },
      OrderShippingAddress: { where: jest.fn(), create: jest.fn() },
      ShippingQuote: { where: jest.fn(), create: jest.fn() },
      OrderStatusHistory: { create: jest.fn() },
    },
  },
};
const mockDb = {
  transaction: jest.fn(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
  raw: { sql: jest.fn() },
  orm: {
    public: {
      Shipment: { where: jest.fn() },
      OrderShippingAddress: { where: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));

const mockQuoteForCart = jest.fn();
const mockLockForOrder = jest.fn();
jest.mock('@/services/shipping/shipping-quote.service', () => ({
  ShippingQuoteService: {
    quoteForCart: (...args: unknown[]) => mockQuoteForCart(...args),
    lockForOrder: (...args: unknown[]) => mockLockForOrder(...args),
  },
}));

const mockCancelShipment = jest.fn();
jest.mock('@/services/shipping/shipment.service', () => ({
  ShipmentService: { cancelShipment: (...args: unknown[]) => mockCancelShipment(...args) },
}));

const mockGetActiveDocument = jest.fn();
const mockCancelForOrder = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: {
    getActiveDocument: (...args: unknown[]) => mockGetActiveDocument(...args),
    cancelForOrder: (...args: unknown[]) => mockCancelForOrder(...args),
  },
}));

const mockRaiseAdminTask = jest.fn();
jest.mock('@/services/admin/admin-task.service', () => ({
  AdminTaskService: { raise: (...args: unknown[]) => mockRaiseAdminTask(...args) },
}));

const mockOnPaymentApproved = jest.fn();
jest.mock('./fulfilmentOrchestrator', () => ({
  FulfilmentOrchestrator: { onPaymentApproved: (...args: unknown[]) => mockOnPaymentApproved(...args) },
}));

const mockInvalidateCatalog = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/cache/catalogCache', () => ({
  invalidateCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

// The CEP check reaches Redis (its lookup cache); it has its own specs.
const mockAssertMatchesCep = jest.fn().mockResolvedValue({ ibge: null });
jest.mock('@/services/address.service', () => ({
  AddressService: { assertMatchesCep: (...args: unknown[]) => mockAssertMatchesCep(...args) },
}));
const mockCepLookup = jest.fn();
jest.mock('@/services/address/cep.service', () => ({
  CepService: { lookup: (...args: unknown[]) => mockCepLookup(...args) },
}));

import { db } from '@/prisma/db';
import { OrderRecreationService } from './order-recreation.service';

const parentBase = {
  id: 'order-1',
  userId: 'user-1',
  status: 'CANCELLED',
  subtotal: '100.00',
  shipping: '20.00',
  discount: '10.00',
  total: '110.00',
};

const parentItems = [
  { id: 'item-1', orderId: 'order-1', productId: 'prod-1', quantity: 2, price: '50.00', batchId: 'batch-1' },
];

const parentPromotions: Array<Record<string, unknown>> = [];

const parentAddress = {
  id: 'addr-1',
  orderId: 'order-1',
  recipientName: 'Fulano de Tal',
  recipientCpf: '12345678900',
  recipientPhone: '11999999999',
  cep: '01310100',
  street: 'Av. Paulista',
  number: '100',
  district: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  ibge: '3550308' as string | null,
  complement: null,
};

const parentQuote = {
  id: 'quote-1',
  orderId: 'order-1',
  provider: 'superfrete',
  source: 'SUPERFRETE_LIVE',
  fromCep: '01000000',
  toCep: '01310100',
  serviceId: 1,
  serviceName: 'PAC',
  carrier: 'Correios',
  price: '20.00',
  insuranceValue: '90.00',
  deliveryDays: 5,
  deliveryRangeMin: 4,
  deliveryRangeMax: 6,
  packedWeightGrams: 500,
  packedHeightMm: 100,
  packedWidthMm: 100,
  packedLengthMm: 100,
  packageCount: 1,
  packagesJson: null,
  isEstimated: false,
  rawResponseJson: null,
  lockedAt: new Date('2026-01-01'),
  expiresAt: new Date('2026-01-02'),
};

/** Queues `tx.query`'s async-generator results in call order: `true` yields one row, `false` yields none. */
function queueQueryResults(results: boolean[]) {
  mockTx.query.mockReset();
  for (const ok of results) {
    mockTx.query.mockImplementationOnce(async function* () {
      if (ok) yield { id: 'row' };
    });
  }
}

describe('OrderRecreationService.recreate', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase }),
      update: jest.fn().mockResolvedValue({}),
    });
    mockTx.orm.public.OrderItem.where.mockReturnValue({ all: jest.fn().mockResolvedValue(parentItems) });
    mockTx.orm.public.OrderPromotion.where.mockReturnValue({ all: jest.fn().mockResolvedValue(parentPromotions) });
    mockTx.orm.public.OrderShippingAddress.where.mockReturnValue({ first: jest.fn().mockResolvedValue(parentAddress) });
    mockDb.orm.public.OrderShippingAddress.where.mockReturnValue({ first: jest.fn().mockResolvedValue(parentAddress) });
    mockTx.orm.public.ShippingQuote.where.mockReturnValue({ first: jest.fn().mockResolvedValue(parentQuote) });
    mockTx.orm.public.Order.create.mockResolvedValue({});
    mockTx.orm.public.OrderItem.create.mockResolvedValue({});
    mockTx.orm.public.OrderPromotion.create.mockResolvedValue({});
    mockTx.orm.public.OrderShippingAddress.create.mockResolvedValue({});
    mockTx.orm.public.ShippingQuote.create.mockResolvedValue({ id: 'quote-clone' });
    mockTx.orm.public.OrderStatusHistory.create.mockResolvedValue({});
    mockTx.execute.mockResolvedValue(undefined);

    (db.raw.sql as unknown as jest.Mock).mockReturnValue({
      returnsRow: () => ({ build: () => 'plan' }),
      affectedCount: () => ({ build: () => 'plan' }),
    });
    queueQueryResults([true, true]);

    mockDb.orm.public.Shipment.where.mockReturnValue({ all: jest.fn().mockResolvedValue([]) });
    mockGetActiveDocument.mockResolvedValue(null);
    mockCancelShipment.mockResolvedValue({});
    mockCancelForOrder.mockResolvedValue({});
    mockRaiseAdminTask.mockResolvedValue({});
    mockOnPaymentApproved.mockResolvedValue(undefined);
  });

  it('re-creates a CANCELLED order into a PAYMENT_APPROVED clone with verbatim items/prices/discount/total, links both orders, writes both history rows, and re-decrements batch stock', async () => {
    const result = await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(result.id).toEqual(expect.any(String));

    expect(mockTx.orm.public.Order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        status: 'PAYMENT_APPROVED',
        subtotal: '100.00',
        discount: '10.00',
        total: '110.00',
        recreatedFromOrderId: 'order-1',
        paidViaRecreation: true,
      }),
    );

    expect(mockTx.orm.public.OrderItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 'prod-1', batchId: 'batch-1', quantity: 2, price: '50.00' }),
    );

    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        status: 'REPLACED',
        actor: 'admin:admin-1',
        reason: expect.stringContaining(result.id),
      }),
    );
    expect(mockTx.orm.public.OrderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: result.id,
        status: 'PAYMENT_APPROVED',
        actor: 'admin:admin-1',
        reason: expect.stringContaining('order-1'),
      }),
    );

    // Stock decrement (CANCELLED parent) + parent status guard = 2 tx.query calls.
    expect(mockTx.query).toHaveBeenCalledTimes(2);
    expect(mockInvalidateCatalog).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith(['prod-1']);
  });

  it('does not re-decrement stock when re-creating from SEPARATING, and unwinds the parent non-posted shipment + NF-e', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'SEPARATING' }),
      update: jest.fn().mockResolvedValue({}),
    });
    queueQueryResults([true]); // only the parent status guard

    mockDb.orm.public.Shipment.where.mockReturnValue({
      all: jest.fn().mockResolvedValue([{ id: 'shipment-1', postedAt: null, status: 'LABEL_PURCHASED' }]),
    });
    mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });

    await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(mockTx.query).toHaveBeenCalledTimes(1);
    expect(mockCancelShipment).toHaveBeenCalledWith('shipment-1', expect.any(String));
    expect(mockCancelForOrder).toHaveBeenCalledWith('order-1', expect.any(String));
    expect(mockInvalidateCatalog).not.toHaveBeenCalled();
  });

  it('never recomputes prices, even when the product price has since changed', async () => {
    // parentItems' frozen price (50.00) is copied verbatim regardless of any
    // "current" catalog price — the service never reads Product.price at all.
    await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(mockTx.orm.public.OrderItem.create).toHaveBeenCalledWith(expect.objectContaining({ price: '50.00' }));
    expect(mockTx.orm.public.Order.create).toHaveBeenCalledWith(
      expect.objectContaining({ subtotal: '100.00', total: '110.00' }),
    );
  });

  it('rejects re-creating a DELIVERED order', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'DELIVERED' }),
      update: jest.fn().mockResolvedValue({}),
    });

    await expect(OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' })).rejects.toThrow(ConflictError);
    expect(mockTx.orm.public.Order.create).not.toHaveBeenCalled();
  });

  it('rejects re-creating an already-REPLACED order', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'REPLACED' }),
      update: jest.fn().mockResolvedValue({}),
    });

    await expect(OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' })).rejects.toThrow(ConflictError);
  });

  it('rejects with a conflict and persists nothing when a batch no longer has enough stock', async () => {
    queueQueryResults([false]); // stock check fails

    await expect(OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' })).rejects.toThrow(ConflictError);
    expect(mockTx.orm.public.Order.create).not.toHaveBeenCalled();
  });

  it('copies the address and shipping verbatim when no correctedAddress is given', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'PAYMENT_APPROVED' }),
      update: jest.fn().mockResolvedValue({}),
    });
    queueQueryResults([true]); // parent guard only (no stock loop)

    await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(mockTx.orm.public.OrderShippingAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({ cep: '01310100', state: 'SP', ibge: '3550308', sourceAddressId: null }),
    );
    expect(mockTx.orm.public.ShippingQuote.create).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: expect.any(String), serviceId: 1, price: '20.00' }),
    );
    expect(mockQuoteForCart).not.toHaveBeenCalled();
  });

  it('resolves ibge outside db.transaction via CepService.lookup when parent address lacks ibge', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'PAYMENT_APPROVED' }),
      update: jest.fn().mockResolvedValue({}),
    });
    const noIbgeParent = { ...parentAddress, ibge: null };
    mockTx.orm.public.OrderShippingAddress.where.mockReturnValue({ first: jest.fn().mockResolvedValue(noIbgeParent) });
    mockDb.orm.public.OrderShippingAddress.where.mockReturnValue({ first: jest.fn().mockResolvedValue(noIbgeParent) });
    mockCepLookup.mockResolvedValueOnce({
      ok: true,
      value: { cep: '01310100', street: 'Av. Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', ibge: '3550308' },
    });
    queueQueryResults([true]);

    await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(mockCepLookup).toHaveBeenCalledWith('01310100');
    expect(mockCepLookup.mock.invocationCallOrder[0]).toBeLessThan(
      (mockDb.transaction as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(mockTx.orm.public.OrderShippingAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({ ibge: '3550308' }),
    );
  });

  it('re-quotes freight and recomputes the total when correctedAddress changes the UF', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'PAYMENT_APPROVED' }),
      update: jest.fn().mockResolvedValue({}),
    });
    queueQueryResults([true]);

    mockQuoteForCart.mockResolvedValue({
      options: [{ serviceId: 1, name: 'PAC', carrier: 'Correios', price: 30, deliveryDays: 6, deliveryRangeMin: 5, deliveryRangeMax: 7, estimated: false }],
      estimated: false,
      fromCep: '01000000',
      toCep: '20040020',
      insuranceValue: 90,
      packages: [],
      rawResponseJson: null,
    });
    mockLockForOrder.mockResolvedValue({ id: 'quote-new' });

    const correctedAddress = {
      cep: '20040020',
      street: 'Rua da Alfândega',
      number: '10',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
    };

    mockAssertMatchesCep.mockResolvedValueOnce({ ibge: '3304557' });
    await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1', correctedAddress });
    expect(mockAssertMatchesCep).toHaveBeenCalledWith(correctedAddress);

    expect(mockQuoteForCart).toHaveBeenCalledWith(expect.objectContaining({ toCep: '20040020', toState: 'RJ' }));
    expect(mockLockForOrder).toHaveBeenCalledWith(expect.any(String), 1, expect.anything(), mockTx);

    expect(mockTx.orm.public.OrderShippingAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({
        cep: '20040020',
        state: 'RJ',
        street: 'Rua da Alfândega',
        ibge: '3304557',
        sourceAddressId: null,
        recipientName: parentAddress.recipientName,
      }),
    );

    expect(mockTx.orm.public.Order.where).toHaveBeenCalled();
    const updateCalls = mockTx.orm.public.Order.where.mock.results.map((r) => r.value.update.mock.calls).flat();
    expect(updateCalls.some(([arg]) => arg.shipping === '30.00' && arg.total === '120.00')).toBe(true);
  });

  it('runs FulfilmentOrchestrator.onPaymentApproved for the new order after commit', async () => {
    const result = await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });
    expect(mockOnPaymentApproved).toHaveBeenCalledWith(result.id);
  });

  it('raises an AdminTask without failing the recreation when the parent NF-e unwind fails', async () => {
    mockTx.orm.public.Order.where.mockReturnValue({
      first: jest.fn().mockResolvedValue({ ...parentBase, status: 'SEPARATING' }),
      update: jest.fn().mockResolvedValue({}),
    });
    queueQueryResults([true]);
    mockGetActiveDocument.mockResolvedValue({ id: 'fiscal-1', status: 'AUTHORIZED' });
    mockCancelForOrder.mockRejectedValue(new Error('Prazo para cancelamento da NF-e expirado.'));

    const result = await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(result.id).toEqual(expect.any(String));
    expect(mockRaiseAdminTask).toHaveBeenCalledWith(
      'NFE_EMISSION_FAILED',
      expect.objectContaining({ orderId: 'order-1', fiscalDocumentId: 'fiscal-1' }),
    );
  });

  it('retries SQLSTATE 40001 serialization failures and completes on a subsequent attempt', async () => {
    const err40001 = Object.assign(new Error('could not serialize access'), { sqlState: '40001' });
    mockDb.transaction
      .mockRejectedValueOnce(err40001)
      .mockRejectedValueOnce(err40001)
      .mockImplementationOnce(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx));

    const result = await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' });

    expect(result.id).toEqual(expect.any(String));
    expect(mockDb.transaction).toHaveBeenCalledTimes(3);
  });

  it('throws ServiceUnavailableError (503) when 40001 retries are exhausted', async () => {
    const err40001 = Object.assign(new Error('could not serialize access'), { sqlState: '40001' });
    mockDb.transaction.mockRejectedValue(err40001);

    const err = await OrderRecreationService.recreate('order-1', { actorUserId: 'admin-1' }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ServiceUnavailableError);
    expect(err).toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(mockDb.transaction).toHaveBeenCalledTimes(3);
  });
});
