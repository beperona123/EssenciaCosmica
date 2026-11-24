'use client';
import * as React from 'react';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { Typography } from '@/reusable/ui/typography';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/reusable/ui/select';

export interface ListPaginationProps {
  /** Current 1-based page. */
  page: number;
  /** Total pages, e.g. `Math.max(1, Math.ceil(total / limit))`. */
  totalPages: number;
  /** Current page size. */
  limit: number;
  onPageChange: (page: number) => void;
  /** Called with the new page size; the caller resets `page` to 1. */
  onLimitChange: (limit: number) => void;
  /** Page-size choices offered in the select. */
  limitOptions?: number[];
  className?: string;
}

/** The page sizes the selector offers by default. */
export const DEFAULT_LIMIT_OPTIONS = [10, 20, 50, 100];

/**
 * Shared list-pagination control: previous/next, jump-to-a-specific-page, and
 * a page-size select, in dark text and borders for the light surfaces it sits
 * on. See `list-pagination` capability spec — every paginated
 * admin/buyer list in this app renders this instead of a bespoke prev/next
 * block, so navigation behaves identically everywhere.
 */
export function ListPagination({
  page,
  totalPages,
  limit,
  onPageChange,
  onLimitChange,
  limitOptions = DEFAULT_LIMIT_OPTIONS,
  className,
}: ListPaginationProps) {
  const [jumpValue, setJumpValue] = React.useState('');
  const jumpInputId = React.useId();

  // Every consumer draws this on a light surface (the storefront page, admin
  // cards), so text and borders are the near-black `umber` at full strength:
  // 4.5:1 text, 3:1 borders (list-pagination "Pagination controls are legible").
  const borderCls = 'border-umber';
  const textCls = 'text-umber';

  const commitJump = () => {
    const parsed = parseInt(jumpValue, 10);
    if (!Number.isFinite(parsed)) {
      setJumpValue('');
      return;
    }
    const clamped = Math.min(totalPages, Math.max(1, parsed));
    onPageChange(clamped);
    setJumpValue('');
  };

  return (
    <div className={`flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3 ${className ?? ''}`}>
      <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
        <Button
          variant="outline"
          size="sm"
          className={borderCls}
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <Typography as="span" variant="label" color="light-bg" className={`${textCls} normal-case tracking-normal`}>
            Anterior
          </Typography>
        </Button>
        <Typography as="span" variant="body" color="light-bg" className={`text-sm px-1 ${textCls}`}>
          {`${page} / ${totalPages}`}
        </Typography>
        <Button
          variant="outline"
          size="sm"
          className={borderCls}
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <Typography as="span" variant="label" color="light-bg" className={`${textCls} normal-case tracking-normal`}>
            Próxima
          </Typography>
        </Button>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
        <Typography asChild variant="label" color="light-bg" className={`text-xs normal-case tracking-normal ${textCls}`}>
          <label htmlFor={jumpInputId}>Ir para</label>
        </Typography>
        <Input
          id={jumpInputId}
          type="number"
          min={1}
          max={totalPages}
          variant="onLightBG"
          value={jumpValue}
          onChange={(e) => setJumpValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitJump();
            }
          }}
          placeholder={String(page)}
          className={`w-16 h-9 ${borderCls} ${textCls}`}
          aria-label="Ir para a página"
        />
        <Button variant="outline" size="sm" className={borderCls} onClick={commitJump}>
          <Typography as="span" variant="label" color="light-bg" className={`${textCls} normal-case tracking-normal`}>
            Ir
          </Typography>
        </Button>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none sm:justify-start">
        <Typography as="span" variant="label" color="light-bg" className={`text-xs normal-case tracking-normal ${textCls}`}>
          Por página
        </Typography>
        <Select
          value={String(limit)}
          onValueChange={(v) => onLimitChange(parseInt(v, 10))}
        >
          <SelectTrigger className={`w-20 h-9 ${textCls} ${borderCls}`} aria-label="Itens por página">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {limitOptions.map((opt) => (
              <SelectItem key={opt} value={String(opt)}>{opt}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
