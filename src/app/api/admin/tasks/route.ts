import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import type { AdminTaskStatus, AdminTaskType } from '@/services/admin/admin-task.service';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const status = (searchParams.get('status') as AdminTaskStatus | null) ?? undefined;
  const type = (searchParams.get('type') as AdminTaskType | null) ?? undefined;
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10)));

  const result = await AdminTaskService.list({ status, type, page, limit });

  return NextResponse.json(result, { status: 200 });
});
