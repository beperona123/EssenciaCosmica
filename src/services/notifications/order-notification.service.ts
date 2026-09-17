import { db } from '@/prisma/db';
import { NotFoundError } from '@/lib/errors';
import { generateEmailLayout } from '@/services/email/email-layout';
import { get as getStoreConfig } from '@/services/config/store-config.service';
import { S3Service } from '@/services/storage/s3.service';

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

const SENDER = { email: 'essenciacosmicacontato@gmail.com', name: 'Essência Cósmica' };

function baseUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}

async function loadOrderWithUserAndItems(orderId: string) {
  const order = await db.orm.public.Order
    .where({ id: orderId })
    .include('user')
    .include('orderItems', (items) => items.include('product').include('batch'))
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

  const unlaunched = items.filter((item) => (item.batch as Record<string, unknown> | null)?.status !== 'ACTIVE');

  const link = `${baseUrl()}/pedido/${order.id}`;
  const contentHtml = unlaunched.length === 0
    ? `
      <p>Seu pedido <strong>${order.id}</strong> foi confirmado! Recebemos seu pagamento de <strong>R$ ${order.total}</strong> e seu pedido já está sendo preparado para envio.</p>
      <p><a href="${link}">Ver detalhes do pedido</a></p>
    `
    : `
      <p>Seu pedido <strong>${order.id}</strong> foi confirmado! Recebemos seu pagamento de <strong>R$ ${order.total}</strong>.</p>
      <p>O(s) item(ns) a seguir está(ão) em pré-venda e seu envio só começará quando o produto for lançado: <strong>${unlaunched
        .map((item) => (item.product as Record<string, unknown> | null)?.name as string)
        .join(', ')}</strong>.</p>
      <p><a href="${link}">Ver detalhes do pedido</a></p>
    `;

  await sendEmail(user.email as string, 'Pedido confirmado', 'Pedido Confirmado', contentHtml);
}

/** Sends the buyer a cancellation email — see spec "Cancelled email". */
export async function sendCancelledEmail(orderId: string, reason: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${baseUrl()}/pedido/${order.id}`;

  const contentHtml = `
    <p>Seu pedido <strong>${order.id}</strong> foi cancelado.</p>
    <p>Motivo: ${reason}</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Pedido cancelado', 'Pedido Cancelado', contentHtml);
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

  const link = `${baseUrl()}/pedido/${order.id}`;
  const contentHtml = `
    <p>A nota fiscal do seu pedido <strong>${order.id}</strong> está disponível.</p>
    ${danfeUrl ? `<p><a href="${danfeUrl}">Ver Nota Fiscal</a></p>` : ''}
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Nota fiscal disponível', 'Nota Fiscal Disponível', contentHtml);
}

/** Sends the buyer a shipped email with the tracking code — links to the order-detail page, not the carrier's raw tracking URL. */
export async function sendShippedEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();

  const link = `${baseUrl()}/pedido/${order.id}`;
  const contentHtml = `
    <p>Seu pedido <strong>${order.id}</strong> foi enviado!</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${shipment.trackingCode}</strong></p>` : ''}
    <p><a href="${link}">Acompanhar Entrega</a></p>
  `;

  await sendEmail(user.email as string, 'Pedido enviado', 'Pedido Enviado', contentHtml);
}

/** Sends the buyer a plain delivery confirmation. */
export async function sendDeliveredEmail(orderId: string): Promise<void> {
  const order = await loadOrderWithUserAndItems(orderId);
  const user = order.user as Record<string, unknown>;
  const link = `${baseUrl()}/pedido/${order.id}`;

  const contentHtml = `
    <p>Seu pedido <strong>${order.id}</strong> foi entregue!</p>
    <p><a href="${link}">Ver detalhes do pedido</a></p>
  `;

  await sendEmail(user.email as string, 'Pedido entregue', 'Pedido Entregue', contentHtml);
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
    <p>Pagamento confirmado para o pedido <strong>${order.id}</strong>.</p>
    <p>Cliente: ${user.name} (${user.email})</p>
    <p>Total: R$ ${order.total}</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pagamento confirmado — Pedido ${order.id}`, 'Pagamento Confirmado', contentHtml);
}

/** Sends the store admin a shipped notification — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderShippedEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const shipment = await db.orm.public.Shipment.where({ orderId, type: 'ORIGINAL' }).first();
  const link = `${baseUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${order.id}</strong> foi enviado.</p>
    ${shipment?.trackingCode ? `<p>Código de rastreio: <strong>${shipment.trackingCode}</strong></p>` : ''}
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido enviado — Pedido ${order.id}`, 'Pedido Enviado', contentHtml);
}

/** Sends the store admin a delivered notification (the parcel arrived at its destination) — skips silently when `StoreConfig.adminNotificationEmail` is unset. */
export async function sendAdminOrderDeliveredEmail(orderId: string): Promise<void> {
  const config = await getStoreConfig();
  if (!config.adminNotificationEmail) return;

  const order = await loadOrderWithUserAndItems(orderId);
  const link = `${baseUrl()}/admin/orders/${order.id}`;

  const contentHtml = `
    <p>O pedido <strong>${order.id}</strong> foi entregue ao destino.</p>
    <p><a href="${link}">Ver pedido no admin</a></p>
  `;

  await sendEmail(config.adminNotificationEmail, `Pedido entregue — Pedido ${order.id}`, 'Pedido Entregue', contentHtml);
}

/** Same Brevo call `email.service.ts` makes for every other transactional email in this project — see design D1. */
async function sendEmail(to: string, subject: string, title: string, contentHtml: string): Promise<void> {
  const apiKey = process.env.MOCK_OTP ? undefined : process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.warn(`[DEV MODE] ${subject} for ${to}`);
    return;
  }

  const htmlContent = generateEmailLayout(title, contentHtml);

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: SENDER,
      to: [{ email: to }],
      subject,
      htmlContent,
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to send email: ${subject}`);
  }
}
