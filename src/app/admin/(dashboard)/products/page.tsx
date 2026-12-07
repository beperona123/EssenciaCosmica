'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { ConfirmDialog } from '@/features/admin/components/ConfirmDialog';
import { ActiveCategoryGuard } from '@/features/admin/components/ActiveCategoryGuard';
import { AdminProductsListSkeleton } from '@/reusable/skeleton/AdminSkeletons';
import { Button } from '@/reusable/ui/button';
import { Input } from '@/reusable/ui/input';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { Typography } from '@/reusable/ui/typography';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { appToast } from '@/lib/toast';
import {
  AdminProduct,
  fetchAdminProducts,
  deleteAdminProduct,
} from '@/features/admin/hooks/useAdminProducts';

const COLUMNS = ['Nome', 'Categoria', 'Tarot Card', 'Ações'];

export default function ProductsListPage() {
  const router = useRouter();
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [limit, setLimit] = useState(20);

  const load = useCallback(async (q: string, p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await fetchAdminProducts(p, l, q);
      setProducts(res.data);
      setTotal(res.total);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => { void load(search, page, limit); }, 300);
    return () => clearTimeout(timeout);
  }, [search, page, limit, load]);

  const handleDeleteConfirm = async () => {
    if (!confirmDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteAdminProduct(confirmDelete.id);
      appToast.success(`Produto "${confirmDelete.name}" excluído com sucesso.`);
      setConfirmDelete(null);
      void load(search, page, limit);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao excluir produto.';
      appToast.error(message);
    } finally {
      setIsDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <ActiveCategoryGuard fallback={<AdminProductsListSkeleton />}>
      {() => (
        <div className="space-y-6">
          <AdminPageHeader
            title="Produtos"
            actionLabel="+ Novo Produto"
            actionHref="/admin/products/new"
          />

          {/* Search */}
          <div className="max-w-sm">
            <Input
              id="products-search"
              variant="onLightBG"
              placeholder="Buscar por nome ou categoria..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="text-umber border-umber"
            />
          </div>

          <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
            <AdminTable<AdminProduct>
              columns={COLUMNS}
              data={products}
              isLoading={isLoading}
              isError={isError}
              emptyLabel="Nenhum produto encontrado."
              onRetry={() => load(search, page, limit)}
              renderRow={(item) => (
                <TableRow key={item.id} className="hover:bg-surface-container/30">
                  <TableCell className="text-umber font-medium">{item.name}</TableCell>
                  <TableCell className="text-umber">{item.category}</TableCell>
                  <TableCell className="text-umber">{item.tarotCard}</TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-umber border-umber"
                        onClick={() => router.push(`/admin/products/${item.id}`)}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => setConfirmDelete({ id: item.id, name: item.name })}
                      >
                        Excluir
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              renderMobileCard={(item) => (
                <AdminListCard
                  key={item.id}
                  href={`/admin/products/${item.id}`}
                  title={item.name}
                  fields={[
                    { label: 'Categoria', value: item.category },
                    { label: 'Tarot Card', value: item.tarotCard },
                  ]}
                  actions={
                    <Button
                      variant="destructive"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setConfirmDelete({ id: item.id, name: item.name })}
                    >
                      Excluir
                    </Button>
                  }
                />
              )}
            />
          </div>

          {/* Pagination */}
          {total > 0 && (
            <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
              <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                {`${total} produto${total !== 1 ? 's' : ''} encontrado${total !== 1 ? 's' : ''}`}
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
            isOpen={!!confirmDelete}
            onClose={() => setConfirmDelete(null)}
            onConfirm={handleDeleteConfirm}
            title={`Excluir "${confirmDelete?.name}"?`}
            description="Esta ação não poderá ser desfeita. O produto será permanentemente removido."
            confirmText={isDeleting ? 'Excluindo...' : 'Excluir'}
          />
        </div>
      )}
    </ActiveCategoryGuard>
  );
}
