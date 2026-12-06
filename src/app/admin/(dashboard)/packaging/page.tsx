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
import { Typography } from '@/reusable/ui/typography';
import { appToast } from '@/lib/toast';

interface PackagingOption {
  id: string;
  name: string;
  innerHeightMm: number;
  innerWidthMm: number;
  innerLengthMm: number;
  maxWeightGrams: number;
  emptyWeightGrams: number;
  isActive: boolean;
  sortOrder: number;
}

const COLUMNS = ['Nome', 'Dimensões internas (mm)', 'Peso máx. (g)', 'Tara (g)', 'Status', 'Ações'];

export default function PackagingListPage() {
  const router = useRouter();
  const [options, setOptions] = useState<PackagingOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<PackagingOption | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setIsError(false);
    try {
      const res = await axios.get('/api/admin/packaging');
      setOptions(res.data.data);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching data on mount is an approved effect use.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleToggleConfirm = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    try {
      await axios.patch(`/api/admin/packaging/${toggleTarget.id}`, { isActive: !toggleTarget.isActive });
      appToast.success(`Embalagem ${toggleTarget.isActive ? 'desativada' : 'ativada'} com sucesso.`);
      setToggleTarget(null);
      void load();
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao atualizar embalagem.'));
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Embalagens"
        actionLabel="+ Nova Embalagem"
        actionHref="/admin/packaging/new"
      />

      <div className="bg-surface rounded-lg border border-umber shadow-sm overflow-hidden">
        <AdminTable<PackagingOption>
          columns={COLUMNS}
          data={options}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma embalagem cadastrada."
          onRetry={load}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-medium text-umber">
                  {item.name}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {`${item.innerHeightMm} × ${item.innerWidthMm} × ${item.innerLengthMm}`}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.maxWeightGrams}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.emptyWeightGrams}
                </Typography>
              </TableCell>
              <TableCell>
                <StatusBadge status={item.isActive ? 'active' : 'inactive'} />
              </TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-umber"
                    onClick={() => router.push(`/admin/packaging/${item.id}`)}
                  >
                    <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                      Editar
                    </Typography>
                  </Button>
                  <Button
                    variant={item.isActive ? 'destructive' : 'success'}
                    size="sm"
                    onClick={() => setToggleTarget(item)}
                  >
                    {item.isActive ? 'Desativar' : 'Ativar'}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/packaging/${item.id}`}
              title={item.name}
              badge={<StatusBadge status={item.isActive ? 'active' : 'inactive'} />}
              fields={[
                { label: 'Dimensões (mm)', value: `${item.innerHeightMm} × ${item.innerWidthMm} × ${item.innerLengthMm}` },
                { label: 'Peso máx. (g)', value: item.maxWeightGrams },
                { label: 'Tara (g)', value: item.emptyWeightGrams },
              ]}
              actions={
                <Button
                  variant={item.isActive ? 'destructive' : 'success'}
                  size="sm"
                  className="min-h-11"
                  onClick={() => setToggleTarget(item)}
                >
                  {item.isActive ? 'Desativar' : 'Ativar'}
                </Button>
              }
            />
          )}
        />
      </div>

      <ConfirmDialog
        isOpen={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleConfirm}
        title={toggleTarget?.isActive ? 'Desativar embalagem?' : 'Ativar embalagem?'}
        description={
          toggleTarget?.isActive
            ? 'A embalagem deixará de ser considerada pelo solver de empacotamento, mas seus dados são preservados.'
            : 'A embalagem voltará a ser considerada pelo solver de empacotamento.'
        }
        confirmText={isToggling ? 'Salvando...' : 'Confirmar'}
      />
    </div>
  );
}
