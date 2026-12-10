import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/prisma/db';
import { GET as sessionCleanupGET } from '@/app/api/cron/session-cleanup/route';

const SECRET = process.env.CRON_SECRET!;

function makeCronRequest(authHeader?: string) {
  return new NextRequest('http://127.0.0.1:3000/api/cron/session-cleanup', {
    method: 'GET',
    headers: authHeader ? { authorization: authHeader } : undefined,
  });
}

describe('GET /api/cron/session-cleanup (integration)', () => {
  it('deletes expired sessions, preserves active sessions, populates createdAt, and is idempotent', async () => {
    const user = await db.orm.public.User.create({
      id: crypto.randomUUID(),
      email: `session-cleanup-${crypto.randomUUID()}@test.com`,
      name: 'Sessão Teste',
      role: 'CUSTOMER',
      updatedAt: new Date(),
    });

    const expired1 = await db.orm.public.Session.create({
      id: crypto.randomUUID(),
      userId: user.id,
      refreshTokenHash: `expired-1-${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() - 60_000),
    });
    const expired2 = await db.orm.public.Session.create({
      id: crypto.randomUUID(),
      userId: user.id,
      refreshTokenHash: `expired-2-${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });
    const active = await db.orm.public.Session.create({
      id: crypto.randomUUID(),
      userId: user.id,
      refreshTokenHash: `active-${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    // Verify `createdAt` default was populated by Postgres
    const persistedActive = await db.orm.public.Session.where({ id: active.id }).first();
    expect(persistedActive?.createdAt).toBeTruthy();

    // Unauthorized request is rejected without touching rows
    const unauthRes = await sessionCleanupGET(makeCronRequest(), { params: Promise.resolve({}) });
    expect(unauthRes.status).toBe(401);

    // First authorized sweep deletes only the 2 expired rows
    const res1 = await sessionCleanupGET(makeCronRequest(`Bearer ${SECRET}`), { params: Promise.resolve({}) });
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ deletedCount: 2 });

    expect(await db.orm.public.Session.where({ id: expired1.id }).first()).toBeNull();
    expect(await db.orm.public.Session.where({ id: expired2.id }).first()).toBeNull();
    expect(await db.orm.public.Session.where({ id: active.id }).first()).not.toBeNull();

    // Idempotent second call removes 0 rows
    const res2 = await sessionCleanupGET(makeCronRequest(`Bearer ${SECRET}`), { params: Promise.resolve({}) });
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ deletedCount: 0 });
  });
});
