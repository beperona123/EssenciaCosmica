import { NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { checkReadiness } from '@/services/health/health.service';

export const GET = apiHandler(async () => {
  const result = await checkReadiness();

  if (!result.ready) {
    return NextResponse.json(
      {
        status: 'error',
        checks: result.checks,
        failing: result.failing,
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }

  return NextResponse.json(
    {
      status: 'ok',
      checks: result.checks,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
});
