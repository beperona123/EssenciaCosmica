import { ExternalServiceError, InfrastructureError, ValidationError } from '@/lib/errors';
import { AbacatePayService } from './abacatepay.service';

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

    it('always reports a canned charge as PENDING with no network call', async () => {
      const status = await AbacatePayService.checkCharge('mock_1');
      expect(global.fetch).not.toHaveBeenCalled();
      expect(status.status).toBe('PENDING');
    });

    it('reports a simulated payment as PAID with no network call', async () => {
      const status = await AbacatePayService.simulatePayment('mock_1');
      expect(global.fetch).not.toHaveBeenCalled();
      expect(status.status).toBe('PAID');
    });
  });
});
