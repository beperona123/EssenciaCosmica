import { NextRequest, NextResponse } from 'next/server';
import { apiHandler } from '@/lib/apiHandler';
import { NotFoundError } from '@/lib/errors';
import { assertStoreLaunched } from '@/lib/adminGuard';
import { isPlausibleProductRef } from '@/lib/products/slug';
import { getStorefrontProduct } from '@/services/products/storefront-product.service';

/**
 * Public, unauthenticated single-product read by slug (or legacy id) for `/produtos/[slug]`.
 *
 * Contract: `specs/storefront-live-data/spec.md` "Product detail reads live data".
 */
export const GET = apiHandler(async (req: NextRequest, context?: { params: Promise<{ ref: string }> }) => {
  await assertStoreLaunched(req);
  const { ref } = await context!.params;
  if (!isPlausibleProductRef(ref)) throw new NotFoundError('Produto não encontrado.');

  const data = await getStorefrontProduct(ref);
  if (!data) throw new NotFoundError('Produto não encontrado.');

  return NextResponse.json({ data }, { status: 200 });
});
