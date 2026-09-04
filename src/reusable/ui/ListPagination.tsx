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
  /**
   * Border/text color scheme: `outline` (default) matches
   * `border-outline`/`text-on-surface`, used by most admin screens and every
   * consumer-facing one; `umber` matches the near-black `umber` token some
   * admin screens (orders, promotions) already use for borders/emphasis per
   * their "Admin UI foundations" requirement. Pick whichever the rest of the
   * host screen already uses.
   */
  tone?: 'outline' | 'umber';
  className?: string;
}

const DEFAULT_LIMIT_OPTIONS = [10, 20, 50, 100];

/**
 * Shared list-pagination control: previous/next, jump-to-a-specific-page, and
 * a page-size select. See `list-pagination` capability spec — every paginated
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
  tone = 'outline',
  className,
}: ListPaginationProps) {
  const [jumpValue, setJumpValue] = React.useState('');
  const jumpInputId = React.useId();

  const borderCls = tone === 'umber' ? 'border-umber' : 'border-outline';
  const textCls = tone === 'umber' ? 'text-umber' : 'text-on-surface';
  const mutedTextCls = tone === 'umber' ? 'text-umber/70' : 'text-on-surface opacity-70';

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
    <div className={`flex flex-wrap items-center gap-3 ${className ?? ''}`}>
      <div className="flex items-center gap-2">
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

      <div className="flex items-center gap-2">
        <Typography asChild variant="label" color="light-bg" className={`text-xs normal-case tracking-normal ${mutedTextCls}`}>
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

      <div className="flex items-center gap-2">
        <Typography as="span" variant="label" color="light-bg" className={`text-xs normal-case tracking-normal ${mutedTextCls}`}>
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
