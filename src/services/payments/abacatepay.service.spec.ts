import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';

// MOCK_ABACATEPAY remembers simulated payments in Redis (design D6 of
// abacatepay-webhook-signature-verification); an in-memory stand-in keeps unit specs offline.
const mockRedisStore = new Map<string, string>();
jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn(async (key: string) => mockRedisStore.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      mockRedisStore.set(key, value);
      return 'OK';
    }),
  },
}));

import { AbacatePayService } from './abacatepay.service';
import { markMockChargePaid } from './abacatepay.mock';
import { chargeStatusSchema, pixChargeSchema } from './abacatepay.schema';

const originalFetch = global.fetch;
const originalKey = process.env.ABACATEPAY_API_KEY;

describe('AbacatePayService', () => {
  beforeEach(() => {
    process.env.ABACATEPAY_API_KEY = 'test-key';
    global.fetch = jest.fn();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.ABACATEPAY_API_KEY = originalKey;
  });

  it('throws InfrastructureError when the API key is unset', async () => {
    delete process.env.ABACATEPAY_API_KEY;
    await expect(
      AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' }),
    ).rejects.toThrow(InfrastructureError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // user-facing-errors "Provider and configuration failures never become client copy".
  describe('failure detail stays internal', () => {
    it('keeps the provider\'s own error text in the internal message only and populates error.provider', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 422,
        json: async () => ({ success: false, error: 'Invalid customer taxId 000.000.000-00', data: null }),
      });

      const error = await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' }).catch((e) => e);

      expect(error).toBeInstanceOf(ExternalServiceError);
      expect(error.message).toContain('Invalid customer taxId');
      expect(error.userMessage).toBeUndefined();
      expect(error.provider).toEqual({
        provider: 'AbacatePay',
        operation: 'createPixCharge',
        status: 422,
        body: JSON.stringify({ success: false, error: 'Invalid customer taxId 000.000.000-00', data: null }),
      });
    });

    it('keeps the network failure as the cause and in error.provider', async () => {
      const networkError = new TypeError('fetch failed');
      (global.fetch as jest.Mock).mockRejectedValue(networkError);

      const error = await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' }).catch((e) => e);

      expect(error).toBeInstanceOf(ExternalServiceError);
      expect(error.cause).toBe(networkError);
      expect(error.userMessage).toBeUndefined();
      expect(error.provider).toEqual({
        provider: 'AbacatePay',
        operation: 'createPixCharge',
        cause: networkError,
      });
    });

    it('names the missing setting in the internal message only', async () => {
      delete process.env.ABACATEPAY_API_KEY;

      const error = await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' }).catch((e) => e);

      expect(error.message).toContain('ABACATEPAY_API_KEY');
      expect(error.userMessage).toBeUndefined();
    });
  });

  it('creates a PIX charge with the Bearer token and PIX method', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    });

    const result = await AbacatePayService.createPixCharge({
      amount: 12000,
      externalId: 'order-1',
      description: 'Pedido order-1',
    });

    expect(result.id).toBe('pix_1');
    expect(result.status).toBe('PENDING');

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.abacatepay.com/v2/transparents/create');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(init.body);
    expect(body.method).toBe('PIX');
    expect(body.data.amount).toBe(12000);
    expect(body.data.externalId).toBe('order-1');
    expect(init.headers['Idempotency-Key']).toBeUndefined();
  });

  it('sends the same Idempotency-Key header across retries without changing the amount', async () => {
    const okResponse = {
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    };
    (global.fetch as jest.Mock).mockResolvedValue(okResponse);

    const key = '11111111-1111-4111-8111-111111111111';
    await AbacatePayService.createPixCharge({ amount: 12000, externalId: 'order-1', idempotencyKey: key });
    await AbacatePayService.createPixCharge({ amount: 12000, externalId: 'order-1', idempotencyKey: key });

    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(2);
    const [, firstInit] = (global.fetch as jest.Mock).mock.calls[0];
    const [, secondInit] = (global.fetch as jest.Mock).mock.calls[1];
    expect(firstInit.headers['Idempotency-Key']).toBe(key);
    expect(secondInit.headers['Idempotency-Key']).toBe(key);
    expect(JSON.parse(firstInit.body).data.amount).toBe(12000);
    expect(JSON.parse(secondInit.body).data.amount).toBe(12000);
  });

  it('omits Idempotency-Key when none is provided (legacy orders)', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    });

    await AbacatePayService.createPixCharge({ amount: 5500, externalId: 'legacy-order', idempotencyKey: undefined });

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers['Idempotency-Key']).toBeUndefined();
    expect(JSON.parse(init.body).data.amount).toBe(5500);
  });

  it('bounds every provider call with a timeout signal, so a hung AbacatePay cannot hold the order lock', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    });

    await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' });

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a timed-out call as an external service failure', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    await expect(
      AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('checks a charge status via GET with the id as a query param', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, error: null, data: { id: 'pix_1', status: 'PAID', expiresAt: '2026-01-01' } }),
    });

    const result = await AbacatePayService.checkCharge('pix_1');
    expect(result.status).toBe('PAID');
    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.abacatepay.com/v2/transparents/check?id=pix_1');
  });

  it('simulates a payment via POST', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, error: null, data: { id: 'pix_1', status: 'PAID', expiresAt: '2026-01-01' } }),
    });

    const result = await AbacatePayService.simulatePayment('pix_1');
    expect(result.status).toBe('PAID');
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.abacatepay.com/v2/transparents/simulate-payment?id=pix_1');
    expect(init.method).toBe('POST');
  });

  it('rejects a description containing an em dash before ever calling AbacatePay', async () => {
    // Regression test for the real 502 AbacatePay's API returns on this exact
    // character ("Disallowed character in description") — MOCK_ABACATEPAY
    // never exercises the real API, so this schema is the only automated
    // guard against reintroducing it. See `local-sandbox-env-setup`.
    await expect(
      AbacatePayService.createPixCharge({
        amount: 1000,
        externalId: 'order-1',
        description: 'Pedido order-1 — Essência Cósmica',
      }),
    ).rejects.toThrow(ValidationError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('accepts a description with accented Portuguese letters, digits, and a plain hyphen', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    });

    await AbacatePayService.createPixCharge({
      amount: 1000,
      externalId: 'order-1',
      description: 'Óleo Óleo de Sândalo Sagrado 1x, Hidratante Hidratante Corporal Cristais 2x',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('throws ExternalServiceError on a non-ok response', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      json: async () => ({ success: false, error: 'Invalid amount' }),
    });

    await expect(
      AbacatePayService.createPixCharge({ amount: 0, externalId: 'order-1' }),
    ).rejects.toThrow(ExternalServiceError);
  });

  it('throws ExternalServiceError when the network call itself fails', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));

    await expect(AbacatePayService.checkCharge('pix_1')).rejects.toThrow(ExternalServiceError);
  });

  it('sends expiresIn through to AbacatePay when given', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        error: null,
        data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true },
      }),
    });

    await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1', expiresIn: 30 });

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.data.expiresIn).toBe(30);
  });

  describe('response contract (environment-tiers D5)', () => {
    function respondWith(data: unknown) {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ success: true, error: null, data }) });
    }

    it('a real charge missing brCode fails loudly as ExternalServiceError', async () => {
      respondWith({ id: 'pix_1', status: 'PENDING', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode: true });

      await expect(AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' })).rejects.toThrow(
        ExternalServiceError,
      );
    });

    it('a real charge with a non-boolean devMode fails loudly', async () => {
      respondWith({ id: 'pix_1', status: 'PENDING', brCode: 'c', brCodeBase64: 'd', expiresAt: '2026-01-01', devMode: 'yes' });

      await expect(AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' })).rejects.toThrow(
        ExternalServiceError,
      );
    });

    it('a real status response missing status fails loudly', async () => {
      respondWith({ id: 'pix_1', expiresAt: '2026-01-01' });

      await expect(AbacatePayService.checkCharge('pix_1')).rejects.toThrow(ExternalServiceError);
      await expect(AbacatePayService.simulatePayment('pix_1')).rejects.toThrow(ExternalServiceError);
    });

    it('a status response carrying only status satisfies the contract (only status is read)', async () => {
      respondWith({ status: 'PAID' });

      await expect(AbacatePayService.checkCharge('pix_1')).resolves.toMatchObject({ status: 'PAID' });
    });

    it('fields beyond the contract pass through untouched', async () => {
      respondWith({ id: 'pix_1', status: 'PAID', expiresAt: '2026-01-01', amount: 1000 });

      await expect(AbacatePayService.checkCharge('pix_1')).resolves.toMatchObject({ status: 'PAID', amount: 1000 });
    });

    describe('every mock path satisfies the contract', () => {
      const originalMock = process.env.MOCK_ABACATEPAY;
      beforeEach(() => {
        process.env.MOCK_ABACATEPAY = '1';
      });
      afterEach(() => {
        if (originalMock === undefined) delete process.env.MOCK_ABACATEPAY;
        else process.env.MOCK_ABACATEPAY = originalMock;
      });

      it('createPixCharge / checkCharge / simulatePayment', async () => {
        expect(pixChargeSchema.safeParse(await AbacatePayService.createPixCharge({ amount: 1, externalId: 'o' })).success).toBe(true);
        expect(chargeStatusSchema.safeParse(await AbacatePayService.checkCharge('mock_1')).success).toBe(true);
        expect(chargeStatusSchema.safeParse(await AbacatePayService.simulatePayment('mock_1')).success).toBe(true);
      });
    });
  });

  describe('charge devMode must match the environment tier', () => {
    const originalAppEnv = process.env.APP_ENV;

    afterEach(() => {
      process.env.APP_ENV = originalAppEnv;
    });

    function respondWithCharge(devMode: boolean) {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          error: null,
          data: { id: 'pix_1', status: 'PENDING', brCode: 'code', brCodeBase64: 'data:...', expiresAt: '2026-01-01', devMode },
        }),
      });
    }

    it.each(['dev', 'test', 'staging'])('refuses a live charge with APP_ENV=%s, naming the key', async (tier) => {
      process.env.APP_ENV = tier;
      respondWithCharge(false);

      const attempt = AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' });

      await expect(attempt).rejects.toThrow(InfrastructureError);
      await expect(attempt).rejects.toThrow(/ABACATEPAY_API_KEY/);
    });

    it('refuses a dev-mode charge in production, naming the key', async () => {
      process.env.APP_ENV = 'production';
      respondWithCharge(true);

      const attempt = AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' });

      await expect(attempt).rejects.toThrow(InfrastructureError);
      await expect(attempt).rejects.toThrow(/ABACATEPAY_API_KEY/);
    });

    it.each([
      ['staging', true],
      ['production', false],
    ])('accepts a matching charge with APP_ENV=%s (devMode=%s)', async (tier, devMode) => {
      process.env.APP_ENV = tier;
      respondWithCharge(devMode);

      const charge = await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1' });

      expect(charge.devMode).toBe(devMode);
    });
  });

  describe('MOCK_ABACATEPAY', () => {
    const originalMock = process.env.MOCK_ABACATEPAY;

    beforeEach(() => {
      process.env.MOCK_ABACATEPAY = '1';
    });

    afterEach(() => {
      if (originalMock === undefined) delete process.env.MOCK_ABACATEPAY;
      else process.env.MOCK_ABACATEPAY = originalMock;
    });

    it('creates a canned charge with no network call, honoring expiresIn', async () => {
      const before = Date.now();
      const charge = await AbacatePayService.createPixCharge({ amount: 1000, externalId: 'order-1', expiresIn: 30 });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(charge.status).toBe('PENDING');
      expect(charge.devMode).toBe(true);
      const expiresInMs = new Date(charge.expiresAt).getTime() - before;
      expect(expiresInMs).toBeGreaterThan(29_000);
      expect(expiresInMs).toBeLessThanOrEqual(31_000);
    });

    beforeEach(() => {
      mockRedisStore.clear();
    });

    it('reports an unpaid canned charge as PENDING with no network call', async () => {
      const status = await AbacatePayService.checkCharge('mock_1');
      expect(global.fetch).not.toHaveBeenCalled();
      expect(status).toMatchObject({ id: 'mock_1', status: 'PENDING' });
    });

    it('reports a simulated payment as PAID with no network call', async () => {
      const status = await AbacatePayService.simulatePayment('mock_1');
      expect(global.fetch).not.toHaveBeenCalled();
      expect(status.status).toBe('PAID');
    });

    it('remembers a simulated payment, so a later checkCharge reads PAID', async () => {
      await AbacatePayService.simulatePayment('mock_1');
      await expect(AbacatePayService.checkCharge('mock_1')).resolves.toMatchObject({ id: 'mock_1', status: 'PAID' });
      await expect(AbacatePayService.checkCharge('mock_2')).resolves.toMatchObject({ status: 'PENDING' });
    });

    it('reads a charge marked paid by a test through markMockChargePaid as PAID', async () => {
      await markMockChargePaid('mock_3');
      await expect(AbacatePayService.checkCharge('mock_3')).resolves.toMatchObject({ status: 'PAID' });
    });
  });
});
