import type { Metadata } from 'next';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { ProductDetailPage } from '@/features/products/pages/ProductDetailPage';
import { ProductNotFound } from '@/features/products/pages/ProductNotFound';
import { publicAppUrl } from '@/lib/env';
import { isPlausibleProductRef } from '@/lib/products/slug';
import { getStorefrontProduct } from '@/services/products/storefront-product.service';

type PageProps = { params: Promise<{ slug: string }> };

/** Absolute canonical for the slug URL; a missing app URL only drops the tag, never breaks the page. */
function canonicalFor(slug: string): Metadata['alternates'] {
  try {
    return { canonical: `${publicAppUrl()}/produtos/${slug}` };
  } catch {
    return undefined;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = isPlausibleProductRef(slug) ? await getStorefrontProduct(slug) : null;
  if (!product) return { title: 'Produto não encontrado - Essência Cósmica' };

  const image = product.media.galleryImages[0] ?? product.media.cardImage;
  const alternates = canonicalFor(product.slug);
  return {
    title: `${product.name} - Essência Cósmica`,
    description: product.description,
    ...(alternates ? { alternates } : {}),
    openGraph: {
      title: `${product.name} - Essência Cósmica`,
      description: product.description,
      ...(image ? { images: [{ url: image }] } : {}),
    },
  };
}

async function ProductPageContent({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const product = isPlausibleProductRef(slug) ? await getStorefrontProduct(slug) : null;
  // Not `notFound()`: it crashes React's streamed (PPR) render here. `src/proxy.ts` answers
  // 404 for unknown references before this renders, so this branch only serves the not-found UI.
  if (!product) return <ProductNotFound />;
  return <ProductDetailPage product={product} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense fallback={<main className="min-h-screen" aria-busy="true" />}>
      <ProductPageContent params={params} />
    </Suspense>
  );
}
