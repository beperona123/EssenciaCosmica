import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiHandler } from '@/lib/api-handler';
import { requireAdmin } from '@/lib/admin-guard';
import { ValidationError } from '@/lib/errors';
import { AdminTaskService } from '@/services/admin/admin-task.service';

const patchSchema = z.object({
  status: z.enum(['RESOLVED', 'DISMISSED']),
});

export const PATCH = apiHandler(async (req: NextRequest, context?: { params: Promise<{ id: string }> }) => {
  const { userId } = await requireAdmin(req);
  const { id } = await context!.params;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Status inválido');

  const task =
    parsed.data.status === 'RESOLVED'
      ? await AdminTaskService.resolve(id, userId)
      : await AdminTaskService.dismiss(id, userId);

  return NextResponse.json({ data: task }, { status: 200 });
});
