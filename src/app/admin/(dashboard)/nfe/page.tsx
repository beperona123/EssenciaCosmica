'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import '@/lib/httpClient';
import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { AdminTable } from '@/features/admin/components/AdminTable';
import { AdminListCard } from '@/features/admin/components/AdminListCard';
import { Button } from '@/reusable/ui/button';
import { Card } from '@/reusable/ui/card';
import { Input } from '@/reusable/ui/input';
import { Typography } from '@/reusable/ui/typography';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/reusable/ui/select';
import { TableCell, TableRow } from '@/reusable/ui/table';
import { ListPagination } from '@/reusable/ui/ListPagination';
import { NFE_STATUSES, NFE_STATUS_LABELS } from '@/lib/constants/nfe-status';
import { apiErrorMessage } from '@/lib/httpError';
import { appToast } from '@/lib/toast';

interface FiscalDocumentRow {
  id: string;
  orderId: string;
  numero: string | null;
  chave: string | null;
  status: string;
  authorizedAt: string | null;
  createdAt: string;
  customerName: string | null;
  customerEmail: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
}

interface Filters {
  orderId: string;
  customer: string;
  numero: string;
  chave: string;
  status: string;
  dateFrom: string;
  dateTo: string;
}

const EMPTY_FILTERS: Filters = {
  orderId: '', customer: '', numero: '', chave: '', status: 'all', dateFrom: '', dateTo: '',
};

const STATUS_OPTIONS = [
  { value: 'all', label: 'Todos os status' },
  ...NFE_STATUSES.map((value) => ({ value, label: NFE_STATUS_LABELS[value] })),
];

const NFE_STATUS_COLOR: Record<string, string> = {
  PENDING: 'text-umber/75',
  PROCESSING: 'text-info',
  AUTHORIZED: 'text-success',
  AUTHORIZATION_ERROR: 'text-error',
  CANCELLED: 'text-umber/75',
  DENIED: 'text-error',
  ERROR: 'text-error',
};

const COLUMNS = ['Número', 'Chave', 'Cliente', 'Pedido', 'Status', 'Data', 'Ações'];

export default function NfeSearchPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<FiscalDocumentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(20);

  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const load = useCallback(async (f: Filters, p: number, l: number) => {
    setIsLoading(true);
    setIsError(false);
    try {
      const params: Record<string, string | number> = { page: p, limit: l };
      if (f.orderId) params.orderId = f.orderId;
      if (f.customer) params.customer = f.customer;
      if (f.numero) params.numero = f.numero;
      if (f.chave) params.chave = f.chave;
      if (f.status !== 'all') params.status = f.status;
      if (f.dateFrom) params.dateFrom = f.dateFrom;
      if (f.dateTo) params.dateTo = f.dateTo;
      const res = await axios.get('/api/admin/nfe', { params });
      setDocs(res.data.data);
      setTotal(res.data.total);
    } catch (err: unknown) {
      setIsError(true);
      appToast.error(apiErrorMessage(err, 'Erro ao buscar notas fiscais.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void load(filters, page, limit); }, 300);
    return () => clearTimeout(t);
  }, [filters, page, limit, load]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Notas Fiscais" />

      <div className="flex gap-3 flex-wrap items-center">
        <Input
          id="nfe-order-search"
          variant="onLightBG"
          placeholder="Buscar por ID do pedido..."
          value={filters.orderId}
          onChange={(e) => setFilter('orderId', e.target.value)}
          className="w-full text-umber border-umber sm:max-w-xs"
        />
        <Input
          id="nfe-customer-search"
          variant="onLightBG"
          placeholder="Buscar por nome, e-mail ou CPF..."
          value={filters.customer}
          onChange={(e) => setFilter('customer', e.target.value)}
          className="w-full text-umber border-umber sm:max-w-xs"
        />
        <Input
          id="nfe-numero-search"
          variant="onLightBG"
          placeholder="Número da NF-e..."
          value={filters.numero}
          onChange={(e) => setFilter('numero', e.target.value)}
          className="w-full text-umber border-umber sm:max-w-[10rem]"
        />
        <Input
          id="nfe-chave-search"
          variant="onLightBG"
          placeholder="Chave de acesso..."
          value={filters.chave}
          onChange={(e) => setFilter('chave', e.target.value)}
          className="w-full text-umber border-umber sm:max-w-xs"
        />
        <Select value={filters.status} onValueChange={(v) => setFilter('status', v)}>
          <SelectTrigger className="w-full text-umber border-umber sm:w-52" aria-label="Filtrar por status">
            <SelectValue placeholder="Todos os status" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          variant="onLightBG"
          aria-label="Data inicial"
          value={filters.dateFrom}
          onChange={(e) => setFilter('dateFrom', e.target.value)}
          className="w-40 text-umber border-umber"
        />
        <Input
          type="date"
          variant="onLightBG"
          aria-label="Data final"
          value={filters.dateTo}
          onChange={(e) => setFilter('dateTo', e.target.value)}
          className="w-40 text-umber border-umber"
        />
      </div>

      <Card className="border-umber bg-surface p-0 overflow-hidden">
        <AdminTable<FiscalDocumentRow>
          columns={COLUMNS}
          data={docs}
          isLoading={isLoading}
          isError={isError}
          emptyLabel="Nenhuma nota fiscal encontrada."
          onRetry={() => load(filters, page, limit)}
          renderRow={(item) => (
            <TableRow key={item.id} className="hover:bg-surface-container/30">
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm font-mono text-umber">
                  {item.numero ?? '—'}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs font-mono text-umber/75 break-all">
                  {item.chave ?? '—'}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber">
                  {item.customerName ?? '—'}
                </Typography>
              </TableCell>
              <TableCell>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-umber"
                  onClick={() => router.push(`/admin/orders/${item.orderId}`)}
                >
                  <Typography as="span" variant="label" color="light-bg" className="text-umber normal-case tracking-normal">
                    Ver pedido
                  </Typography>
                </Button>
              </TableCell>
              <TableCell>
                <Typography
                  as="span"
                  variant="body"
                  color="light-bg"
                  className={`text-sm font-medium ${NFE_STATUS_COLOR[item.status] ?? 'text-umber'}`}
                >
                  {NFE_STATUS_LABELS[item.status as keyof typeof NFE_STATUS_LABELS] ?? item.status}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography as="span" variant="body" color="light-bg" className="text-xs text-umber/75">
                  {new Date(item.authorizedAt ?? item.createdAt).toLocaleDateString('pt-BR')}
                </Typography>
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-3 flex-wrap">
                  {item.danfeUrl && (
                    <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
                      <a href={item.danfeUrl} target="_blank" rel="noreferrer">Ver DANFE</a>
                    </Typography>
                  )}
                  {item.xmlUrl && (
                    <Typography asChild variant="body" color="light-bg" className="text-sm text-umber underline hover:opacity-80">
                      <a href={item.xmlUrl} target="_blank" rel="noreferrer">Ver XML</a>
                    </Typography>
                  )}
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(item) => (
            <AdminListCard
              key={item.id}
              href={`/admin/orders/${item.orderId}`}
              title={`NF-e ${item.numero ?? '—'}`}
              badge={
                <Typography
                  as="span"
                  variant="body"
                  color="light-bg"
                  className={`text-sm font-medium ${NFE_STATUS_COLOR[item.status] ?? 'text-umber'}`}
                >
                  {NFE_STATUS_LABELS[item.status as keyof typeof NFE_STATUS_LABELS] ?? item.status}
                </Typography>
              }
              fields={[
                { label: 'Cliente', value: item.customerName ?? '—' },
                { label: 'Data', value: new Date(item.authorizedAt ?? item.createdAt).toLocaleDateString('pt-BR') },
                { label: 'Chave', value: <span className="font-mono text-xs break-all">{item.chave ?? '—'}</span> },
              ]}
              actions={
                <>
                  {item.danfeUrl && (
                    <Typography asChild variant="body" color="light-bg" className="inline-flex min-h-11 items-center text-sm text-umber underline hover:opacity-80">
                      <a href={item.danfeUrl} target="_blank" rel="noreferrer">Ver DANFE</a>
                    </Typography>
                  )}
                  {item.xmlUrl && (
                    <Typography asChild variant="body" color="light-bg" className="inline-flex min-h-11 items-center text-sm text-umber underline hover:opacity-80">
                      <a href={item.xmlUrl} target="_blank" rel="noreferrer">Ver XML</a>
                    </Typography>
                  )}
                </>
              }
            />
          )}
        />
      </Card>

      {total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm text-umber/75">
            {`${total} nota${total !== 1 ? 's' : ''} fiscal${total !== 1 ? 'is' : ''}`}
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
