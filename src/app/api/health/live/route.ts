import { NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';

export const GET = apiHandler(() => {
  return NextResponse.json(
    { status: 'ok' },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
});
