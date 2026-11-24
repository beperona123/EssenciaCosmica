import React, { useSyncExternalStore } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/reusable/ui/table';
import { Typography } from '@/reusable/ui/typography';

const MOBILE_QUERY = '(max-width: 767px)';

function subscribeToMobile(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function getMobileSnapshot(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches;
}

/** True below Tailwind's `md`. The server snapshot is false, so the first paint is the desktop table. */
function useIsMobile(): boolean {
  return useSyncExternalStore(subscribeToMobile, getMobileSnapshot, () => false);
}

interface AdminTableProps<T> {
  columns: string[];
  data: T[];
  renderRow: (item: T) => React.ReactNode;
  /**
   * Below `md` the rows render as cards (see `AdminListCard`) instead of table rows.
   * Without it the table is shown on every width, as before.
   */
  renderMobileCard?: (item: T) => React.ReactNode;
  isLoading?: boolean;
  isError?: boolean;
  emptyLabel?: string;
  errorLabel?: string;
  onRetry?: () => void;
}

function SkeletonRow({ colCount }: { colCount: number }) {
  return (
    <TableRow>
      {Array.from({ length: colCount }).map((_, i) => (
        <TableCell key={i}>
          <div className="h-4 w-full rounded bg-surface-container/20 animate-pulse" />
        </TableCell>
      ))}
    </TableRow>
  );
}

export function AdminTable<T>({
  columns,
  data,
  renderRow,
  renderMobileCard,
  isLoading = false,
  isError = false,
  emptyLabel = 'Nenhum registro encontrado.',
  errorLabel = 'Não foi possível carregar os dados.',
  onRetry,
}: AdminTableProps<T>) {
  const isMobile = useIsMobile();

  if (renderMobileCard && isMobile) {
    return (
      <div>
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2 border-b border-outline p-4 last:border-b-0" aria-hidden="true">
              <div className="h-4 w-2/3 rounded bg-surface-container/20 animate-pulse" />
              <div className="h-4 w-full rounded bg-surface-container/20 animate-pulse" />
            </div>
          ))
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center">
            <Typography variant="body" color="light-bg" className="text-error">
              {errorLabel}
            </Typography>
            {onRetry && (
              <button onClick={onRetry} className="min-h-11 cursor-pointer underline hover:opacity-80">
                <Typography as="span" variant="label" color="light-bg" className="text-sm text-umber normal-case tracking-normal">
                  Tentar novamente
                </Typography>
              </button>
            )}
          </div>
        ) : data.length === 0 ? (
          <div className="p-6 text-center">
            <Typography variant="body" color="light-bg" className="text-umber/60">
              {emptyLabel}
            </Typography>
          </div>
        ) : (
          data.map((item) => renderMobileCard(item))
        )}
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((col, index) => (
            <TableHead key={index}>
              <Typography
                as="span"
                variant="label"
                color="light-bg"
                className="text-umber font-semibold normal-case tracking-normal"
              >
                {col}
              </Typography>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <>
            <SkeletonRow colCount={columns.length} />
            <SkeletonRow colCount={columns.length} />
            <SkeletonRow colCount={columns.length} />
            <SkeletonRow colCount={columns.length} />
            <SkeletonRow colCount={columns.length} />
          </>
        ) : isError ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="text-center h-24">
              <div className="flex flex-col items-center gap-2">
                <Typography variant="body" color="light-bg" className="text-error">
                  {errorLabel}
                </Typography>
                {onRetry && (
                  <button
                    onClick={onRetry}
                    className="cursor-pointer underline hover:opacity-80"
                  >
                    <Typography as="span" variant="label" color="light-bg" className="text-sm text-umber normal-case tracking-normal">
                      Tentar novamente
                    </Typography>
                  </button>
                )}
              </div>
            </TableCell>
          </TableRow>
        ) : data.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="text-center h-24">
              <Typography variant="body" color="light-bg" className="text-umber/60">
                {emptyLabel}
              </Typography>
            </TableCell>
          </TableRow>
        ) : (
          data.map((item) => renderRow(item))
        )}
      </TableBody>
    </Table>
  );
}
