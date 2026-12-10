import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { db } from '@/prisma/db';

/**
 * Weekly scheduled sweep that removes expired `Session` rows (`expiresAt < now`)
 * using the `Session_expiresAt_idx_*` index (`fix-expired-session-cleanup-cron`).
 *
 * Protected by `requireCronAuth(req)` (`Authorization: Bearer $CRON_SECRET`),
 * matching the other `/api/cron/*` endpoints called by `scripts/cron-tick.ts`.
 */
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const deletedCount = await db.orm.public.Session
    .where((s) => s.expiresAt.lt(new Date()))
    .deleteAndCount();

  return NextResponse.json({ deletedCount }, { status: 200 });
});
