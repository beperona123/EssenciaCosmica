import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { isStoreLaunched } from '@/services/config/store-config.service';

/**
 * Public launch state (product-media-required-to-sell AD34). Before launch only
 * admins and allowlisted IPs get past the storefront gate, so a storefront page
 * that reads `isLaunched: false` is being previewed and says so.
 */
export const GET = apiHandler(async (_req: NextRequest) => {
  const isLaunched = await isStoreLaunched();
  return NextResponse.json({ data: { isLaunched } }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
});
