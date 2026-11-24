import React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Typography } from '@/reusable/ui/typography';
import { cn } from '@/lib/utils';

export interface AdminListCardField {
  label: string;
  value: React.ReactNode;
}

interface AdminListCardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Where one tap on the card goes. Without it the card is plain (its `actions` do the work). */
  href?: string;
  title: React.ReactNode;
  /** Usually a `StatusBadge`; sits next to the title. */
  badge?: React.ReactNode;
  /** Key fields, shown as label/value pairs under the title. */
  fields?: AdminListCardField[];
  /**
   * Controls placed before the link (a selection checkbox). They are siblings of
   * the link, never inside it: a link must not contain another interactive element.
   */
  leading?: React.ReactNode;
  /** Row actions (edit, toggle, delete), also siblings of the link and always visible. */
  actions?: React.ReactNode;
}

/**
 * Mobile counterpart of a table row (rendered by `AdminTable` below `md`): the
 * title and key fields form one real link (>= 44 px tall), and the row actions
 * sit below it, outside the link, so each stays reachable and tappable.
 */
export function AdminListCard({
  href,
  title,
  badge,
  fields = [],
  leading,
  actions,
  className,
  ...rest
}: AdminListCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <Typography as="span" variant="body" color="light-bg" className="min-w-0 break-words text-sm font-semibold text-umber">
          {title}
        </Typography>
        {badge}
      </div>
      {fields.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {fields.map((field) => (
            <React.Fragment key={field.label}>
              <Typography as="dt" variant="label" color="light-bg" className="text-xs normal-case tracking-normal text-umber/75">
                {field.label}
              </Typography>
              <Typography as="dd" variant="body" color="light-bg" className="m-0 min-w-0 break-words text-sm text-umber">
                {field.value}
              </Typography>
            </React.Fragment>
          ))}
        </dl>
      )}
    </>
  );

  return (
    <div className={cn('flex flex-col gap-3 border-b border-outline p-4 last:border-b-0', className)} {...rest}>
      <div className="flex items-start gap-3">
        {leading}
        {href ? (
          <Link href={href} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md">
            <div className="flex min-w-0 flex-1 flex-col gap-2">{body}</div>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-umber/75" />
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-2">{body}</div>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
