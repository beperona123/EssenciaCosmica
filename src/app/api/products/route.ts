import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { assertStoreLaunched } from '@/lib/adminGuard';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';

/**
 * Public, unauthenticated product-list read — the storefront's live
 * replacement for `mockProducts.ts` (design D4). Matches the existing
 * unauthenticated storefront-facing pattern (`POST /api/shipping/quote`,
 * `PUT /api/cart/reservations`).
 *
 * Contract: `specs/storefront-live-data/spec.md` "Product listing reads live data".
 */
export const GET = apiHandler(async (req: NextRequest) => {
  await assertStoreLaunched(req);
  const data = await listStorefrontProducts();
  return NextResponse.json({ data }, { status: 200 });
});
