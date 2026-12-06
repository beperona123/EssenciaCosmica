'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import axios from 'axios';
import '@/lib/httpClient';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { Button } from '@/reusable/ui/button';
import { Card } from '@/reusable/ui/card';
import { Typography } from '@/reusable/ui/typography';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/reusable/ui/select';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { appToast } from '@/lib/toast';

interface AdminTask {
  id: string;
  type: string;
  status: string;
  orderId: string | null;
  shipmentId: string | null;
  fiscalDocumentId: string | null;
  title: string;
  detail: string | null;
  createdAt: string;
}

const TYPE_OPTIONS = [
  { value: 'all', label: 'Todos os tipos' },
  { value: 'NFE_EMISSION_FAILED', label: 'Falha na emissão de NF-e' },
  { value: 'SHIPMENT_QUOTE_FAILED', label: 'Falha na cotação de frete' },
  { value: 'PACKING_NO_FIT', label: 'Sem embalagem compatível' },
  { value: 'WALLET_LOW_BALANCE', label: 'Saldo insuficiente na carteira' },
  { value: 'LABEL_CAP_REACHED', label: 'Limite de etiquetas atingido' },
  { value: 'SHIPMENT_EXCEPTION', label: 'Exceção no envio' },
  { value: 'SHIPMENT_RETURNED', label: 'Encomenda devolvida' },
  { value: 'FREIGHT_REESTIMATE_NEEDED', label: 'Reestimativa de frete necessária' },
  { value: 'PRE_SALE_ITEM_PENDING', label: 'Item ainda em pré-venda' },
  { value: 'PACKAGING_NOT_CONFIRMED', label: 'Embalagem não confirmada' },
  { value: 'BATCH_RESTOCK_BLOCKED', label: 'Lote esgotado recebeu unidades de volta' },
  { value: 'PAYMENT_ON_CANCELLED_ORDER', label: 'Pagamento em pedido cancelado' },
];

const STATUS_OPTIONS = [
  { value: 'OPEN', label: 'Abertas' },
  { value: 'RESOLVED', label: 'Resolvidas' },
  { value: 'DISMISSED', label: 'Descartadas' },
];

const COLUMNS = ['Tipo', 'Descrição', 'Pedido', 'Criada em', 'Ações'];

export default function AdminTasksPage() {
  const [tasks, setTasks] = useState<AdminTask[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(20);

  const load = useCallback(async (status: string, type: string, p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const params: Record<string, string | number> = { page: p, limit: l, status };
      if (type !== 'all') params.type = type;
      const res = await axios.get('/api/admin/tasks', { params });
      setTasks(res.data.data);
      setTotal(res.data.total);
    } catch {
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // `load` resets isLoading/isError before fetching (see above) — kicking off
    // the fetch on filter/page change, not reacting to an external system.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(statusFilter, typeFilter, page, limit);
  }, [statusFilter, typeFilter, page, limit, load]);

  const handleAction = async (id: string, status: 'RESOLVED' | 'DISMISSED') => {
    try {
      await axios.patch(`/api/admin/tasks/${id}`, { status });
      appToast.success(status === 'RESOLVED' ? 'Tarefa resolvida.' : 'Tarefa descartada.');
      await load(statusFilter, typeFilter, page, limit);
    } catch {
      appToast.error('Não foi possível atualizar a tarefa.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const typeLabel = (type: string) => TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type;

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Tarefas" />

      <div className="flex gap-3 flex-wrap">
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full text-umber border-umber sm:w-52" aria-label="Filtrar por status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full text-umber border-umber sm:w-64" aria-label="Filtrar por tipo">
            <SelectValue placeholder="Todos os tipos" />
          </SelectTrigger>
          <SelectContent>
            {TYPE_OPTIONS.map((t) => (
              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card className="border-umber bg-surface p-0 overflow-hidden">
        <AdminTable<AdminTask>
          columns={COLUMNS}
          data={tasks}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma tarefa encontrada."
          onRetry={() => load(statusFilter, typeFilter, page, limit)}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30" data-task-id={item.id}>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
                  {typeLabel(item.type)}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.title}
                </Typography>
                {item.detail && (
                  <Typography as="span" variant="body" color="light-bg" className="block text-xs text-umber/75">
                    {item.detail}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                {item.orderId ? (
                  <Link href={`/admin/orders/${item.orderId}`} className="underline text-sm text-umber">
                    {item.orderId.slice(0, 8)}…
                  </Link>
                ) : (
                  <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">—</Typography>
                )}
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                  {new Date(item.createdAt).toLocaleString('pt-BR')}
                </Typography>
              </TableCell>
              <TableCell>
                {item.status === 'OPEN' ? (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-umber"
                      onClick={() => handleAction(item.id, 'RESOLVED')}
                    >
                      <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                        Resolver
                      </Typography>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-umber"
                      onClick={() => handleAction(item.id, 'DISMISSED')}
                    >
                      <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                        Descartar
                      </Typography>
                    </Button>
                  </div>
                ) : (
                  <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                    {item.status === 'RESOLVED' ? 'Resolvida' : 'Descartada'}
                  </Typography>
                )}
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              data-task-id={item.id}
              title={typeLabel(item.type)}
              fields={[
                {
                  label: 'Descrição',
                  value: (
                    <>
                      {item.title}
                      {item.detail && <span className="block text-xs text-umber/75">{item.detail}</span>}
                    </>
                  ),
                },
                {
                  label: 'Pedido',
                  value: item.orderId ? (
                    <Link href={`/admin/orders/${item.orderId}`} className="inline-flex min-h-11 items-center underline">
                      {`${item.orderId.slice(0, 8)}…`}
                    </Link>
                  ) : (
                    '—'
                  ),
                },
                { label: 'Criada em', value: new Date(item.createdAt).toLocaleString('pt-BR') },
              ]}
              actions={
                item.status === 'OPEN' ? (
                  <>
                    <Button variant="outline" size="sm" className="min-h-11 border-umber" onClick={() => handleAction(item.id, 'RESOLVED')}>
                      <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                        Resolver
                      </Typography>
                    </Button>
                    <Button variant="outline" size="sm" className="min-h-11 border-umber" onClick={() => handleAction(item.id, 'DISMISSED')}>
                      <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                        Descartar
                      </Typography>
                    </Button>
                  </>
                ) : (
                  <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                    {item.status === 'RESOLVED' ? 'Resolvida' : 'Descartada'}
                  </Typography>
                )
              }
            />
          )}
        />
      </Card>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {`${total} tarefa${total !== 1 ? 's' : ''}`}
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
    </div>
  );
}
