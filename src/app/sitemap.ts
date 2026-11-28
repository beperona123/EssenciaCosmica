import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { publicAppUrl } from '@/lib/env';
import { logError } from '@/lib/log';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';

/** Public storefront pages only; account, cart, checkout, auth and admin are never listed. */
const STATIC_PATHS = ['/', '/produtos', '/termos', '/privacidade', '/trocas-e-envio'];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Per request, like the catalog pages: a build-time prerender would bake the catalog of the build
  // environment (or only the static pages where the build has no database).
  await connection();
  const base = publicAppUrl();
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({ url: path === '/' ? `${base}/` : `${base}${path}` }));
  try {
    const products = await listStorefrontProducts();
    for (const p of products) entries.push({ url: `${base}/produtos/${p.slug}` });
  } catch (error) {
    // A failing catalog must not take the sitemap down; the static pages still get indexed.
    logError('[sitemap]', 'listagem de produtos falhou', error);
  }
  return entries;
}
