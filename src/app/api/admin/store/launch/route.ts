import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { getLaunchReadiness, launchStore } from '@/services/config/store-config.service';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);
  const readiness = await getLaunchReadiness();
  return NextResponse.json({ data: readiness }, { status: 200 });
});

export const POST = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);
  const updated = await launchStore();
  return NextResponse.json({ data: updated }, { status: 200 });
});
