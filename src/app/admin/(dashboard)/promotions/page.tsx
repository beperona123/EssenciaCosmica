'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { apiErrorMessage } from '@/lib/httpError';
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

interface Promotion {
  id: string;
  name: string;
  code: string | null;
  isAutomatic: boolean;
  discountType: string;
  value: number;
  targetType: string;
  stackable: boolean;
  usageLimit: number | null;
  usageLimitPerUser: number | null;
  isActive: boolean;
  expirationDate: string | null;
}

const COLUMNS = ['Nome', 'Código', 'Tipo', 'Desconto', 'Alvo', 'Regras', 'Ativa', 'Expira em', 'Ações'];

export default function PromotionsListPage() {
  const router = useRouter();
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<Promotion | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [total, setTotal] = useState(0);

  const load = useCallback(async (p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/promotions', { params: { page: p, limit: l } });
      setPromotions(res.data.data);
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

  const handleToggleConfirm = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    try {
      await axios.patch(`/api/admin/promotions/${toggleTarget.id}`, { isActive: !toggleTarget.isActive });
      appToast.success(`Promoção ${toggleTarget.isActive ? 'desativada' : 'ativada'}.`);
      setToggleTarget(null);
      void load(page, limit);
    } catch {
      appToast.error('Erro ao alterar promoção.');
    } finally {
      setIsToggling(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await axios.delete(`/api/admin/promotions/${deleteTarget.id}`);
      appToast.success('Promoção excluída.');
      setDeleteTarget(null);
      void load(page, limit);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao excluir promoção.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const formatDate = (d: string | null) =>
    d ? new Date(d).toLocaleDateString('pt-BR') : '—';

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Promoções" actionLabel="+ Nova Promoção" actionHref="/admin/promotions/new" />

      <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
        <AdminTable<Promotion>
          columns={COLUMNS}
          data={promotions}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma promoção cadastrada."
          onRetry={() => load(page, limit)}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                  {item.name}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.code ?? (item.isAutomatic ? 'Automática' : '—')}
                </Typography>
              </TableCell>
              <TableCell><StatusBadge status={item.discountType} /></TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.discountType === 'PERCENTAGE' ? `${item.value}%` : `R$ ${Number(item.value).toFixed(2)}`}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber">
                  {item.targetType === 'CART_TOTAL' ? 'Carrinho' : 'Produto'}
                </Typography>
              </TableCell>
              <TableCell>
                <div className="flex flex-col gap-0.5">
                  <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber">
                    {item.stackable ? 'Acumulável' : 'Exclusiva'}
                  </Typography>
                  {item.usageLimit != null && (
                    <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber">
                      {`${item.usageLimit} usos no total`}
                    </Typography>
                  )}
                  {item.usageLimitPerUser != null && (
                    <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber">
                      {`${item.usageLimitPerUser} por cliente`}
                    </Typography>
                  )}
                  {item.usageLimit == null && item.usageLimitPerUser == null && (
                    <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                      sem limite
                    </Typography>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <StatusBadge status={item.isActive ? 'active' : 'inactive'} />
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber">
                  {formatDate(item.expirationDate)}
                </Typography>
              </TableCell>
              <TableCell>
                <div className="flex gap-1 flex-wrap">
                  <Button variant="outline" size="sm" className="border-umber" onClick={() => router.push(`/admin/promotions/${item.id}`)}>
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                  <Button variant="outline" size="sm" className="border-umber" onClick={() => setToggleTarget(item)}>
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      {item.isActive ? 'Desativar' : 'Ativar'}
                    </Typography>
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => setDeleteTarget(item)}>
                    Excluir
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/promotions/${item.id}`}
              title={item.name}
              badge={<StatusBadge status={item.isActive ? 'active' : 'inactive'} />}
              fields={[
                { label: 'Código', value: item.code ?? (item.isAutomatic ? 'Automática' : '—') },
                {
                  label: 'Desconto',
                  value: item.discountType === 'PERCENTAGE' ? `${item.value}%` : `R$ ${Number(item.value).toFixed(2)}`,
                },
                { label: 'Alvo', value: item.targetType === 'CART_TOTAL' ? 'Carrinho' : 'Produto' },
                { label: 'Expira em', value: formatDate(item.expirationDate) },
              ]}
              actions={
                <>
                  <Button variant="outline" size="sm" className="min-h-11 border-umber" onClick={() => setToggleTarget(item)}>
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      {item.isActive ? 'Desativar' : 'Ativar'}
                    </Typography>
                  </Button>
                  <Button variant="destructive" size="sm" className="min-h-11" onClick={() => setDeleteTarget(item)}>
                    Excluir
                  </Button>
                </>
              }
            />
          )}
        />
      </div>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
            {`${total} promoção${total !== 1 ? 'ões' : ''}`}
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
        isOpen={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleConfirm}
        title={toggleTarget?.isActive ? 'Desativar promoção?' : 'Ativar promoção?'}
        description={`Esta promoção será ${toggleTarget?.isActive ? 'desativada' : 'ativada'} imediatamente no checkout.`}
        confirmText={isToggling ? 'Atualizando...' : 'Confirmar'}
      />

      <ConfirmDialog
        destructive
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title={`Excluir "${deleteTarget?.name}"?`}
        description="Esta ação não poderá ser desfeita. Se a promoção já foi utilizada em pedidos, a exclusão pode ser bloqueada."
        confirmText={isDeleting ? 'Excluindo...' : 'Excluir'}
      />
    </div>
  );
}
