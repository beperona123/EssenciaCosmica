import {
  scheduleDevShipmentSimulation,
  cancelDevShipmentSimulation,
  buildSuperFreteWebhookEvent,
  signSuperFreteWebhookBody,
  DEV_SIMULATION_STEPS,
  type SuperFreteWebhookPayload,
} from './devShipmentSimulator';

describe('devShipmentSimulator', () => {
  const SECRET = 'sim-secret-1234';
  const originalSecret = process.env.SUPERFRETE_WEBHOOK_SECRET;

  beforeEach(() => {
    jest.useFakeTimers();
    process.env.SUPERFRETE_WEBHOOK_SECRET = SECRET;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    if (originalSecret === undefined) delete process.env.SUPERFRETE_WEBHOOK_SECRET;
    else process.env.SUPERFRETE_WEBHOOK_SECRET = originalSecret;
  });

  describe('buildSuperFreteWebhookEvent', () => {
    it('builds payload with correct status and event timestamps', () => {
      const event = buildSuperFreteWebhookEvent({
        name: 'order.posted',
        superfreteOrderId: 'sf-123',
        tracking: 'SF123456789BR',
        orderId: 'order-123',
      });

      expect(event.event).toBe('order.posted');
      expect(event.data.id).toBe('sf-123');
      expect(event.data.status).toBe('posted');
      expect(event.data.tracking).toBe('SF123456789BR');
      expect(event.data.tracking_url).toBe('https://superfrete.com/rastreio/SF123456789BR');
      expect(event.data.tags).toEqual({ 0: { name: 'order_id', value: 'order-123' } });
      expect(event.data.posted_at).toBeDefined();
    });
  });

  describe('signSuperFreteWebhookBody', () => {
    it('produces valid HMAC-SHA256 hex string', () => {
      const payload = { test: '123' };
      const sig = signSuperFreteWebhookBody(payload, SECRET);
      expect(sig).toMatch(/^[0-9a-f]{64}$/);
    });

    it('throws InfrastructureError when secret is missing', () => {
      delete process.env.SUPERFRETE_WEBHOOK_SECRET;
      expect(() => signSuperFreteWebhookBody({ test: '123' })).toThrow(/não configurado/);
    });
  });

  describe('scheduleDevShipmentSimulation', () => {
    it('sequences steps order.released -> order.generated -> order.posted -> order.delivered with fake timers', async () => {
      const dispatched: Array<{ payload: SuperFreteWebhookPayload; signature: string }> = [];
      const dispatcher = jest.fn().mockImplementation((payload, signature) => {
        dispatched.push({ payload, signature });
        return Promise.resolve();
      });

      const handle = scheduleDevShipmentSimulation({
        shipmentId: 'shipment-1',
        superfreteOrderId: 'sf-999',
        orderId: 'order-1',
        trackingCode: 'SF999BR',
        stepMs: 1000,
        dispatcher,
      });

      expect(DEV_SIMULATION_STEPS).toEqual([
        'order.released',
        'order.generated',
        'order.posted',
        'order.delivered',
      ]);

      expect(dispatched).toHaveLength(0);

      // Advance to step 1: order.released
      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0]!.payload.event).toBe('order.released');
      expect(dispatched[0]!.payload.data.paid_at).toBeDefined();
      expect(dispatched[0]!.signature).toBe(signSuperFreteWebhookBody(dispatched[0]!.payload, SECRET));

      // Advance to step 2: order.generated
      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toHaveLength(2);
      expect(dispatched[1]!.payload.event).toBe('order.generated');
      expect(dispatched[1]!.payload.data.generated_at).toBeDefined();
      expect(dispatched[1]!.signature).toBe(signSuperFreteWebhookBody(dispatched[1]!.payload, SECRET));

      // Advance to step 3: order.posted
      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toHaveLength(3);
      expect(dispatched[2]!.payload.event).toBe('order.posted');
      expect(dispatched[2]!.payload.data.posted_at).toBeDefined();
      expect(dispatched[2]!.signature).toBe(signSuperFreteWebhookBody(dispatched[2]!.payload, SECRET));

      // Advance to step 4: order.delivered
      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toHaveLength(4);
      expect(dispatched[3]!.payload.event).toBe('order.delivered');
      expect(dispatched[3]!.payload.data.delivered_at).toBeDefined();
      expect(dispatched[3]!.signature).toBe(signSuperFreteWebhookBody(dispatched[3]!.payload, SECRET));

      await handle.promise;
    });

    it('stops subsequent events when cancelled via handle.cancel()', async () => {
      const dispatched: Array<string> = [];
      const dispatcher = jest.fn().mockImplementation((payload) => {
        dispatched.push(payload.event);
        return Promise.resolve();
      });

      const handle = scheduleDevShipmentSimulation({
        shipmentId: 'shipment-cancel-1',
        superfreteOrderId: 'sf-cancel-1',
        orderId: 'order-cancel-1',
        stepMs: 1000,
        dispatcher,
      });

      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toEqual(['order.released']);

      // Cancel now
      handle.cancel();

      // Advance time further
      await jest.advanceTimersByTimeAsync(5000);
      expect(dispatched).toEqual(['order.released']);

      await handle.promise;
    });

    it('stops subsequent events when cancelled via cancelDevShipmentSimulation(shipmentId)', async () => {
      const dispatched: Array<string> = [];
      const dispatcher = jest.fn().mockImplementation((payload) => {
        dispatched.push(payload.event);
        return Promise.resolve();
      });

      const handle = scheduleDevShipmentSimulation({
        shipmentId: 'shipment-cancel-2',
        superfreteOrderId: 'sf-cancel-2',
        orderId: 'order-cancel-2',
        stepMs: 1000,
        dispatcher,
      });

      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toEqual(['order.released']);
      await jest.advanceTimersByTimeAsync(1000);
      expect(dispatched).toEqual(['order.released', 'order.generated']);

      // Cancel via shipmentId
      const cancelled = cancelDevShipmentSimulation('shipment-cancel-2');
      expect(cancelled).toBe(true);

      // Advance time further
      await jest.advanceTimersByTimeAsync(5000);
      expect(dispatched).toEqual(['order.released', 'order.generated']);

      await handle.promise;
    });

    it('unrefs timers so they do not block event loop', () => {
      const mockTimer = { unref: jest.fn() } as unknown as NodeJS.Timeout;
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockReturnValue(mockTimer);

      const handle = scheduleDevShipmentSimulation({
        shipmentId: 'shipment-unref',
        superfreteOrderId: 'sf-unref',
        stepMs: 100,
        dispatcher: jest.fn().mockResolvedValue(undefined),
      });

      expect(mockTimer.unref).toHaveBeenCalled();
      handle.cancel();
      setTimeoutSpy.mockRestore();
    });

  });
});
