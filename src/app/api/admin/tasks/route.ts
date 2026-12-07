import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { requireAdmin } from '@/lib/adminGuard';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import { adminTasksQuerySchema, parseAdminListQuery } from '@/features/admin/schemas/listQuery.schema';

export const GET = apiHandler(async (req: NextRequest) => {
  await requireAdmin(req);

  const { searchParams } = new URL(req.url);
  const { status, type, page, limit } = parseAdminListQuery(searchParams, adminTasksQuerySchema);

  const result = await AdminTaskService.list({ status, type, page, limit });

  return NextResponse.json(result, { status: 200 });
});
