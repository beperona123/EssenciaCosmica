jest.mock('@/services/payments/abacatepay.service', () => ({
  AbacatePayService: { checkCharge: jest.fn() },
}));
jest.mock('@/services/orders/order.service', () => ({
  OrderService: { cancelOrder: jest.fn(), confirmPayment: jest.fn() },
}));
jest.mock('@/services/orders/fulfilmentOrchestrator', () => ({
  FulfilmentOrchestrator: { onPaymentApproved: jest.fn().mockResolvedValue(undefined) },
}));

import { AbacatePayService } from '@/services/payments/abacatepay.service';
import { OrderService } from '@/services/orders/order.service';
import { FulfilmentOrchestrator } from '@/services/orders/fulfilmentOrchestrator';
import { PaymentExpiryService } from './payment-expiry.service';
import { PIX_EXPIRY_CANCELLATION_REASON } from '@/lib/constants/order-status';

const mockCheckCharge = AbacatePayService.checkCharge as jest.Mock;
const mockCancelOrder = OrderService.cancelOrder as jest.Mock;
const mockConfirmPayment = OrderService.confirmPayment as jest.Mock;
const mockOnPaymentApproved = FulfilmentOrchestrator.onPaymentApproved as jest.Mock;

const PAST = new Date(Date.now() - 60_000).toISOString();
const FUTURE = new Date(Date.now() + 60_000).toISOString();

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    status: 'AWAITING_PAYMENT',
    paymentExpiresAt: PAST,
    pixChargeId: 'charge-1',
    ...overrides,
  };
}

describe('PaymentExpiryService.reconcile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the order unchanged when status is not AWAITING_PAYMENT', async () => {
    const o = order({ status: 'PAYMENT_APPROVED' });
    const result = await PaymentExpiryService.reconcile(o);
    expect(result).toBe(o);
    expect(mockCheckCharge).not.toHaveBeenCalled();
  });

  it('returns the order unchanged when paymentExpiresAt is null', async () => {
    const o = order({ paymentExpiresAt: null });
    const result = await PaymentExpiryService.reconcile(o);
    expect(result).toBe(o);
    expect(mockCheckCharge).not.toHaveBeenCalled();
  });

  it('returns the order unchanged when paymentExpiresAt is in the future', async () => {
    const o = order({ paymentExpiresAt: FUTURE });
    const result = await PaymentExpiryService.reconcile(o);
    expect(result).toBe(o);
    expect(mockCheckCharge).not.toHaveBeenCalled();
  });

  it('returns the order unchanged when pixChargeId is null', async () => {
    const o = order({ pixChargeId: null });
    const result = await PaymentExpiryService.reconcile(o);
    expect(result).toBe(o);
    expect(mockCheckCharge).not.toHaveBeenCalled();
  });

  it('cancels the order when expired and the provider reports it unpaid', async () => {
    const o = order();
    mockCheckCharge.mockResolvedValue({ id: 'charge-1', status: 'PENDING', expiresAt: PAST });
    const cancelled = { ...o, status: 'CANCELLED', cancellationReason: PIX_EXPIRY_CANCELLATION_REASON };
    mockCancelOrder.mockResolvedValue({ order: cancelled, changed: true });

    const result = await PaymentExpiryService.reconcile(o);

    expect(mockCheckCharge).toHaveBeenCalledWith('charge-1');
    expect(mockCancelOrder).toHaveBeenCalledWith('order-1', PIX_EXPIRY_CANCELLATION_REASON, { actor: 'system' });
    expect(mockConfirmPayment).not.toHaveBeenCalled();
    expect(result).toEqual(cancelled);
  });

  it('confirms the order when expired but the provider reports it paid', async () => {
    const o = order();
    mockCheckCharge.mockResolvedValue({ id: 'charge-1', status: 'PAID', expiresAt: PAST });
    const confirmed = { ...o, status: 'PAYMENT_APPROVED' };
    mockConfirmPayment.mockResolvedValue({ order: confirmed, changed: true });

    const result = await PaymentExpiryService.reconcile(o);

    expect(mockCheckCharge).toHaveBeenCalledWith('charge-1');
    expect(mockConfirmPayment).toHaveBeenCalledWith('order-1');
    expect(mockOnPaymentApproved).toHaveBeenCalledWith('order-1');
    expect(mockCancelOrder).not.toHaveBeenCalled();
    expect(result).toEqual(confirmed);
  });

  it('logs and returns the order unchanged when the provider call throws', async () => {
    const o = order();
    mockCheckCharge.mockRejectedValue(new Error('network down'));

    await expect(PaymentExpiryService.reconcile(o)).resolves.toBe(o);
    expect(mockCancelOrder).not.toHaveBeenCalled();
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  describe('offline demo immediate mock PIX settlement (OFFLINE_DEMO=1 + MOCK_ABACATEPAY=1)', () => {
    const ORIGINAL_ENV = { ...process.env };
    afterEach(() => {
      process.env = { ...ORIGINAL_ENV };
    });

    it('confirms an unexpired order immediately when the mock charge is PAID in dev offline demo', async () => {
      process.env.APP_ENV = 'dev';
      process.env.OFFLINE_DEMO = '1';
      process.env.MOCK_ABACATEPAY = '1';
      const o = order({ paymentExpiresAt: FUTURE });
      mockCheckCharge.mockResolvedValue({ id: 'charge-1', status: 'PAID', expiresAt: FUTURE });
      const confirmed = { ...o, status: 'PAYMENT_APPROVED' };
      mockConfirmPayment.mockResolvedValue({ order: confirmed, changed: true });

      const result = await PaymentExpiryService.reconcile(o);

      expect(mockCheckCharge).toHaveBeenCalledWith('charge-1');
      expect(mockConfirmPayment).toHaveBeenCalledWith('order-1');
      expect(mockCancelOrder).not.toHaveBeenCalled();
      expect(result).toEqual(confirmed);
    });

    it('leaves an unexpired order awaiting payment without cancelling while mock charge is still PENDING', async () => {
      process.env.APP_ENV = 'dev';
      process.env.OFFLINE_DEMO = '1';
      process.env.MOCK_ABACATEPAY = '1';
      const o = order({ paymentExpiresAt: FUTURE });
      mockCheckCharge.mockResolvedValue({ id: 'charge-1', status: 'PENDING', expiresAt: FUTURE });

      const result = await PaymentExpiryService.reconcile(o);

      expect(mockCheckCharge).toHaveBeenCalledWith('charge-1');
      expect(mockConfirmPayment).not.toHaveBeenCalled();
      expect(mockCancelOrder).not.toHaveBeenCalled();
      expect(result).toBe(o);
    });
  });
});

describe('PaymentExpiryService.reconcileMany', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reconciles every order in the list, bounding concurrency', async () => {
    const orders = Array.from({ length: 8 }, (_, i) => order({ id: `order-${i}`, pixChargeId: `charge-${i}` }));
    mockCheckCharge.mockResolvedValue({ status: 'PENDING' });
    mockCancelOrder.mockImplementation((id: string) =>
      Promise.resolve({ order: { id, status: 'CANCELLED' }, changed: true })
    );

    const results = await PaymentExpiryService.reconcileMany(orders);

    expect(results).toHaveLength(8);
    expect(mockCancelOrder).toHaveBeenCalledTimes(8);
    expect(results.every((r) => r.status === 'CANCELLED')).toBe(true);
  });
});
