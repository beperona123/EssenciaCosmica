import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { assertStoreLaunched } from '@/lib/adminGuard';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';

export const GET = apiHandler(async (req: NextRequest) => {
  await assertStoreLaunched(req);
  const data = await listStorefrontProducts();
  return NextResponse.json({ data }, { status: 200 });
});
