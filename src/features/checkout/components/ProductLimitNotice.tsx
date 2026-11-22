import React from 'react';
import { Info } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { productLimitNoticeMessage } from '../lib/productLimit';

interface ProductLimitNoticeProps {
  /** `light` on the paper-coloured pages (`/carrinho`, product page), `dark` inside the mini-cart. */
  tone?: 'light' | 'dark';
  id?: string;
  className?: string;
}

/**
 * Persistent line shown wherever a product sits at the per-product limit. It is the visible reason
 * for the unavailable "+" and "Adicionar ao carrinho"; the toast only covers the moment of the tap.
 */
export function ProductLimitNotice({ tone = 'light', id, className = '' }: ProductLimitNoticeProps) {
  return (
    <Typography
      as="p"
      id={id}
      role="status"
      variant="body"
      color={tone === 'dark' ? 'dark-bg' : 'light-bg'}
      className={`flex items-start gap-1.5 text-xs leading-snug lg:text-sm ${className}`}
    >
      <Info aria-hidden="true" className="mt-px h-4 w-4 shrink-0" />
      <span>{productLimitNoticeMessage()}</span>
    </Typography>
  );
}
