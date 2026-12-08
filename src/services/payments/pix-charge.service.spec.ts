const mockQuery = jest.fn();
const mockFirst = jest.fn();
const mockUpdate = jest.fn();
const mockWhere = jest.fn(() => ({ first: mockFirst, update: mockUpdate }));
const mockTransaction = jest.fn();
const mockSqlBuild = jest.fn(() => ({ sql: 'SELECT id FROM "Order" WHERE id = $1 FOR UPDATE' }));
const mockReturnsRow = jest.fn(() => ({ build: mockSqlBuild }));
const mockRawSql = jest.fn((..._args: unknown[]) => ({ returnsRow: mockReturnsRow }));

jest.mock('@/prisma/db', () => ({
  db: {
    transaction: (...args: unknown[]) => mockTransaction(...args),
    raw: {
      sql: (...args: unknown[]) => mockRawSql(...args),
    },
  },
}));

jest.mock('@/services/orders/order.service', () => ({
  OrderService: {
    readOwnedOrder: jest.fn(),
    buildPixDescription: jest.fn(() => 'Óleo Lavanda 1x'),
  },
}));

jest.mock('@/services/payments/abacatepay.service', () => ({
  AbacatePayService: {
    createPixCharge: jest.fn(),
  },
}));

jest.mock('@/lib/env', () => ({
  isSandboxTier: jest.fn(() => true),
  pixExpiresInSeconds: jest.fn(() => 900),
}));

import { isSandboxTier, pixExpiresInSeconds } from '@/lib/env';
import { ConflictError, ExternalServiceError } from '@/lib/errors';
import { OrderService } from '@/services/orders/order.service';
import { AbacatePayService } from './abacatepay.service';
import { PixChargeService } from './pix-charge.service';

const mockReadOwnedOrder = OrderService.readOwnedOrder as jest.Mock;
const mockBuildPixDescription = OrderService.buildPixDescription as jest.Mock;
const mockCreatePixCharge = AbacatePayService.createPixCharge as jest.Mock;
const mockIsSandboxTier = isSandboxTier as jest.Mock;
const mockPixExpiresInSeconds = pixExpiresInSeconds as jest.Mock;

const FUTURE_ISO = new Date(Date.now() + 900_000).toISOString();
const PAST_ISO = new Date(Date.now() - 60_000).toISOString();

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    status: 'AWAITING_PAYMENT',
    total: '110.00',
    pixChargeId: null,
    pixBrCode: null,
    pixBrCodeBase64: null,
    paymentExpiresAt: null,
    pixIdempotencyKey: 'idem-key-1',
    orderItems: [{ quantity: 1, product: { name: 'Lavanda', category: { name: 'Óleo' } } }],
    ...overrides,
  };
}

function makeGatewayCharge(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pix_new_1',
    status: 'PENDING',
    brCode: 'br-code-new',
    brCodeBase64: 'data:image/png;base64,new',
    expiresAt: FUTURE_ISO,
    devMode: true,
    ...overrides,
  };
}

describe('PixChargeService.getOrCreate (three-step flow)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockBuildPixDescription.mockReturnValue('Óleo Lavanda 1x');
    mockIsSandboxTier.mockReturnValue(true);
    mockPixExpiresInSeconds.mockReturnValue(900);
    mockSqlBuild.mockReturnValue({ sql: 'SELECT id FROM "Order" WHERE id = $1 FOR UPDATE' });
    mockReturnsRow.mockReturnValue({ build: mockSqlBuild });
    mockRawSql.mockReturnValue({ returnsRow: mockReturnsRow });
    mockWhere.mockReturnValue({ first: mockFirst, update: mockUpdate });
    mockQuery.mockImplementation(async function* () {
      yield { id: 'order-1' };
    });
    mockUpdate.mockResolvedValue([]);
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        query: mockQuery,
        orm: {
          public: {
            Order: {
              where: mockWhere,
            },
          },
        },
      }),
    );
  });

  it('calls the gateway outside any DB transaction using two short transactions and the order idempotency key', async () => {
    const events: string[] = [];
    let txIndex = 0;

    mockReadOwnedOrder.mockResolvedValue(makeOrder());
    mockFirst
      .mockResolvedValueOnce(makeOrder()) // step 1
      .mockResolvedValueOnce(makeOrder()); // step 3

    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      txIndex += 1;
      const currentTx = txIndex;
      events.push(`tx${currentTx}:start`);
      try {
        return await fn({
          query: mockQuery,
          orm: { public: { Order: { where: mockWhere } } },
        });
      } finally {
        events.push(`tx${currentTx}:end`);
      }
    });

    mockCreatePixCharge.mockImplementation(async () => {
      events.push('gateway:call');
      return makeGatewayCharge();
    });

    const result = await PixChargeService.getOrCreate('user-1', 'order-1');

    expect(events).toEqual(['tx1:start', 'tx1:end', 'gateway:call', 'tx2:start', 'tx2:end']);
    expect(mockCreatePixCharge).toHaveBeenCalledTimes(1);
    expect(mockCreatePixCharge).toHaveBeenCalledWith({
      amount: 11000,
      externalId: 'order-1',
      description: 'Óleo Lavanda 1x',
      expiresIn: 900,
      idempotencyKey: 'idem-key-1',
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      pixChargeId: 'pix_new_1',
      pixBrCode: 'br-code-new',
      pixBrCodeBase64: 'data:image/png;base64,new',
      paymentExpiresAt: FUTURE_ISO,
    });
    expect(result).toEqual({
      created: true,
      charge: {
        brCode: 'br-code-new',
        brCodeBase64: 'data:image/png;base64,new',
        expiresAt: FUTURE_ISO,
        expiresInSeconds: 900,
        amount: 110,
        devMode: true,
      },
    });
  });

  it('returns an existing stored charge in step 1 without calling the gateway or opening step 3', async () => {
    const stored = makeOrder({
      pixChargeId: 'pix_stored',
      pixBrCode: 'br-stored',
      pixBrCodeBase64: 'data:image/png;base64,stored',
      paymentExpiresAt: FUTURE_ISO,
    });
    mockReadOwnedOrder.mockResolvedValue(stored);
    mockFirst.mockResolvedValueOnce(stored);

    const result = await PixChargeService.getOrCreate('user-1', 'order-1');

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockCreatePixCharge).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({
      created: false,
      charge: {
        brCode: 'br-stored',
        brCodeBase64: 'data:image/png;base64,stored',
        expiresAt: FUTURE_ISO,
        expiresInSeconds: 900,
        amount: 110,
        devMode: true,
      },
    });
  });

  it('throws PIX_CHARGE_EXPIRED when the stored charge has expired without calling the gateway', async () => {
    const expired = makeOrder({
      pixChargeId: 'pix_old',
      pixBrCode: 'br-old',
      pixBrCodeBase64: 'data:image/png;base64,old',
      paymentExpiresAt: PAST_ISO,
    });
    mockReadOwnedOrder.mockResolvedValue(expired);
    mockFirst.mockResolvedValueOnce(expired);

    await expect(PixChargeService.getOrCreate('user-1', 'order-1')).rejects.toMatchObject({
      code: 'PIX_CHARGE_EXPIRED',
    });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockCreatePixCharge).not.toHaveBeenCalled();
  });

  it('stores nothing and propagates the error when the gateway call fails', async () => {
    mockReadOwnedOrder.mockResolvedValue(makeOrder());
    mockFirst.mockResolvedValueOnce(makeOrder());
    const gatewayError = new ExternalServiceError('AbacatePay rejected charge', {
      userMessage: 'Não foi possível gerar o Pix agora. Tente novamente em instantes.',
    });
    mockCreatePixCharge.mockRejectedValueOnce(gatewayError);

    await expect(PixChargeService.getOrCreate('user-1', 'order-1')).rejects.toBe(gatewayError);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('keeps the charge stored by a concurrent request when step 3 sees pixChargeId already set', async () => {
    const winner = makeOrder({
      pixChargeId: 'pix_winner',
      pixBrCode: 'br-winner',
      pixBrCodeBase64: 'data:image/png;base64,winner',
      paymentExpiresAt: FUTURE_ISO,
    });
    mockReadOwnedOrder.mockResolvedValue(makeOrder());
    mockFirst
      .mockResolvedValueOnce(makeOrder()) // step 1: no charge yet
      .mockResolvedValueOnce(winner); // step 3: concurrent caller won
    mockCreatePixCharge.mockResolvedValueOnce(makeGatewayCharge({ id: 'pix_loser', brCode: 'br-loser' }));

    const result = await PixChargeService.getOrCreate('user-1', 'order-1');

    expect(mockTransaction).toHaveBeenCalledTimes(2);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({
      created: false,
      charge: {
        brCode: 'br-winner',
        brCodeBase64: 'data:image/png;base64,winner',
        expiresAt: FUTURE_ISO,
        expiresInSeconds: 900,
        amount: 110,
        devMode: true,
      },
    });
  });

  it('throws ORDER_NOT_AWAITING_PAYMENT and stores nothing if the order was cancelled while the gateway call was in flight', async () => {
    mockReadOwnedOrder.mockResolvedValue(makeOrder());
    mockFirst
      .mockResolvedValueOnce(makeOrder()) // step 1: awaiting payment
      .mockResolvedValueOnce(makeOrder({ status: 'CANCELLED' })); // step 3: cancelled concurrently
    mockCreatePixCharge.mockResolvedValueOnce(makeGatewayCharge());

    const err = await PixChargeService.getOrCreate('user-1', 'order-1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).toMatchObject({ code: 'ORDER_NOT_AWAITING_PAYMENT' });
    expect(mockTransaction).toHaveBeenCalledTimes(2);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
