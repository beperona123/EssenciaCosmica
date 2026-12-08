import crypto from 'crypto';
import { db } from '@/prisma/db';
import { isUniqueViolation } from '@/lib/isUniqueViolation';

/** Lease window during which an unprocessed webhook claim blocks concurrent retries. */
export const WEBHOOK_CLAIM_LEASE_MS = 60_000;

export type WebhookClaimResult =
  | { status: 'claimed'; id: string; retried: boolean }
  | { status: 'duplicate' }
  | { status: 'in_flight' };

export interface ClaimWebhookEventInput {
  provider: string;
  eventId: string;
  eventType: string;
  orderId?: string | null;
  leaseMs?: number;
}

/**
 * Ledger of verified payment webhook deliveries (`PaymentWebhookEvent`).
 *
 * Claiming before processing guarantees:
 * - already-processed deliveries return `duplicate` without calling the gateway;
 * - concurrent in-flight deliveries return `in_flight` (409) so the gateway retries;
 * - a claim left unprocessed past `WEBHOOK_CLAIM_LEASE_MS` (process crash) is
 *   atomically taken over by one winner with `retried: true`;
 * - a failed delivery calls `release()` so the next retry can process it.
 */
export class WebhookEventService {
  static async claim(input: ClaimWebhookEventInput): Promise<WebhookClaimResult> {
    const leaseMs = input.leaseMs ?? WEBHOOK_CLAIM_LEASE_MS;
    const orderId = input.orderId ?? null;

    // At most two attempts: if a prior holder released its claim between our
    // unique-violation and our SELECT, retrying the INSERT lets us claim cleanly.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const created = await db.orm.public.PaymentWebhookEvent.create({
          id: crypto.randomUUID(),
          provider: input.provider,
          eventId: input.eventId,
          eventType: input.eventType,
          orderId,
          receivedAt: new Date(),
          processedAt: null,
        });
        return { status: 'claimed', id: created.id, retried: false };
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }

      const existing = await db.orm.public.PaymentWebhookEvent.where({
        provider: input.provider,
        eventId: input.eventId,
      }).first();

      if (!existing) {
        continue;
      }
      if (existing.processedAt !== null) {
        return { status: 'duplicate' };
      }

      const cutoffIso = new Date(Date.now() - leaseMs).toISOString();
      const takeoverPlan = (
        orderId
          ? db.raw.sql`
              UPDATE "PaymentWebhookEvent"
              SET "receivedAt" = NOW(), "orderId" = COALESCE(${orderId}, "orderId")
              WHERE "id" = ${existing.id}
                AND "processedAt" IS NULL
                AND "receivedAt" < ${cutoffIso}::timestamp
              RETURNING "id"
            `
          : db.raw.sql`
              UPDATE "PaymentWebhookEvent"
              SET "receivedAt" = NOW()
              WHERE "id" = ${existing.id}
                AND "processedAt" IS NULL
                AND "receivedAt" < ${cutoffIso}::timestamp
              RETURNING "id"
            `
      )
        .returnsRow({ id: 'pg/text@1' })
        .build();
      const taken = await db.runtime().query(takeoverPlan);
      if (taken.length === 1) {
        return { status: 'claimed', id: existing.id, retried: true };
      }

      // Lost the takeover or the lease is still fresh — re-read in case the
      // holder just marked it processed.
      const refreshed = await db.orm.public.PaymentWebhookEvent.where({
        id: existing.id,
      }).first();
      if (refreshed?.processedAt !== null && refreshed !== null) {
        return { status: 'duplicate' };
      }
      return { status: 'in_flight' };
    }

    return { status: 'in_flight' };
  }

  static async markProcessed(id: string, orderId?: string | null): Promise<void> {
    const data: { processedAt: Date; orderId?: string } = { processedAt: new Date() };
    if (orderId) data.orderId = orderId;
    await db.orm.public.PaymentWebhookEvent.where({ id }).update(data);
  }

  static async release(id: string): Promise<void> {
    const plan = db.raw.sql`
      DELETE FROM "PaymentWebhookEvent"
      WHERE "id" = ${id}
        AND "processedAt" IS NULL
    `
      .affectedCount()
      .build();
    await db.runtime().execute(plan);
  }
}
