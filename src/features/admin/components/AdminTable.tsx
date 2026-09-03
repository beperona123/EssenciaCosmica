import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/reusable/ui/table';
import { Typography } from '@/reusable/ui/typography';

interface AdminTableProps<T> {
  columns: string[];
  data: T[];
  renderRow: (item: T) => React.ReactNode;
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
  isLoading = false,
  isError = false,
  emptyLabel = 'Nenhum registro encontrado.',
  errorLabel = 'Não foi possível carregar os dados.',
  onRetry,
}: AdminTableProps<T>) {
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
