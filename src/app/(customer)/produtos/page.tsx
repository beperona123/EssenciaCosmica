import { Suspense } from 'react';
import { connection } from 'next/server';
import { ProductsPage } from '@/features/products/pages/ProductsPage';
import { ProductsPageSkeleton } from '@/reusable/skeleton/CustomerSkeletons';
import { listStorefrontProducts } from '@/services/products/storefront-product.service';

export const metadata = {
  title: 'Produtos - Essência Cósmica',
  description: 'Catálogo de blends e produtos Essência Cósmica.',
};

async function ProductsPageContent() {
  // Render per request: a build-time prerender would freeze the catalog and ignore invalidations.
  await connection();
  // Cached read (`catalog-data-cache`): the HTML carries the catalog, no client fetch.
  const products = await listStorefrontProducts();
  return <ProductsPage products={products} />;
}

export default function Page() {
  return (
    <Suspense fallback={<ProductsPageSkeleton />}>
      <ProductsPageContent />
    </Suspense>
  );
}
