import { ConflictError, ExternalServiceError, NotFoundError } from '@/lib/errors';

const mockDb = {
  orm: {
    public: {
      Order: { where: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));
jest.mock('./abacatepay.service', () => ({
  AbacatePayService: { checkCharge: jest.fn() },
}));
jest.mock('@/services/orders/order.service', () => ({
  OrderService: { confirmPayment: jest.fn() },
}));

import { AbacatePayService } from './abacatepay.service';
import { OrderService } from '@/services/orders/order.service';
import { PaymentConfirmationService } from './payment-confirmation.service';

const mockCheckCharge = AbacatePayService.checkCharge as jest.Mock;
const mockConfirmPayment = OrderService.confirmPayment as jest.Mock;
const NO_WAIT = { lookupRetryDelaysMs: [0, 0, 0] };

function orderRow(row: Record<string, unknown> | null) {
  mockDb.orm.public.Order.where.mockReturnValue({ first: jest.fn().mockResolvedValue(row) });
}

const AWAITING = { id: 'order-1', status: 'AWAITING_PAYMENT', pixChargeId: 'pix_char_1' };

describe('PaymentConfirmationService.confirmFromWebhook', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('approves the order when AbacatePay reports its own stored charge as PAID', async () => {
    orderRow(AWAITING);
    mockCheckCharge.mockResolvedValue({ id: 'pix_char_1', status: 'PAID' });
    mockConfirmPayment.mockResolvedValue({ order: { id: 'order-1', status: 'PAYMENT_APPROVED' }, changed: true });

    const result = await PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT);

    expect(mockCheckCharge).toHaveBeenCalledWith('pix_char_1');
    expect(mockConfirmPayment).toHaveBeenCalledWith('order-1');
    expect(result).toEqual({ order: { id: 'order-1', status: 'PAYMENT_APPROVED' }, changed: true });
  });

  it('retries a lagging PENDING read within the window, then approves', async () => {
    orderRow(AWAITING);
    mockCheckCharge
      .mockResolvedValueOnce({ id: 'pix_char_1', status: 'PENDING' })
      .mockResolvedValueOnce({ id: 'pix_char_1', status: 'PENDING' })
      .mockResolvedValueOnce({ id: 'pix_char_1', status: 'PAID' });
    mockConfirmPayment.mockResolvedValue({ order: { id: 'order-1' }, changed: true });

    await PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT);

    expect(mockCheckCharge).toHaveBeenCalledTimes(3);
    expect(mockConfirmPayment).toHaveBeenCalledWith('order-1');
  });

  it('rejects with a conflict and changes nothing when the charge is still not paid after the window', async () => {
    orderRow(AWAITING);
    mockCheckCharge.mockResolvedValue({ id: 'pix_char_1', status: 'PENDING' });

    await expect(PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT)).rejects.toThrow(ConflictError);

    expect(mockCheckCharge).toHaveBeenCalledTimes(4);
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  it('rejects with a conflict when AbacatePay answers for a different charge id', async () => {
    orderRow(AWAITING);
    mockCheckCharge.mockResolvedValue({ id: 'pix_char_other', status: 'PAID' });

    await expect(PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT)).rejects.toThrow(ConflictError);
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  it('rejects with a conflict, with no lookup, when the order has no stored charge', async () => {
    orderRow({ ...AWAITING, pixChargeId: null });

    await expect(PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT)).rejects.toThrow(ConflictError);
    expect(mockCheckCharge).not.toHaveBeenCalled();
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  it('lets an AbacatePay failure propagate and changes nothing', async () => {
    orderRow(AWAITING);
    mockCheckCharge.mockRejectedValue(new ExternalServiceError('AbacatePay fora do ar'));

    await expect(PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT)).rejects.toThrow(ExternalServiceError);
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  it('is a no-op with no lookup for an order already past AWAITING_PAYMENT', async () => {
    const paid = { ...AWAITING, status: 'PAYMENT_APPROVED' };
    orderRow(paid);

    const result = await PaymentConfirmationService.confirmFromWebhook('order-1', NO_WAIT);

    expect(result).toEqual({ order: paid, changed: false });
    expect(mockCheckCharge).not.toHaveBeenCalled();
    expect(mockConfirmPayment).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for an unknown order', async () => {
    orderRow(null);

    await expect(PaymentConfirmationService.confirmFromWebhook('missing', NO_WAIT)).rejects.toThrow(NotFoundError);
    expect(mockCheckCharge).not.toHaveBeenCalled();
  });
});
