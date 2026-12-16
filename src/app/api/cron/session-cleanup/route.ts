import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireCronAuth } from '@/lib/cronAuth';
import { db } from '@/prisma/db';

// Varredura semanal que remove sessões expiradas (expiresAt < now), protegida por requireCronAuth
export const GET = apiHandler(async (req: NextRequest) => {
  requireCronAuth(req);

  const deletedCount = await db.orm.public.Session
    .where((s) => s.expiresAt.lt(new Date()))
    .deleteAndCount();

  return NextResponse.json({ deletedCount }, { status: 200 });
});
