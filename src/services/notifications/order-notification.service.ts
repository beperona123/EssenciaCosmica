import { db } from '@/prisma/db';
import { NotFoundError } from '@/lib/errors';
import { LAYOUT_GENERIC_HTML } from '@/services/email/templates/compiled/layout-generic.template';
import { renderTemplate } from '@/services/email/renderEmail';
import { sendBrevoEmail } from '@/services/email/brevoSender';
import type { CardSize } from '@/services/email/cardSizes';
import { EMAIL_COLORS } from '@/services/email/brandColors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { S3Service } from '@/services/storage/s3.service';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const brl = (n: number): string =>
  Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** A restrained section label inside the card — same body-text color family as the rest of the content, distinguished only by the starlight tint and a bit more weight. No eyebrow/all-caps treatment. */
export function sectionHeading(label: string): string {
  return `<p style="margin:20px 0 8px;font-size:14px;line-height:20px;font-weight:700;color:${EMAIL_COLORS.starlight};">${escapeHtml(label)}</p>`;
}

/**
 * The order's line items as a minimal two-column table (name, qty × unit price) —
 * mirrors what the order page (`src/features/profile/components/OrderDetailsSection.tsx`)
 * shows on the order-status page, rebuilt as inline-styled HTML for email-client safety
 * (fully inline, not class-based — see brandColors.ts's doc comment for why).
 */
export function buildOrderItemsHtml(items: Array<Record<string, unknown>>): string {
  const rows = items
    .map((item, i) => {
      const product = item.product as Record<string, unknown> | null | undefined;
      const name = escapeHtml((product?.name as string | undefined) ?? 'Produto');
      const quantity = item.quantity as number;
      const price = Number(item.price);
      const borderBottom = i === items.length - 1 ? '' : `border-bottom:1px solid ${EMAIL_COLORS.outline};`;
      return `
        <tr>
          <td style="padding:7px 0;font-size:15px;line-height:21px;color:${EMAIL_COLORS.onSurface};text-align:left;${borderBottom}">${name}</td>
          <td style="padding:7px 0 7px 12px;font-size:15px;line-height:21px;color:${EMAIL_COLORS.onSurface};text-align:right;white-space:nowrap;${borderBottom}">${quantity}&times; ${brl(price)}</td>
        </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${rows}</table>`;
}

/** Subtotal/shipping/discount/total breakdown — mirrors the order page's totals block. Discount row only appears when there is one. */
export function buildOrderSummaryHtml(order: Record<string, unknown>): string {
  const subtotal = Number(order.subtotal);
  const shipping = Number(order.shipping);
  const discount = Number(order.discount);
  const total = Number(order.total);

  const row = (label: string, value: string, bold = false): string => `
    <tr>
      <td style="padding:3px 0;font-size:14px;line-height:20px;color:${bold ? EMAIL_COLORS.pureWhite : EMAIL_COLORS.onSurface};font-weight:${bold ? '700' : '400'};${bold ? `border-top:1px solid ${EMAIL_COLORS.outline};padding-top:9px;font-size:16px;` : ''}">${label}</td>
      <td style="padding:3px 0;font-size:14px;line-height:20px;color:${bold ? EMAIL_COLORS.pureWhite : EMAIL_COLORS.onSurface};font-weight:${bold ? '700' : '400'};text-align:right;${bold ? `border-top:1px solid ${EMAIL_COLORS.outline};padding-top:9px;font-size:16px;` : ''}">${value}</td>
    </tr>`;

  const rows = [
    row('Subtotal', brl(subtotal)),
    row('Frete', brl(shipping)),
    discount > 0 ? row('Desconto', `-${brl(discount)}`) : '',
    row('Total', brl(total), true),
  ].join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-top:4px;">${rows}</table>`;
}

/** Delivery address block — mirrors the `OrderShippingAddress` fields (see contract.prisma), not the buyer's saved `Address` book entries. */
export function buildAddressHtml(address: Record<string, unknown>): string {
  const line = (text: string): string =>
    `<p style="margin:0 0 3px;font-size:14px;line-height:21px;color:${EMAIL_COLORS.onSurface};">${escapeHtml(text)}</p>`;

  const street = `${address.street as string}, ${address.number as string}${address.complement ? ` - ${address.complement as string}` : ''}`;
  const cityLine = `${address.district as string} — ${address.city as string}/${address.state as string}`;

  return [
    line(address.recipientName as string),
    line(street),
    line(cityLine),
    line(`CEP ${address.cep as string}`),
  ].join('');
}

/**
 * Card-size selection for order emails that now carry a variable-length item list.
 * `itemCount` is the number of distinct `OrderItem` rows (one per SKU/batch line).
 * `hasSummary` distinguishes order-confirmed (items + price summary + delivery
 * address — the heaviest combination) from order-shipped (items + address only).
 *
 * The two variants get different cutovers into "xtall", not the same raw SKU count:
 * measured directly (scripts/measure-order-cards.ts, a throwaway Puppeteer harness —
 * renders the real compiled template with real content and compares the content
 * box's height against each PNG's rendered height), order-confirmed's summary+address
 * overhead means even a "tall" card comfortably fits at most ~4 items before
 * overflowing, while order-shipped's lighter content (no summary) holds up to 8 —
 * matching the >8 rule as originally suggested, but only for the variant it actually
 * fits.
 */
export function pickOrderCardSize(itemCount: number, hasSummary: boolean): CardSize {
  if (hasSummary) return itemCount > 4 ? 'xtall' : 'tall';
  if (itemCount > 8) return 'xtall';
  return itemCount <= 1 ? 'medium' : 'tall';
}

/**
 * The newest non-superseded, non-`CANCELLED` fiscal document for an order —
 * mirrors `FiscalService`'s own `pickActive` (`src/services/fiscal/fiscal.service.ts`).
 * Reimplemented locally rather than imported: `FiscalService.reconcile` is
 * this function's own caller (via `sendNfeReadyEmail`), so importing
 * `FiscalService` here would create a circular module dependency.
 */
function pickActiveFiscalDocument(
  docs: readonly Record<string, unknown>[],
): Record<string, unknown> | null {
  const candidates = docs.filter((d) => !d.supersededById && d.status !== 'CANCELLED');
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, d) =>
    new Date(d.createdAt as string).getTime() > new Date(latest.createdAt as string).getTime() ? d : latest,
  );
}

function baseUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}

/** Displayed order-id format everywhere it's shown to a person — never used on a URL segment (a leading `#` there would be a fragment, not part of the path). */
function formatOrderId(id: string): string {
  return `#${id}`;
}

/** First given name, for a personal greeting ("Saudações, Juliana") rather than a full legal name. */
function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0];
}

async function loadOrderWithUserAndItems(orderId: string) {
  const order = await db.orm.public.Order
    .where({ id: orderId })
    .include('user')
    .include('orderItems', (items) => items.include('product').include('batch'))
    .include('shippingAddress')
    .first();
  if (!order) throw new NotFoundError('Pedido não encontrado.');
  return order as Record<string, unknown>;
}

/** Signed URL for a stored object, falling back to a provider-hosted URL (or `null`) — same resolution the admin NF-e panel uses (`src/app/api/admin/orders/[id]/route.ts`). */
async function safeSignedUrl(key: string | null | undefined, fallback: string | null | undefined): Promise<string | null> {
  if (!key) return fallback ?? null;
  try {
    return await S3Service.getSignedUrl(key);
  } catch {
    return fallback ?? null;
  }
}

/**
 * Sends the buyer an order-confirmed email once `PAYMENT_APPROVED` — normal
 * variant, or a pre-sale variant naming any item whose linked `Batch` isn't
 * `ACTIVE` yet (see design D5: reads each `OrderItem.batch.status` directly,
 * not `resolveSellableBatch`).
 */
export async function sendOrderConfirmedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
  const address = order.shippingAddress as Record<string, unknown> | null | undefined;

  const unlaunched = items.filter((item) => (item.batch as Record<string, unknown> | null)?.status !== 'ACTIVE');

  const link = `${baseUrl()}/perfil/pedidos/${order.id}`;
  const greeting = `<p>Saudações, ${firstName(user.name as string)}.</p>`;
  const preSaleNotice = unlaunched.length > 0
    ? `<p>O(s) item(ns) a seguir está(ão) em pré-venda e seu envio só começará quando o produto for lançado: <strong>${unlaunched
        .map((item) => escapeHtml((item.product as Record<string, unknown> | null)?.name as string))
        .join(', ')}</strong>.</p>`
    : '';

  const contentHtml = `
    ${greeting}
    <p>Seu pedido <strong>${formatOrderId(order.id as string)}</strong> foi confirmado! Recebemos seu pagamento e seu pedido já está sendo preparado para envio.</p>
    ${preSaleNotice}
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${buildOrderSummaryHtml(order)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  const cardSize = pickOrderCardSize(items.length, true);
  await sendEmail(user.email as string, 'Pedido confirmado', 'Pedido Confirmado', contentHtml, cardSize);
}

/** Sends the buyer a cancellation email — see spec "Cancelled email". */
export async function sendCancelledEmail(orderId: string, reason: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${baseUrl()}/perfil/pedidos/${order.id}`;

  const contentHtml = `
    <p>Saudações, ${firstName(user.name as string)}.</p>
    <p>Seu pedido <strong>${formatOrderId(order.id as string)}</strong> foi cancelado.</p>
    <p>Motivo: ${reason}</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Pedido cancelado', 'Pedido Cancelado', contentHtml, 'small');
}

/**
 * Sends the buyer a "NF-e ready" email once the order's `FiscalDocument`
 * becomes `AUTHORIZED`, with a link to the DANFE resolved the same way the
 * admin NF-e panel resolves it (signed S3 URL, falling back to the stored
 * provider URL).
 */
export async function sendNfeReadyEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;

  const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
  const fiscalDocument = pickActiveFiscalDocument(docs as unknown as Record<string, unknown>[]);
  if (!fiscalDocument || fiscalDocument.status !== 'AUTHORIZED') {
    throw new NotFoundError('Documento fiscal autorizado não encontrado.');
  }
  const danfeUrl = await safeSignedUrl(
    fiscalDocument.danfeS3Key as string | null,
    fiscalDocument.danfeUrl as string | null,
  );

  const link = `${baseUrl()}/perfil/pedidos/${order.id}`;
  const contentHtml = `
    <p>Saudações, ${firstName(user.name as string)}.</p>
    <p>A nota fiscal do seu pedido <strong>${formatOrderId(order.id as string)}</strong> está disponível.</p>
    ${danfeUrl ? `<p><a href="${danfeUrl}">Ver Nota Fiscal</a></p>` : ''}
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Nota fiscal disponível', 'Nota Fiscal Disponível', contentHtml, 'small');
}

/** Sends the buyer a shipped email with the tracking code — links to the order-detail page, not the carrier's raw tracking URL. */
export async function sendShippedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
  const address = order.shippingAddress as Record<string, unknown> | null | undefined;
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();

  const link = `${baseUrl()}/perfil/pedidos/${order.id}`;
  const contentHtml = `
    <p>Saudações, ${firstName(user.name as string)}.</p>
    <p>Seu pedido <strong>${formatOrderId(order.id as string)}</strong> foi enviado!</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${shipment.trackingCode}</strong></p>` : ''}
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p><a href="${link}">Acompanhar Entrega</a></p>
  `;

  const cardSize = pickOrderCardSize(items.length, false);
  await sendEmail(user.email as string, 'Pedido enviado', 'Pedido Enviado', contentHtml, cardSize);
}

/** Sends the buyer a plain delivery confirmation. */
export async function sendDeliveredEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${baseUrl()}/perfil/pedidos/${order.id}`;

  const contentHtml = `
    <p>Saudações, ${firstName(user.name as string)}.</p>
    <p>Seu pedido <strong>${formatOrderId(order.id as string)}</strong> foi entregue!</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Pedido entregue', 'Pedido Entregue', contentHtml, 'small');
}

/**
 * Sends the store admin a payment-confirmed notification — see design D6/D7.
 * Skips silently (no send, no error) when `StoreConfig.adminNotificationEmail`
 * is unset.
 */
export async function sendAdminOrderConfirmedEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${baseUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>Pagamento confirmado para o pedido <strong>${formatOrderId(order.id as string)}</strong>.</p>
    <p>Cliente: ${user.name} (${user.email})</p>
    <p>Total: R$ ${order.total}</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pagamento confirmado — Pedido ${formatOrderId(order.id as string)}`, 'Pagamento Confirmado', contentHtml, 'medium');
}

/** Sends the store admin a shipped notification — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderShippedEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
  const link = `${baseUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> foi enviado.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${shipment.trackingCode}</strong></p>` : ''}
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido enviado — Pedido ${formatOrderId(order.id as string)}`, 'Pedido Enviado', contentHtml, 'small');
}

/** Sends the store admin a delivered notification (the parcel arrived at its destination) — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderDeliveredEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const link = `${baseUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> foi entregue ao destino.</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido entregue — Pedido ${formatOrderId(order.id as string)}`, 'Pedido Entregue', contentHtml, 'small');
}

/** Same Brevo call `email.service.ts` makes for every other transactional email in this project — see design D1. */
async function sendEmail(to: string, subject: string, title: string, contentHtml: string, cardSize: CardSize): Promise<void> {
  const htmlContent = renderTemplate(
    LAYOUT_GENERIC_HTML,
    {
      baseUrl: baseUrl(),
      cardSize,
      title,
      previewText: title,
      content: contentHtml,
    },
    { raw: ['content'] },
  );

  await sendBrevoEmail({ to, subject, htmlContent });
}
