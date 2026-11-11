import { connection } from 'next/server';
import { ProductsPage } from '@/features/products/pages/ProductsPage';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';

export const metadata = {
  title: 'Produtos - Essência Cósmica',
  description: 'Catálogo de blends e produtos Essência Cósmica.',
};

export default async function Page() {
  // Render per request: a build-time prerender would freeze the catalog and ignore invalidations.
  await connection();
  // Cached read (`catalog-data-cache`): the HTML carries the catalog, no client fetch.
  const products = await listStorefrontProducts();
  return <ProductsPage products={products} />;
}
