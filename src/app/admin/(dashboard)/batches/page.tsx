'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage, errorStatus } from '@/lib/httpError';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { Button } from '@/reusable/ui/button';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';

interface Batch {
  id: string;
  productId: string;
  productName: string;
  totalQuantity: number;
  availableQuantity: number;
  preSalePrice: number | null;
  regularPrice: number;
  launchDate: string | null;
  status: string;
  /** An order item references this batch: it stays as history and cannot be deleted. */
  hasOrders: boolean;
}

const COLUMNS = ['Produto', 'Total', 'Disponível', 'Preço Regular', 'Pré-venda', 'Status', 'Ações'];

export default function BatchesListPage() {
  const router = useRouter();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Batch | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [total, setTotal] = useState(0);

  const load = useCallback(async (p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/batches', { params: { page: p, limit: l } });
      setBatches(res.data.data);
      setTotal(res.data.total);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on page/limit change is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(page, limit);
  }, [page, limit, load]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/admin/batches/${deleteTarget.id}`);
      appToast.success('Lote excluído com sucesso.');
      setDeleteTarget(null);
      void load(page, limit);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao excluir lote.'));
      // A refusal can mean the row's `hasOrders` was stale: reload so "Excluir" matches the server.
      if (errorStatus(err) === 409) {
        setDeleteTarget(null);
        void load(page, limit);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Lotes (Batches)"
        actionLabel="+ Novo Lote"
        actionHref="/admin/batches/new"
      />

      <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
        <AdminTable<Batch>
          columns={COLUMNS}
          data={batches}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhum lote cadastrado."
          onRetry={() => load(page, limit)}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                  {item.productName}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.totalQuantity}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.availableQuantity}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {`R$ ${Number(item.regularPrice).toFixed(2)}`}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.preSalePrice ? `R$ ${Number(item.preSalePrice).toFixed(2)}` : '—'}
                </Typography>
              </TableCell>
              <TableCell><StatusBadge status={item.status} /></TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-umber"
                    onClick={() => router.push(`/admin/batches/${item.id}`)}
                  >
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                  {!item.hasOrders && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setDeleteTarget(item)}
                    >
                      Excluir
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/batches/${item.id}`}
              title={item.productName}
              badge={<StatusBadge status={item.status} />}
              fields={[
                { label: 'Total', value: item.totalQuantity },
                { label: 'Disponível', value: item.availableQuantity },
                { label: 'Preço regular', value: `R$ ${Number(item.regularPrice).toFixed(2)}` },
                { label: 'Pré-venda', value: item.preSalePrice ? `R$ ${Number(item.preSalePrice).toFixed(2)}` : '—' },
              ]}
              actions={
                !item.hasOrders ? (
                  <Button variant="destructive" size="sm" className="min-h-11" onClick={() => setDeleteTarget(item)}>
                    Excluir
                  </Button>
                ) : undefined
              }
            />
          )}
        />
      </div>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
            {`${total} lote${total !== 1 ? 's' : ''}`}
          </Typography>
          <ListPagination
            page={page}
            totalPages={totalPages}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={(l) => { setLimit(l); setPage(1); }}
          />
        </div>
      )}

      <ConfirmDialog
        destructive
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title="Excluir lote?"
        description="Esta ação não poderá ser desfeita."
        confirmText={isDeleting ? 'Excluindo...' : 'Excluir'}
      />
    </div>
  );
}
