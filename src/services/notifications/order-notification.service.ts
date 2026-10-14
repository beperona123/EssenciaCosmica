import { db } from '@/prisma/db';
import { NotFoundError } from '@/lib/errors';
import { publicAppUrl } from '@/lib/env';
import { sendTransactionalEmail } from '@/services/email/sendTransactionalEmail';
import { escapeHtml } from '@/services/email/renderEmail';
import { EMAIL_COLORS } from '@/services/email/brandColors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { S3Service } from '@/services/storage/s3.service';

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

/** Displayed order-id format everywhere it's shown to a person — never used on a URL segment (a leading `#` there would be a fragment, not part of the path). */
function formatOrderId(id: string): string {
  return `#${id}`;
}

/** First given name, for a personal greeting rather than a full legal name. */
function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0];
}

/**
 * Opening line of every buyer order email (docs/brand-voice.md §8): "merry meet" in Portuguese,
 * except bad news, which opens directly.
 */
function greeting(fullName: string, kind: 'default' | 'bad-news' = 'default'): string {
  const name = escapeHtml(firstName(fullName));
  return kind === 'bad-news'
    ? `<p>${name}, infelizmente temos uma má notícia.</p>`
    : `<p>Feliz encontro, ${name}.</p>`;
}

/** Product name for display, with the same fallback the item list uses. */
function productName(item: Record<string, unknown>): string {
  return ((item.product as Record<string, unknown> | null | undefined)?.name as string | undefined) ?? 'Produto';
}

/** Tells the buyer which items wait for their batch to launch; empty when none do. */
function preSaleNotice(unlaunched: Array<Record<string, unknown>>): string {
  if (unlaunched.length === 0) return '';
  const names = unlaunched.map((item) => escapeHtml(productName(item))).join(', ');
  const sentence = unlaunched.length === 1
    ? 'Este item está em pré-venda e será enviado quando for lançado'
    : 'Estes itens estão em pré-venda e serão enviados quando forem lançados';
  return `<p>${sentence}: <strong>${names}</strong>.</p>`;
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

  const link = `${publicAppUrl()}/perfil/pedidos/${order.id}`;
  const contentHtml = `
    ${greeting(user.name as string)}
    <p>Recebemos o seu pagamento, e o pedido <strong>${formatOrderId(order.id as string)}</strong> já está sendo preparado. Embalamos tudo à mão, com carinho.</p>
    ${preSaleNotice(unlaunched)}
    <p>Enquanto ele não chega, pense na intenção que você quer levar para o seu primeiro ritual.</p>
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${buildOrderSummaryHtml(order)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Seu pedido foi confirmado 🌙', 'Pedido confirmado', contentHtml);
}

/** Sends the buyer a cancellation email — see spec "Cancelled email". */
export async function sendCancelledEmail(orderId: string, reason: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${publicAppUrl()}/perfil/pedidos/${order.id}`;

  const contentHtml = `
    ${greeting(user.name as string, 'bad-news')}
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> foi cancelado.</p>
    <p>Motivo: ${escapeHtml(reason)}</p>
    <p>Se tiver qualquer dúvida, fale com a gente pelos canais abaixo. Quando quiser voltar, estaremos aqui.</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Seu pedido foi cancelado', 'Pedido cancelado', contentHtml);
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

  const link = `${publicAppUrl()}/perfil/pedidos/${order.id}`;
  const contentHtml = `
    ${greeting(user.name as string)}
    <p>A nota fiscal do pedido <strong>${formatOrderId(order.id as string)}</strong> está disponível.</p>
    ${danfeUrl ? `<p><a href="${danfeUrl}">Ver nota fiscal</a></p>` : ''}
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'A nota fiscal do seu pedido está disponível', 'Nota fiscal disponível', contentHtml);
}

/** Sends the buyer a shipped email with the tracking code — links to the order-detail page, not the carrier's raw tracking URL. */
export async function sendShippedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
  const address = order.shippingAddress as Record<string, unknown> | null | undefined;
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();

  const link = `${publicAppUrl()}/perfil/pedidos/${order.id}`;
  const contentHtml = `
    ${greeting(user.name as string)}
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> saiu daqui e está a caminho.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${escapeHtml(shipment.trackingCode)}</strong></p>` : ''}
    <p>Enquanto ele viaja, escolha um canto tranquilo da casa para o seu ritual.</p>
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p><a href="${link}">Acompanhar entrega</a></p>
  `;

  await sendEmail(user.email as string, 'Seu pedido está a caminho 🌿', 'Pedido enviado', contentHtml);
}

/** Sends the buyer a plain delivery confirmation. */
export async function sendDeliveredEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${publicAppUrl()}/perfil/pedidos/${order.id}`;

  const contentHtml = `
    ${greeting(user.name as string)}
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> chegou.</p>
    ${sectionHeading('Para o primeiro ritual')}
    <p>Escolha um momento calmo e pense no que você quer chamar para perto. Use o blend como indica o rótulo e respire fundo três vezes. A matéria vem da natureza; a intenção é sua.</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Seu pedido chegou ✨', 'Pedido entregue', contentHtml);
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
  const link = `${publicAppUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>Pagamento confirmado para o pedido <strong>${formatOrderId(order.id as string)}</strong>.</p>
    <p>Cliente: ${user.name} (${user.email})</p>
    <p>Total: R$ ${order.total}</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pagamento confirmado no pedido ${formatOrderId(order.id as string)}`, 'Pagamento confirmado', contentHtml);
}

/** Sends the store admin a shipped notification — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderShippedEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
  const link = `${publicAppUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> foi enviado.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${escapeHtml(shipment.trackingCode)}</strong></p>` : ''}
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido ${formatOrderId(order.id as string)} enviado`, 'Pedido enviado', contentHtml);
}

/** Sends the store admin a delivered notification (the parcel arrived at its destination) — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderDeliveredEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const link = `${publicAppUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${formatOrderId(order.id as string)}</strong> foi entregue ao destino.</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido ${formatOrderId(order.id as string)} entregue`, 'Pedido entregue', contentHtml);
}

/** Every order email goes through the shared transactional sender (images, footer, transport). */
async function sendEmail(to: string, subject: string, title: string, contentHtml: string): Promise<void> {
  await sendTransactionalEmail({
    to,
    subject,
    template: 'generic',
    vars: { title, previewText: title, content: contentHtml },
    raw: ['content'],
  });
}
