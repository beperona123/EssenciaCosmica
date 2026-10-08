import crypto from 'crypto';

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
