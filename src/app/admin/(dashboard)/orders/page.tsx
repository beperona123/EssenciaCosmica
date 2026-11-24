'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { StatusBadge } from '@/features/admin/components/StatusBadge';
import { Button } from '@/reusable/ui/button';
import { Card } from '@/reusable/ui/card';
import { Checkbox } from '@/reusable/ui/checkbox';
import { Input } from '@/reusable/ui/input';
import { Typography } from '@/reusable/ui/typography';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/reusable/ui/select';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { ORDER_STATUSES, ORDER_STATUS_LABELS } from '@/lib/constants/order-status';
import { PENDING_NFE_STATE_LABELS, type PendingNfeState } from '@/services/fiscal/pending-nfe';
import { appToast } from '@/lib/toast';
import { apiErrorMessage } from '@/lib/httpError';
import { NewTabLink } from '@/reusable/ui/NewTabLink';

interface Order {
  id: string;
  userId: string;
  customerName: string;
  status: string;
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  createdAt: string;
  shipmentId?: string;
  packagingConfirmed?: boolean;
  nfeState?: PendingNfeState;
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'Todos os status' },
  ...ORDER_STATUSES.map((value) => ({ value, label: ORDER_STATUS_LABELS[value] })),
];

const COLUMNS = ['Código', 'Cliente', 'Data', 'Total', 'Status', 'Ações'];
const READY_TO_DISPATCH_COLUMNS = ['', ...COLUMNS];
const PENDING_NFE_COLUMNS = ['Código', 'Cliente', 'Data', 'Total', 'Status', 'NF-e', 'Ações'];

const PENDING_NFE_BADGE_CLASSES: Record<PendingNfeState, string> = {
  NONE: 'border-umber bg-transparent text-umber',
  PROCESSING: 'border-info bg-info-container text-info',
  ERROR: 'border-error bg-error-container text-error',
};

const brl = (n: number) =>
  Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function OrdersListPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(20);
  const [readyToDispatch, setReadyToDispatch] = useState(false);
  const [pendingNfe, setPendingNfe] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDispatching, setIsDispatching] = useState(false);
  const requestSeqRef = useRef(0);

  const load = useCallback(async (q: string, status: string, p: number, l: number, ready: boolean, pending: boolean) => {
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setIsError(false);
    try {
      const params: Record<string, string | number> = { page: p, limit: l, q };
      if (status !== 'all') params.status = status;
      if (ready) params.readyToDispatch = '1';
      if (pending) params.pendingNfe = '1';
      const res = await axios.get('/api/admin/orders', { params });
      if (seq !== requestSeqRef.current) return;
      setOrders(res.data.data);
      setTotal(res.data.total);
      setSelectedIds([]);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setIsError(true);
    } finally {
      if (seq === requestSeqRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(search, statusFilter, page, limit, readyToDispatch, pendingNfe), 300);
    return () => clearTimeout(t);
  }, [search, statusFilter, page, limit, readyToDispatch, pendingNfe, load]);

  const handleDispatchSelected = async () => {
    const shipmentIds = orders
      .filter((o) => selectedIds.includes(o.id) && o.shipmentId)
      .map((o) => o.shipmentId as string);
    if (shipmentIds.length === 0) return;

    setIsDispatching(true);
    try {
      const res = await axios.post('/api/admin/shipments/dispatch', { shipmentIds });
      const results: Array<{
        shipmentId: string;
        ok: boolean;
        error?: string;
        message?: string;
        actionUrl?: string;
        taskId?: string;
      }> = res.data.data;
      const okCount = results.filter((r) => r.ok).length;
      if (okCount === results.length) {
        appToast.success(`${okCount} envio(s) despachado(s) com sucesso.`);
      } else {
        const blocked = results.filter((r) => !r.ok);
        const orderMap = new Map(orders.map((o) => [o.shipmentId, o]));
        const shownBlocked = blocked.slice(0, 3);
        const remainingCount = blocked.length - shownBlocked.length;

        const errorContent = (
          <div className="flex flex-col gap-1.5 text-sm">
            <Typography as="span" variant="body" color="light-bg">
              {okCount > 0
                ? `${okCount} de ${results.length} envio(s) despachado(s); os seguintes pedidos ficaram bloqueados:`
                : `${blocked.length} envio(s) bloqueado(s):`}
            </Typography>
            <ul className="space-y-1 text-xs">
              {shownBlocked.map((r) => {
                const order = orderMap.get(r.shipmentId);
                const orderLabel = order ? `Pedido ${order.id}` : `Envio ${r.shipmentId}`;
                return (
                  <li key={r.shipmentId} className="flex flex-col">
                    <Typography as="span" variant="body" color="light-bg">
                      <strong className="font-semibold">{orderLabel}:</strong> {r.message ?? r.error ?? 'Bloqueado'}
                    </Typography>
                    {(r.actionUrl || r.taskId) && (
                      <div className="flex items-center gap-2 mt-0.5">
                        {r.actionUrl && (
                          <NewTabLink href={r.actionUrl} className="underline font-semibold">
                            Recarregar carteira
                          </NewTabLink>
                        )}
                        {r.taskId && (
                          <NewTabLink href={`/admin/tarefas?id=${r.taskId}`} className="underline font-semibold">
                            Ver tarefa
                          </NewTabLink>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {remainingCount > 0 && (
              <Typography as="span" variant="body" color="light-bg" className="text-xs opacity-80">
                {`e mais ${remainingCount} pedido(s)`}
              </Typography>
            )}
          </div>
        );
        appToast.error(errorContent);
      }
      await load(search, statusFilter, page, limit, readyToDispatch, pendingNfe);
    } catch (err: unknown) {
      appToast.error(apiErrorMessage(err, 'Erro ao despachar envios selecionados.'));
    } finally {
      setIsDispatching(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const tableColumns = readyToDispatch
    ? READY_TO_DISPATCH_COLUMNS
    : pendingNfe
      ? PENDING_NFE_COLUMNS
      : COLUMNS;

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Pedidos" />

      <div className="flex gap-3 flex-wrap items-center">
        <Input
          id="orders-search"
          variant="onLightBG"
          placeholder="Buscar por código..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="w-full text-umber border-umber sm:max-w-xs"
        />
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full text-umber border-umber sm:w-52" aria-label="Filtrar por status">
            <SelectValue placeholder="Todos os status" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={readyToDispatch}
            onCheckedChange={(checked) => {
              const next = checked === true;
              setReadyToDispatch(next);
              if (next) setPendingNfe(false);
              setPage(1);
            }}
          />
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            Pronto para despachar
          </Typography>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={pendingNfe}
            onCheckedChange={(checked) => {
              const next = checked === true;
              setPendingNfe(next);
              if (next) setReadyToDispatch(false);
              setPage(1);
            }}
          />
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            NF-e pendente
          </Typography>
        </label>
        {readyToDispatch && selectedIds.length > 0 && (
          <Button variant="default" size="sm" disabled={isDispatching} onClick={handleDispatchSelected}>
            <Typography
              as="span"
              variant="label"
              color="light-bg"
              className="text-[color:var(--color-text-on-image-dark)] normal-case tracking-normal"
            >
              {isDispatching ? 'Despachando...' : `Despachar selecionados (${selectedIds.length})`}
            </Typography>
          </Button>
        )}
      </div>

      <Card className="border-umber bg-surface p-0 overflow-hidden">
        <AdminTable<Order>
          columns={tableColumns}
          data={orders}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhum pedido encontrado."
          onRetry={() => load(search, statusFilter, page, limit, readyToDispatch, pendingNfe)}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/orders/${item.id}`}
              title={<span className="font-mono text-xs break-all">{item.id}</span>}
              badge={<StatusBadge status={item.status} />}
              leading={
                readyToDispatch ? (
                  <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                    <Checkbox
                      aria-label={`Selecionar pedido ${item.id}`}
                      checked={selectedIds.includes(item.id)}
                      onCheckedChange={(checked) => {
                        setSelectedIds((prev) =>
                          checked === true ? [...prev, item.id] : prev.filter((i) => i !== item.id),
                        );
                      }}
                    />
                  </label>
                ) : undefined
              }
              fields={[
                { label: 'Cliente', value: item.customerName },
                { label: 'Data', value: new Date(item.createdAt).toLocaleDateString('pt-BR') },
                { label: 'Total', value: brl(item.total) },
                ...(readyToDispatch && item.packagingConfirmed === false
                  ? [{ label: 'Embalagem', value: 'Pendente' }]
                  : []),
                ...(pendingNfe
                  ? [{ label: 'NF-e', value: PENDING_NFE_STATE_LABELS[item.nfeState ?? 'NONE'] }]
                  : []),
              ]}
            />
          )}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              {readyToDispatch && (
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      aria-label={`Selecionar pedido ${item.id}`}
                      checked={selectedIds.includes(item.id)}
                      onCheckedChange={(checked) => {
                        setSelectedIds((prev) =>
                          checked === true ? [...prev, item.id] : prev.filter((i) => i !== item.id),
                        );
                      }}
                    />
                    {item.packagingConfirmed === false && (
                      <Typography as="span" variant="body" color="light-bg" className="text-xs text-warning whitespace-nowrap">
                        Embalagem pendente
                      </Typography>
                    )}
                  </div>
                </TableCell>
              )}
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="font-mono text-[11px] break-all text-umber">
                  {item.id}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.customerName}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/70">
                  {new Date(item.createdAt).toLocaleDateString('pt-BR')}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-semibold text-umber">
                  {brl(item.total)}
                </Typography>
              </TableCell>
              <TableCell><StatusBadge status={item.status} /></TableCell>
              {pendingNfe && (
                <TableCell>
                  {(() => {
                    const state = item.nfeState ?? 'NONE';
                    return (
                      <Typography
                        as="span"
                        variant="label"
                        color="light-bg"
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium normal-case tracking-normal ${PENDING_NFE_BADGE_CLASSES[state]}`}
                      >
                        {PENDING_NFE_STATE_LABELS[state]}
                      </Typography>
                    );
                  })()}
                </TableCell>
              )}
              <TableCell>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-umber"
                  onClick={() => router.push(`/admin/orders/${item.id}`)}
                >
                  <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                    Abrir
                  </Typography>
                </Button>
              </TableCell>
            </TableRow>
          )}
        />
      </Card>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
            {`${total} pedido${total !== 1 ? 's' : ''}`}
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
