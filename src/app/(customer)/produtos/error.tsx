"use client";

import React from 'react';
import { ProductsPage } from '@/features/products/pages/ProductsPage';

export default function ProdutosError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ProductsPage products={[]} hasError onRetry={reset} />;
}
