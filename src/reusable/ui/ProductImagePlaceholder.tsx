import React from 'react';
import { LogoIcon } from '@/reusable/brand/LogoIcon';
import { cn } from '@/lib/utils';

/**
 * Brand placeholder for a product without an image (product-media-required-to-sell
 * C4): never an `<Image>` with an empty `src` (which logged "Image is missing
 * required src" and rendered a broken image).
 */
export function ProductImagePlaceholder({ label, className }: { label: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="product-image-placeholder"
      className={cn('flex items-center justify-center bg-surface-container text-umber/50', className)}
    >
      <LogoIcon className="h-1/2 w-1/2" />
    </div>
  );
}
