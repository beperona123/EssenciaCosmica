import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { isStoreLaunched } from '@/services/config/store-config.service';

// Estado público de lançamento usado pela vitrine para exibir banner de preview antes da abertura
export const GET = apiHandler(async (_req: NextRequest) => {
  const isLaunched = await isStoreLaunched();
  return NextResponse.json({ data: { isLaunched } }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
});
