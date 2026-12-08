/**
 * brand-voice "Customer-facing emails contain no banned phrase": renders every transactional
 * email through its real sender (transport and data mocked) and checks the subject and the
 * visible text against src/lib/brandVoice/bannedPhrases.ts. A new list entry is checked here
 * with no other change.
 */
import { findBannedPhrases } from '@/lib/brandVoice/findBannedPhrases';

function ormChain(result: unknown) {
  const chain: Record<string, jest.Mock> = {};
  chain.include = jest.fn().mockReturnValue(chain);
  chain.first = jest.fn().mockResolvedValue(result);
  chain.all = jest.fn().mockResolvedValue(result);
  return chain;
}

const mockDb = {
  orm: {
    public: {
      Order: { where: jest.fn() },
      Shipment: { where: jest.fn() },
      FiscalDocument: { where: jest.fn() },
    },
  },
};
jest.mock('@/prisma/db', () => ({ db: mockDb }));

jest.mock('@/services/config/store-config.service', () => ({
  get: async () => ({
    cnpj: '00.000.000/0001-00',
    razaoSocial: 'Essência Cósmica LTDA',
    instagramUrl: 'https://instagram.com/essenciacosmica',
    whatsappUrl: 'https://wa.me/5511999999999',
    tiktokUrl: null,
    contactEmail: 'contato@lojaessenciacosmica.com.br',
    adminNotificationEmail: 'admin@lojaessenciacosmica.com.br',
  }),
}));

jest.mock('@/services/storage/s3.service', () => ({
  S3Service: { getSignedUrl: async () => 'https://files.example.com/danfe.pdf' },
}));

import * as emailService from '@/services/email.service';
import * as orderNotifications from '@/services/notifications/order-notification.service';
import { sendOTPEmail, sendGoogleAccountNoticeEmail, sendExistingAccountNoticeEmail, sendEmailChangedNoticeEmail, sendPasswordAccountGoogleAttemptNoticeEmail, sendAdminStorefrontAttemptAlertEmail } from '@/services/email.service';
import {
  sendOrderConfirmedEmail,
  sendCancelledEmail,
  sendShippedEmail,
  sendDeliveredEmail,
  sendNfeAuthorizedEmail,
  sendAdminOrderConfirmedEmail,
  sendAdminOrderShippedEmail,
  sendAdminOrderDeliveredEmail,
  sendAdminPaymentOnCancelledOrderEmail,
} from '@/services/notifications/order-notification.service';

const ORDER = {
  id: 'order-1',
  subtotal: '199.90',
  shipping: '20.00',
  discount: '0.00',
  total: '219.90',
  user: { id: 'user-1', name: 'Ana Souza', email: 'ana@example.com' },
  orderItems: [
    {
      id: 'item-1',
      quantity: 1,
      price: '199.90',
      product: { id: 'product-1', name: 'Blend Essência' },
      batch: { id: 'batch-1', status: 'ACTIVE' },
    },
  ],
  shippingAddress: {
    recipientName: 'Ana Souza',
    cep: '01310-100',
    street: 'Avenida Paulista',
    number: '1000',
    complement: null,
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
};

const FISCAL_DOCUMENT = {
  id: 'fd-1',
  orderId: 'order-1',
  status: 'AUTHORIZED',
  supersededById: null,
  danfeS3Key: 'nfe/danfe.pdf',
  danfeUrl: null,
  createdAt: '2026-10-14T12:00:00Z',
};

const EMAILS: Array<[string, () => Promise<unknown>]> = [
  ['código de acesso: criação de conta', () => sendOTPEmail('ana@example.com', '123456', 'register')],
  ['código de acesso: redefinição de senha', () => sendOTPEmail('ana@example.com', '123456', 'password-reset')],
  ['código de acesso: login administrativo', () => sendOTPEmail('admin@example.com', '123456', 'admin-mfa')],
  ['código de acesso: novo e-mail', () => sendOTPEmail('nova@example.com', '123456', 'email-change')],
  ['aviso: conta vinculada ao Google', () => sendGoogleAccountNoticeEmail('ana@example.com')],
  ['aviso: conta já existente', () => sendExistingAccountNoticeEmail('ana@example.com')],
  ['aviso: conta com senha, tentativa pelo Google', () => sendPasswordAccountGoogleAttemptNoticeEmail('ana@example.com')],
  ['alerta: tentativa na loja com e-mail de admin', () => sendAdminStorefrontAttemptAlertEmail('admin@example.com', 'senha')],
  ['aviso: e-mail da conta alterado', () => sendEmailChangedNoticeEmail('ana@example.com', 'nova@example.com')],
  ['pedido confirmado', () => sendOrderConfirmedEmail('order-1')],
  ['pedido cancelado', () => sendCancelledEmail('order-1', 'Pagamento recusado pelo banco.')],
  ['pedido enviado', () => sendShippedEmail('order-1')],
  ['pedido entregue', () => sendDeliveredEmail('order-1')],
  ['nota fiscal disponível', () => sendNfeAuthorizedEmail('order-1')],
  ['admin: pagamento confirmado', () => sendAdminOrderConfirmedEmail('order-1')],
  ['admin: pedido enviado', () => sendAdminOrderShippedEmail('order-1')],
  ['admin: pedido entregue', () => sendAdminOrderDeliveredEmail('order-1')],
  ['admin: pagamento em pedido cancelado', () => sendAdminPaymentOnCancelledOrderEmail('order-1')],
];

/** Every sender exercised by EMAILS above (OTP covers four purposes through one sender). */
const COVERED_SENDERS = [
  'sendOTPEmail',
  'sendGoogleAccountNoticeEmail',
  'sendExistingAccountNoticeEmail',
  'sendEmailChangedNoticeEmail',
  'sendPasswordAccountGoogleAttemptNoticeEmail',
  'sendAdminStorefrontAttemptAlertEmail',
  'sendOrderConfirmedEmail',
  'sendCancelledEmail',
  'sendShippedEmail',
  'sendDeliveredEmail',
  'sendNfeAuthorizedEmail',
  'sendAdminOrderConfirmedEmail',
  'sendAdminOrderShippedEmail',
  'sendAdminOrderDeliveredEmail',
  'sendAdminPaymentOnCancelledOrderEmail',
];

/** The text a reader sees: no comments, styles, tags or entities. */
function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&times;/g, '×')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const originalFetch = global.fetch;
const originalBrevoKey = process.env.BREVO_API_KEY;
const originalMockOtp = process.env.MOCK_OTP;

describe('transactional email copy follows the brand voice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.MOCK_OTP;
    process.env.BREVO_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ messageId: 'msg-1' }) });
    mockDb.orm.public.Order.where.mockReturnValue(ormChain(ORDER));
    mockDb.orm.public.Shipment.where.mockReturnValue(ormChain({ trackingCode: 'BR123456789' }));
    mockDb.orm.public.FiscalDocument.where.mockReturnValue(ormChain([FISCAL_DOCUMENT]));
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.BREVO_API_KEY = originalBrevoKey;
    process.env.MOCK_OTP = originalMockOtp;
  });

  it('covers all 14 transactional emails', () => {
    expect(EMAILS).toHaveLength(18);
  });

  it('covers every email sender the services export, so a new one cannot skip the check', () => {
    const exported = [
      ...Object.entries(emailService),
      ...Object.entries(orderNotifications),
    ].filter(([name, value]) => /^send\w*Email$/.test(name) && typeof value === 'function').map(([name]) => name);
    expect(new Set(exported)).toEqual(new Set(COVERED_SENDERS));
  });

  it('pre-sale wording has no banned phrase', async () => {
    mockDb.orm.public.Order.where.mockReturnValue(ormChain({
      ...ORDER,
      orderItems: [
        { ...ORDER.orderItems[0], batch: { id: 'b1', status: 'PRE_SALE' } },
        { ...ORDER.orderItems[0], id: 'item-2', batch: { id: 'b2', status: 'PRE_SALE' } },
      ],
    }));
    await sendOrderConfirmedEmail('order-1');
    const { htmlContent } = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body) as { htmlContent: string };
    expect(htmlContent).toContain('pré-venda');
    expect(findBannedPhrases(visibleText(htmlContent)).map((entry) => entry.phrase)).toEqual([]);
  });

  /** docs/brand-voice.md §7: at most one emoji, from the brand set; none where the tone table says "nenhuma". */
  const BRAND_EMOJI = ['🌙', '✨', '🌿', '🔮', '🕯️', '🪄'];
  const NO_EMOJI = new Set([
    'código de acesso: criação de conta',
    'código de acesso: redefinição de senha',
    'código de acesso: login administrativo',
    'código de acesso: novo e-mail',
    'aviso: conta já existente',
    'aviso: e-mail da conta alterado',
    'pedido cancelado',
    'admin: pagamento confirmado',
    'admin: pedido enviado',
    'admin: pedido entregue',
  ]);

  it.each(EMAILS)('%s follows the subject emoji rule', async (name, send) => {
    await send();
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    const { subject } = JSON.parse(init.body) as { subject: string };

    const emoji = subject.match(/\p{Extended_Pictographic}\uFE0F?/gu) ?? [];
    if (NO_EMOJI.has(name)) {
      expect({ email: name, emoji }).toEqual({ email: name, emoji: [] });
    } else {
      expect(emoji.length).toBeLessThanOrEqual(1);
      for (const e of emoji) expect(BRAND_EMOJI).toContain(e);
      const [first] = emoji;
      if (first) expect(subject.endsWith(first)).toBe(true);
    }
  });

  it.each(EMAILS)('%s has no banned phrase in its subject or text', async (name, send) => {
    await send();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    const { subject, htmlContent } = JSON.parse(init.body) as { subject: string; htmlContent: string };

    const banned = findBannedPhrases(`${subject}\n${visibleText(htmlContent)}`).map((entry) => entry.phrase);
    expect({ email: name, banned }).toEqual({ email: name, banned: [] });
  });

  it.each(EMAILS)('%s pads its inbox preview and keeps the subtitle distinct from heading and body', async (_name, send) => {
    await send();
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    const { htmlContent } = JSON.parse(init.body) as { htmlContent: string };

    const rawPreview = /<div style="display:none[^>]*>([\s\S]*?)<\/div>/.exec(htmlContent)?.[1] ?? '';
    const paddingUnit = '&#847;&#8204;&#160;';
    const padIndex = rawPreview.indexOf(paddingUnit);
    expect(padIndex).toBeGreaterThan(0);
    expect(rawPreview.slice(padIndex).split(paddingUnit).length - 1).toBeGreaterThanOrEqual(80);

    const subtitle = rawPreview.slice(0, padIndex).trim();
    const heading = /<title>([^<]*)<\/title>/.exec(htmlContent)?.[1]?.trim() ?? '';
    const bodyWithoutPreview = visibleText(
      htmlContent.replace(/<div style="display:none[^>]*>[\s\S]*?<\/div>/, ''),
    ).toLowerCase();

    expect(subtitle.length).toBeGreaterThan(0);
    expect(subtitle.toLowerCase()).not.toContain(heading.toLowerCase());
    expect(bodyWithoutPreview).not.toContain(subtitle.toLowerCase());
  });
});
