/**
 * `fix-webhook-ignore-logging` — every refused or ignored delivery leaves exactly one warning line that
 * names the path (never its query), the status and a fixed reason, and nothing of the request: not the
 * body, a header, the secret, the signature or personal data. Statuses and bodies stay as they were.
 */

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers: Headers;
    constructor(body?: unknown, init?: { status?: number; headers?: Headers }) {
      this.status = init?.status ?? 200;
      this.body = body;
      this.headers = new Headers(init?.headers);
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

const mockConfirmFromWebhook = jest.fn();
jest.mock('@/services/payments/payment-confirmation.service', () => ({
  PaymentConfirmationService: { confirmFromWebhook: (...args: unknown[]) => mockConfirmFromWebhook(...args) },
}));

const mockOnPaymentApproved = jest.fn();
jest.mock('@/services/orders/fulfilmentOrchestrator', () => ({
  FulfilmentOrchestrator: { onPaymentApproved: (...args: unknown[]) => mockOnPaymentApproved(...args) },
}));

const mockWebhookClaim = jest.fn();
const mockWebhookRelease = jest.fn();
const mockWebhookMarkProcessed = jest.fn();
jest.mock('@/services/payments/webhook-event.service', () => ({
  WebhookEventService: {
    claim: (...args: unknown[]) => mockWebhookClaim(...args),
    release: (...args: unknown[]) => mockWebhookRelease(...args),
    markProcessed: (...args: unknown[]) => mockWebhookMarkProcessed(...args),
  },
}));

import type { NextRequest } from 'next/server';
import { POST } from './route';
import { resetRefusedCallThrottleForTests } from '@/lib/apiHandler';
import { ConflictError, ExternalServiceError, NotFoundError, toClientError } from '@/lib/errors';
import { abacatePaySignature } from '@/services/payments/abacatepay-webhook-signature';

const SECRET = 'unit-test-webhook-secret';
const WRONG_SECRET = 'WRONG_SECRET_VALUE_77';
const QUERY_SECRET = 'QUERY_SECRET_VALUE_55';
const MARKER = 'PAYLOAD_MARKER_9f3a';
const FAKE_CPF = '529.982.247-25';
const FAKE_EMAIL = 'ana.fake@example.com';
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlLWZha2U';
const BAD_SIGNATURE = 'BAD_SIGNATURE_VALUE_31';
const PATH = '/api/webhooks/payment-confirmation';

const personal = { email: FAKE_EMAIL, taxId: FAKE_CPF, token: FAKE_JWT, marker: MARKER };

type Res = { status: number; body: Record<string, unknown> };

function makeRequest(rawBody: string, headers: Record<string, string>): NextRequest {
  return {
    method: 'POST',
    url: `http://localhost:3000${PATH}?webhookSecret=${QUERY_SECRET}`,
    headers: new Headers(headers),
    text: async () => rawBody,
  } as unknown as NextRequest;
}

function signedRequest(payload: unknown): NextRequest {
  const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return makeRequest(rawBody, {
    'x-webhook-secret': SECRET,
    'x-webhook-signature': abacatePaySignature(rawBody),
    authorization: `Bearer ${FAKE_JWT}`,
  });
}

async function post(req: NextRequest): Promise<Res> {
  return (await POST(req, { params: Promise.resolve({}) })) as unknown as Res;
}

function warnLines(spy: jest.SpyInstance): string[] {
  return spy.mock.calls.map((call) => call.map(String).join(' '));
}

function expectNothingPrivate(lines: string[]): void {
  const text = lines.join('\n');
  for (const value of [SECRET, WRONG_SECRET, QUERY_SECRET, MARKER, FAKE_CPF, FAKE_EMAIL, FAKE_JWT, BAD_SIGNATURE, 'webhookSecret']) {
    expect(text).not.toContain(value);
  }
  expect(text).not.toContain('?');
}

describe('POST /api/webhooks/payment-confirmation — reason-only log lines', () => {
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  const originalSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockConfirmFromWebhook.mockReset();
    mockOnPaymentApproved.mockReset();
    mockWebhookClaim.mockReset().mockResolvedValue({ status: 'claimed', id: 'claim-1', retried: false });
    mockWebhookRelease.mockReset().mockResolvedValue(undefined);
    mockWebhookMarkProcessed.mockReset().mockResolvedValue(undefined);
    resetRefusedCallThrottleForTests();
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
    if (originalSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
    else process.env.ABACATEPAY_WEBHOOK_SECRET = originalSecret;
  });

  it('a wrong secret: 401 as before, one line with path and status, never the secret, query or headers', async () => {
    const rawBody = JSON.stringify(personal);
    const res = await post(makeRequest(rawBody, { 'x-webhook-secret': WRONG_SECRET, 'x-webhook-signature': BAD_SIGNATURE }));

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Assinatura ausente ou inválida.', code: 'AUTHENTICATION_ERROR' });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(PATH);
    expect(lines[0]).toContain('401');
    expect(lines[0]).toContain('reason=secret-mismatch');
    expectNothingPrivate(lines);
    expect(mockConfirmFromWebhook).not.toHaveBeenCalled();
  });

  it('a wrong signature under the right secret: 401 as before, one line, no signature or body', async () => {
    const res = await post(
      makeRequest(JSON.stringify(personal), { 'x-webhook-secret': SECRET, 'x-webhook-signature': BAD_SIGNATURE }),
    );

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Assinatura ausente ou inválida.', code: 'AUTHENTICATION_ERROR' });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(PATH);
    expect(lines[0]).toContain('401');
    expect(lines[0]).toContain('reason=signature-mismatch');
    expectNothingPrivate(lines);
  });

  it('bad JSON: 400 as before, one line with reason bad-json, no body value', async () => {
    const res = await post(signedRequest(`not json ${MARKER} ${FAKE_EMAIL} ${FAKE_CPF} ${FAKE_JWT}`));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'Corpo da requisição inválido.', code: 'VALIDATION_ERROR' });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(PATH);
    expect(lines[0]).toContain('400');
    expect(lines[0]).toContain('bad-json');
    expectNothingPrivate(lines);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('a body that fails the schema: 400 as before, one line with reason schema-mismatch, no body value', async () => {
    const res = await post(signedRequest({ id: 7, event: MARKER, data: 'x', ...personal }));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(PATH);
    expect(lines[0]).toContain('400');
    expect(lines[0]).toContain('schema-mismatch');
    expectNothingPrivate(lines);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('an unhandled event: 200 { ignored: true } as before, one line with reason event-not-handled, no payload', async () => {
    const res = await post(
      signedRequest({ id: 'evt_1', event: 'checkout.completed', data: { transparent: { externalId: MARKER } }, ...personal }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ignored: true });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(PATH);
    expect(lines[0]).toContain('200');
    expect(lines[0]).toContain('event-not-handled');
    expectNothingPrivate(lines);
    expect(mockConfirmFromWebhook).not.toHaveBeenCalled();
  });

  it.each([
    ['null', { transparent: { externalId: null } }],
    ['empty', { transparent: { externalId: '' } }],
    ['absent', { transparent: {} }],
    ['no transparent object', {}],
  ])('a confirming event with an %s externalId: 200 { ignored: true } as before, reason missing-external-id', async (_label, data) => {
    const res = await post(signedRequest({ id: 'evt_2', event: 'transparent.completed', data, ...personal }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ignored: true });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('missing-external-id');
    expect(lines[0]).not.toContain('event-not-handled');
    expectNothingPrivate(lines);
    expect(mockConfirmFromWebhook).not.toHaveBeenCalled();
  });

  it('an unhandled event that also lacks an externalId keeps the existing precedence: event-not-handled only', async () => {
    const res = await post(signedRequest({ id: 'evt_3', event: 'checkout.completed', data: {} }));

    expect(res.body).toEqual({ ignored: true });
    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('event-not-handled');
    expect(lines[0]).not.toContain('missing-external-id');
  });

  it('every line has the same shape whatever the payload carries (no payload echo)', async () => {
    await post(signedRequest({ id: 'evt_4', event: 'checkout.completed', data: {} }));
    await post(signedRequest({ id: 'evt_5', event: 'checkout.completed', data: { transparent: { externalId: MARKER } }, ...personal }));

    const lines = warnLines(warnSpy);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(lines[0]);
  });

  it('a valid confirmation writes no warning, and the response is the order as before', async () => {
    mockConfirmFromWebhook.mockResolvedValue({ order: { id: 'order-1' }, changed: true });

    const res = await post(signedRequest({ id: 'evt_6', event: 'transparent.completed', data: { transparent: { externalId: 'order-1' } } }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { id: 'order-1' }, changed: true });
    expect(mockConfirmFromWebhook).toHaveBeenCalledWith('order-1');
    expect(mockOnPaymentApproved).toHaveBeenCalledWith('order-1');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  describe('a completed event the service refuses (fix-webhook-ignore-logging)', () => {
    const confirming = () =>
      signedRequest({ id: 'evt_9', event: 'transparent.completed', data: { transparent: { externalId: `order_${MARKER}` } }, ...personal });

    const refusals: Array<[string, number, () => Error]> = [
      ['order-not-found', 404, () => new NotFoundError('Pedido não encontrado.')],
      [
        'order-without-pix-charge',
        409,
        () => new ConflictError('Este pedido não tem uma cobrança PIX para confirmar.', 'ORDER_WITHOUT_PIX_CHARGE'),
      ],
      [
        'payment-not-confirmed',
        409,
        () => new ConflictError('A AbacatePay não confirma o pagamento deste pedido.', 'PAYMENT_NOT_CONFIRMED'),
      ],
    ];

    it.each(refusals)('%s: the same %i response as before, one line with the fixed reason, no order id or payload', async (reason, status, makeError) => {
      mockConfirmFromWebhook.mockRejectedValue(makeError());

      const res = await post(confirming());

      expect(res.status).toBe(status);
      expect(res.body).toEqual(toClientError(makeError()).body);
      const lines = warnLines(warnSpy);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(PATH);
      expect(lines[0]).toContain(String(status));
      expect(lines[0]).toContain(`reason=${reason}`);
      expectNothingPrivate(lines);
      expect(lines[0]).not.toContain(`order_${MARKER}`);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(mockOnPaymentApproved).not.toHaveBeenCalled();
    });

    it('any other conflict is rethrown unchanged with no extra line', async () => {
      mockConfirmFromWebhook.mockRejectedValue(new ConflictError('Outro conflito.', 'SOMETHING_ELSE'));

      const res = await post(confirming());

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'SOMETHING_ELSE' });
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('a provider failure (5xx) is rethrown unchanged and the route adds no warning of its own', async () => {
      mockConfirmFromWebhook.mockRejectedValue(new ExternalServiceError('AbacatePay fora do ar'));

      const res = await post(confirming());

      expect(res.status).toBe(502);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
    });

    it('a log that throws never changes the refusal response', async () => {
      mockConfirmFromWebhook.mockRejectedValue(new NotFoundError('Pedido não encontrado.'));
      warnSpy.mockImplementation(() => {
        throw new Error('stdout closed');
      });

      const res = await post(confirming());

      expect(res.status).toBe(404);
      expect(res.body).toEqual(toClientError(new NotFoundError('Pedido não encontrado.')).body);
    });
  });

  it('a duplicate delivery is logged once per delivery and changes nothing else', async () => {
    const payload = { id: 'evt_7', event: 'checkout.completed', data: {} };
    const first = await post(signedRequest(payload));
    const second = await post(signedRequest(payload));

    expect(second).toEqual(first);
    expect(warnLines(warnSpy)).toHaveLength(2);
  });

  it('a log that throws never changes the response', async () => {
    warnSpy.mockImplementation(() => {
      throw new Error('stdout closed');
    });

    const ignored = await post(signedRequest({ id: 'evt_8', event: 'checkout.completed', data: {} }));
    const badJson = await post(signedRequest('not json'));

    expect(ignored.status).toBe(200);
    expect(ignored.body).toEqual({ ignored: true });
    expect(badJson.status).toBe(400);
    expect(badJson.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
