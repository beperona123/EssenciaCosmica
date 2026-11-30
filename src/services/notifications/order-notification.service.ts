import { db } from '@/prisma/db';
import { NotFoundError } from '@/lib/errors';
import { publicAppUrl } from '@/lib/env';
import { sendTransactionalEmail } from '@/services/email/sendTransactionalEmail';
import { escapeHtml } from '@/services/email/renderEmail';
import { EMAIL_COLORS } from '@/services/email/brandColors';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { isBatchLaunched, type LaunchableBatch } from '@/services/orders/unlaunchedItem';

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
 * Reimplemented locally rather than imported, so this module stays free of
 * `FiscalService`'s provider/storage dependencies.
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

/** Inline-styled link for email-client safety (mail clients strip head styles and default unstyled `<a>` to low-contrast blue on `#721F93`). */
function cardLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="color:${EMAIL_COLORS.pureWhite};text-decoration:underline;">${escapeHtml(label)}</a>`;
}

function orderDetailUrl(orderId: string, scope: 'buyer' | 'admin'): string {
  const path = scope === 'admin' ? 'admin/orders' : 'perfil/pedidos';
  return `${publicAppUrl()}/${path}/${encodeURIComponent(orderId)}`;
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

/**
 * Sends the buyer an order-confirmed email once `PAYMENT_APPROVED` — normal
 * variant, or a pre-sale variant naming any item whose linked `Batch` has not
 * launched yet (`isBatchLaunched`: `ACTIVE`, or `SOLD_OUT` past its `launchDate`;
 * reads each `OrderItem.batch` directly, not `resolveSellableBatch`).
 */
export async function sendOrderConfirmedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
  const address = order.shippingAddress as Record<string, unknown> | null | undefined;

  const now = new Date();
  const unlaunched = items.filter((item) => !isBatchLaunched(item.batch as LaunchableBatch | null | undefined, now));

  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'buyer');
  const contentHtml = `
    ${greeting(user.name as string)}
    <p>Recebemos o seu pagamento, e o pedido <strong>${displayId}</strong> já está sendo preparado. Embalamos tudo à mão, com carinho.</p>
    ${preSaleNotice(unlaunched)}
    <p>Enquanto ele não chega, pense na intenção que você quer levar para o seu primeiro ritual.</p>
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${buildOrderSummaryHtml(order)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p>${cardLink(link, 'Ver detalhes do pedido')}</p>
  `;

  await sendEmail(user.email as string, `Pedido ${formatOrderId(id)} confirmado 🌙`, 'Pedido confirmado', contentHtml, 'Recebemos seu pagamento e já estamos preparando seu pedido.');
}

/** Sends the buyer a cancellation email — see spec "Cancelled email". */
export async function sendCancelledEmail(orderId: string, reason: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'buyer');

  const contentHtml = `
    ${greeting(user.name as string, 'bad-news')}
    <p>O pedido <strong>${displayId}</strong> foi cancelado.</p>
    <p>Motivo: ${escapeHtml(reason)}</p>
    <p>Se tiver qualquer dúvida, fale com a gente pelos canais abaixo. Quando quiser voltar, estaremos aqui.</p>
    <p>${cardLink(link, 'Ver detalhes do pedido')}</p>
  `;

  await sendEmail(user.email as string, `Pedido ${formatOrderId(id)} cancelado`, 'Pedido cancelado', contentHtml, 'Veja o motivo e o que acontece com o seu pagamento.');
}

/** Whether the order's active fiscal document is `AUTHORIZED`. */
async function hasAuthorizedNfe(orderId: string): Promise<boolean> {
  const docs = await db.orm.public.FiscalDocument.where({ orderId }).all();
  return pickActiveFiscalDocument(docs as unknown as Record<string, unknown>[])?.status === 'AUTHORIZED';
}

/**
 * Sends the buyer a shipped email with the tracking code and, when the
 * order's NF-e is authorized, a "Ver nota fiscal" link — the nota fiscal
 * travels with the shipment (`nfe-at-dispatch` D4). Both links go to the
 * order-detail page, never to the carrier's raw tracking URL or a signed
 * DANFE URL: a presigned link would expire in the inbox, while the page signs
 * a fresh one on every view.
 */
export async function sendShippedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const items = (order.orderItems ?? []) as Array<Record<string, unknown>>;
  const address = order.shippingAddress as Record<string, unknown> | null | undefined;
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
  const withNfe = await hasAuthorizedNfe(orderId);

  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'buyer');
  const contentHtml = `
    ${greeting(user.name as string)}
    <p>O pedido <strong>${displayId}</strong> saiu daqui e está a caminho.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${escapeHtml(shipment.trackingCode)}</strong></p>` : ''}
    ${withNfe ? `<p>A nota fiscal segue junto: ${cardLink(link, 'Ver nota fiscal')}</p>` : ''}
    <p>Enquanto ele viaja, escolha um canto tranquilo da casa para o seu ritual.</p>
    ${sectionHeading('Itens do pedido')}
    ${buildOrderItemsHtml(items)}
    ${address ? sectionHeading('Entrega') + buildAddressHtml(address) : ''}
    <p>${cardLink(link, 'Acompanhar entrega')}</p>
  `;

  await sendEmail(user.email as string, `Pedido ${formatOrderId(id)} está a caminho 🌿`, 'Pedido enviado', contentHtml, 'Acompanhe a entrega pelo código de rastreio.');
}

/** Sends the buyer a plain delivery confirmation. */
export async function sendDeliveredEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'buyer');

  const contentHtml = `
    ${greeting(user.name as string)}
    <p>O pedido <strong>${displayId}</strong> chegou.</p>
    ${sectionHeading('Para o primeiro ritual')}
    <p>Escolha um momento calmo e pense no que você quer chamar para perto. Use o blend como indica o rótulo e respire fundo três vezes. A matéria vem da natureza; a intenção é sua.</p>
    <p>${cardLink(link, 'Ver detalhes do pedido')}</p>
  `;

  await sendEmail(user.email as string, `Pedido ${formatOrderId(id)} chegou ✨`, 'Pedido entregue', contentHtml, 'Esperamos que sua essência traga boas energias.');
}

/**
 * Sends the buyer the authorized NF-e email (`nfe-authorized-emails-buyer`)
 * with decrypting DANFE and XML download links plus a link back to the order.
 * Never uses presigned S3 URLs, which would expire in the inbox.
 */
export async function sendNfeAuthorizedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const encodedId = encodeURIComponent(id);
  const danfeLink = `${publicAppUrl()}/perfil/pedidos/${encodedId}/nota-fiscal?arquivo=danfe`;
  const xmlLink = `${publicAppUrl()}/perfil/pedidos/${encodedId}/nota-fiscal?arquivo=xml`;
  const orderLink = orderDetailUrl(id, 'buyer');

  const contentHtml = `
    ${greeting(user.name as string)}
    <p>A nota fiscal do pedido <strong>${displayId}</strong> foi autorizada e já está disponível.</p>
    <p>${cardLink(danfeLink, 'Baixar DANFE (PDF)')} &middot; ${cardLink(xmlLink, 'Baixar XML')}</p>
    <p>${cardLink(orderLink, 'Ver detalhes do pedido')}</p>
  `;

  await sendEmail(user.email as string, `Nota fiscal do pedido ${formatOrderId(id)} disponível ✨`, 'Nota fiscal disponível', contentHtml, 'O DANFE e o XML já estão disponíveis para baixar.');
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
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'admin');

  const contentHtml = `
    <p>Pagamento confirmado para o pedido <strong>${displayId}</strong>.</p>
    <p>Cliente: ${escapeHtml(String(user.name ?? ''))} (${escapeHtml(String(user.email ?? ''))})</p>
    <p>Total: R$ ${escapeHtml(String(order.total ?? ''))}</p>
    <p>${cardLink(link, 'Ver pedido no admin')}</p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pagamento confirmado no pedido ${formatOrderId(id)}`, 'Pagamento confirmado', contentHtml, 'Um novo pedido está pronto para separação.');
}

/**
 * Tells the store a Pix was paid for an order that is already cancelled
 * (`fix-one-pending-order-and-buyer-cancel` D4): the money arrived, the order did not
 * revive, so the admin refunds or recreates it. Skips silently when
 * `StoreConfig.adminNotificationEmail` is unset.
 */
export async function sendAdminPaymentOnCancelledOrderEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'admin');

  const contentHtml = `
    <p>Um Pix foi pago para o pedido <strong>${displayId}</strong>, que já estava cancelado. O pedido não foi reativado.</p>
    <p>Cliente: ${escapeHtml(String(user.name ?? ''))} (${escapeHtml(String(user.email ?? ''))})</p>
    <p>Total: R$ ${escapeHtml(String(order.total ?? ''))}</p>
    <p>Reembolse o cliente ou recrie o pedido, se ainda houver estoque.</p>
    <p>${cardLink(link, 'Ver pedido no admin')}</p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pagamento em pedido cancelado ${formatOrderId(id)}`, 'Pagamento em pedido cancelado', contentHtml, 'O pedido estava cancelado: confira se é preciso estornar.');
}

/** Sends the store admin a shipped notification — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderShippedEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'admin');

  const contentHtml = `
    <p>O pedido <strong>${displayId}</strong> foi enviado.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${escapeHtml(shipment.trackingCode)}</strong></p>` : ''}
    <p>${cardLink(link, 'Ver pedido no admin')}</p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido ${formatOrderId(id)} enviado`, 'Pedido enviado', contentHtml, 'A etiqueta foi paga e o pedido saiu para entrega.');
}

/** Sends the store admin a delivered notification (the parcel arrived at its destination) — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderDeliveredEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const id = String(order.id ?? '');
  const displayId = escapeHtml(formatOrderId(id));
  const link = orderDetailUrl(id, 'admin');

  const contentHtml = `
    <p>O pedido <strong>${displayId}</strong> foi entregue ao destino.</p>
    <p>${cardLink(link, 'Ver pedido no admin')}</p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido ${formatOrderId(id)} entregue`, 'Pedido entregue', contentHtml, 'O pedido chegou ao destino.');
}

/** Every order email goes through the shared transactional sender (images, footer, transport). */
/**
 * `previewText` is the inbox snippet: one sentence that adds to the subject, never the heading again
 * (fix-email-preview-repeats-title).
 */
async function sendEmail(to: string, subject: string, title: string, contentHtml: string, previewText: string): Promise<void> {
  await sendTransactionalEmail({
    to,
    subject,
    template: 'generic',
    vars: { title, previewText, content: contentHtml },
    raw: ['content'],
  });
}
