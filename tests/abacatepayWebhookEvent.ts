import crypto from 'crypto';
import { markMockChargePaid } from '../src/services/payments/abacatepay.mock';
import { abacatePaySignature } from '../src/services/payments/abacatepay-webhook-signature';

/** `page.request.post` arguments delivering a `transparent.completed` for `orderId` as AbacatePay would. */
export function abacatePayWebhookPost(orderId: string, secret: string) {
  const request = abacatePayWebhookRequest(abacatePayWebhookEvent(orderId), secret);
  return [
    `/api/webhooks/payment-confirmation${request.query}`,
    { headers: request.headers, data: request.rawBody },
  ] as const;
}

/**
 * A webhook request as AbacatePay sends it (abacatepay-webhook-signature-verification D4):
 * - the serialized body;
 * - `X-Webhook-Secret` carrying the secret;
 * - `X-Webhook-Signature` over the exact body, computed with the published key;
 * - the `?webhookSecret=` copy AbacatePay appends to every URL, which the route must ignore.
 */
export function abacatePayWebhookRequest(body: unknown, secret: string) {
  const rawBody = JSON.stringify(body);
  return {
    rawBody,
    query: `?webhookSecret=${encodeURIComponent(secret)}`,
    headers: {
      'content-type': 'application/json',
      'x-webhook-secret': secret,
      'x-webhook-signature': abacatePaySignature(rawBody),
    },
  };
}

/** The PIX charge id seeded on a test order, `mock_<order id>`, so a test can mark it paid. */
export function mockChargeIdFor(orderId: string): string {
  return `mock_${orderId}`;
}

/**
 * Marks the order's seeded charge paid in the AbacatePay mock, as "Simular
 * pagamento" does, so the webhook's payment lookup (abacatepay-webhook-signature-
 * verification D5) reads PAID.
 */
export function payMockCharge(orderId: string): Promise<void> {
  return markMockChargePaid(mockChargeIdFor(orderId));
}

/**
 * An AbacatePay webhook body in the shape AbacatePay's servers really send
 * (`apiVersion: 2`), captured from a dev-mode `transparent.completed` delivery
 * through `npm run dev:webhooks` on 2026-10-06. The order id is at
 * `data.transparent.externalId`. Every test that "delivers" a payment webhook
 * builds its body here, so fixtures can't drift from the real payload again.
 */
export function abacatePayWebhookEvent(orderId: string, event = 'transparent.completed') {
  const now = new Date().toISOString();
  return {
    id: `log_${crypto.randomUUID()}`,
    event,
    apiVersion: 2,
    devMode: true,
    data: {
      transparent: {
        id: `pix_char_${crypto.randomUUID()}`,
        externalId: orderId,
        amount: 23509,
        paidAmount: null,
        platformFee: 80,
        status: 'PAID',
        items: [],
        methods: [],
        frequency: 'ONE_TIME',
        coupons: [],
        devMode: true,
        customerId: null,
        createdAt: now,
        updatedAt: now,
        receiptUrl: null,
        metadata: {},
      },
      customer: { id: '', name: null, email: null, taxId: null },
      payerInformation: {
        method: 'PIX',
        utms: { source: null, medium: null, campaign: null, term: null, content: null },
        PIX: { name: null, taxId: null, isSameAsCustomer: true },
      },
    },
  };
}
