const mockRelock = jest.fn();
jest.mock('@/services/shipping/shipping-quote.service', () => ({
  ShippingQuoteService: { relock: (...args: unknown[]) => mockRelock(...args) },
}));

const mockCreateDraft = jest.fn();
jest.mock('@/services/shipping/shipment.service', () => ({
  ShipmentService: { createDraft: (...args: unknown[]) => mockCreateDraft(...args) },
}));

const mockEmitForOrder = jest.fn();
jest.mock('@/services/fiscal/fiscal.service', () => ({
  FiscalService: { emitForOrder: (...args: unknown[]) => mockEmitForOrder(...args) },
}));

const mockRaise = jest.fn();
jest.mock('@/services/admin/admin-task.service', () => ({
  AdminTaskService: { raise: (...args: unknown[]) => mockRaise(...args) },
}));

import { InfrastructureError } from '@/lib/errors';
import { FulfilmentOrchestrator } from './fulfilmentOrchestrator';

describe('FulfilmentOrchestrator.onPaymentApproved', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRelock.mockResolvedValue(undefined);
    mockCreateDraft.mockResolvedValue({ id: 'shipment-1' });
    mockEmitForOrder.mockResolvedValue({ id: 'fiscal-1' });
    mockRaise.mockResolvedValue({ id: 'task-1' });
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs relock, then createDraft, then emitForOrder, in order', async () => {
    const calls: string[] = [];
    mockRelock.mockImplementation(async () => { calls.push('relock'); });
    mockCreateDraft.mockImplementation(async () => { calls.push('createDraft'); return { id: 's1' }; });
    mockEmitForOrder.mockImplementation(async () => { calls.push('emitForOrder'); return { id: 'f1' }; });

    await FulfilmentOrchestrator.onPaymentApproved('order-1');

    expect(calls).toEqual(['relock', 'createDraft', 'emitForOrder']);
    expect(mockRelock).toHaveBeenCalledWith('order-1');
    expect(mockCreateDraft).toHaveBeenCalledWith('order-1');
    expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
    expect(mockRaise).not.toHaveBeenCalled();
  });

  it('catches a throw in relock, raises a task, and still runs the later steps', async () => {
    mockRelock.mockRejectedValue(new Error('cotação indisponível'));

    await expect(FulfilmentOrchestrator.onPaymentApproved('order-1')).resolves.toBeUndefined();

    expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_QUOTE_FAILED', expect.objectContaining({ orderId: 'order-1' }));
    expect(mockCreateDraft).toHaveBeenCalledWith('order-1');
    expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
  });

  it('catches relock throwing because assertConfigured() failed, raises SHIPMENT_QUOTE_FAILED, and still runs the later steps', async () => {
    // relock calls store-config.service's assertConfigured() before re-quoting
    // (see ShippingQuoteService.relock) and lets it propagate uncaught — from
    // the orchestrator's perspective that's the same as any other relock
    // failure, so this exercises the existing generic wrapping for that cause.
    mockRelock.mockRejectedValue(new InfrastructureError('Configuração da loja incompleta.'));

    await expect(FulfilmentOrchestrator.onPaymentApproved('order-1')).resolves.toBeUndefined();

    expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_QUOTE_FAILED', expect.objectContaining({ orderId: 'order-1' }));
    expect(mockCreateDraft).toHaveBeenCalledWith('order-1');
    expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
  });

  it('catches a throw in createDraft, raises a task, and still runs emitForOrder', async () => {
    mockCreateDraft.mockRejectedValue(new Error('sem endereço de entrega'));

    await FulfilmentOrchestrator.onPaymentApproved('order-1');

    expect(mockRaise).toHaveBeenCalledWith('SHIPMENT_EXCEPTION', expect.objectContaining({ orderId: 'order-1' }));
    expect(mockEmitForOrder).toHaveBeenCalledWith('order-1');
  });

  it('catches a throw in emitForOrder and raises an NFE_EMISSION_FAILED task — the caller never sees the exception', async () => {
    mockEmitForOrder.mockRejectedValue(new Error('produto sem classificação fiscal'));

    await expect(FulfilmentOrchestrator.onPaymentApproved('order-1')).resolves.toBeUndefined();

    expect(mockRaise).toHaveBeenCalledWith('NFE_EMISSION_FAILED', expect.objectContaining({ orderId: 'order-1' }));
  });
});
