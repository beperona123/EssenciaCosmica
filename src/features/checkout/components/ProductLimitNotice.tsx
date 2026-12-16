import React from 'react';
import { Info } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { productLimitNoticeMessage } from '../lib/productLimit';

interface ProductLimitNoticeProps {
  tone?: 'light' | 'dark';
  id?: string;
  className?: string;
}

// Aviso persistente ao lado de "+" e "Adicionar" quando o limite por produto é atingido (complementa o toast do clique)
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
