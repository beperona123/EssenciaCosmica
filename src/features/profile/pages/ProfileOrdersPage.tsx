"use client";

import React from 'react';
import axios from 'axios';
import '@/lib/httpClient';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { OrdersSection } from '../components/OrdersSection';
import { mapApiOrder, ApiOrder } from '../data/mapApiOrder';
import { OrderData } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { DEFAULT_LIMIT_OPTIONS } from '@/reusable/ui/ListPagination';

const DEFAULT_LIMIT = 20;

function positiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Aceita apenas tamanhos oferecidos no seletor (dentro do limite 100 da API) para manter cliente e API alinhados
function pageSize(value: string | null): number {
  const parsed = positiveInt(value, DEFAULT_LIMIT);
  return DEFAULT_LIMIT_OPTIONS.includes(parsed) ? parsed : DEFAULT_LIMIT;
}

function listQueryFor(page: number, limit: number): string {
  const params = new URLSearchParams();
  if (page !== 1) params.set('page', String(page));
  if (limit !== DEFAULT_LIMIT) params.set('limit', String(limit));
  return params.toString();
}

// Mantém página e tamanho na URL (?page=&limit=) para preservar a posição ao voltar de um pedido
export function ProfileOrdersPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const page = positiveInt(searchParams.get('page'), 1);
  const limit = pageSize(searchParams.get('limit'));

  const [orders, setOrders] = React.useState<OrderData[]>([]);
  const [total, setTotal] = React.useState(0);
  const [hasError, setHasError] = React.useState(false);
  // Só a primeira carga substitui a lista por loading; trocas de página mantêm a lista e o foco de teclado na tela
  const [hasLoaded, setHasLoaded] = React.useState(false);
  const [isFetching, setIsFetching] = React.useState(true);
  // Query da página atualmente exibida para cada linha voltar à página certa e não a uma ainda carregando
  const [shownQuery, setShownQuery] = React.useState('');
  // Descarta respostas antigas fora de ordem para só a requisição mais recente atualizar a lista
  const latestRequest = React.useRef(0);

  const goTo = React.useCallback((nextPage: number, nextLimit: number) => {
    const query = listQueryFor(nextPage, nextLimit);
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [router, pathname]);

  const loadOrders = React.useCallback(() => {
    setHasError(false);
    setIsFetching(true);
    const request = ++latestRequest.current;
    axios.get('/api/orders', { params: { page, limit } })
      .then((res) => {
        if (request !== latestRequest.current) return;
        const nextTotal: number = res.data.total;
        const lastPage = Math.max(1, Math.ceil(nextTotal / limit));
        // A stale or bookmarked page past the end: go to the last one instead.
        if (page > lastPage) {
          goTo(lastPage, limit);
          return;
        }
        setOrders((res.data.data as ApiOrder[]).map(mapApiOrder));
        setTotal(nextTotal);
        setShownQuery(listQueryFor(page, limit));
        setHasLoaded(true);
        setIsFetching(false);
      })
      .catch(() => {
        if (request !== latestRequest.current) return;
        setHasError(true);
        setIsFetching(false);
      });
  }, [page, limit, goTo]);

  React.useEffect(() => {
    // Data fetch; `loadOrders` only calls its own setters.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadOrders();
  }, [loadOrders]);

  if (hasError) {
    return (
      <div className="w-full flex flex-col items-center justify-center py-12 gap-4">
        <Typography variant="body" color="light-bg">
          Não foi possível carregar seus pedidos.
        </Typography>
        <Button variant="outline" onClick={loadOrders}>Tentar novamente</Button>
      </div>
    );
  }

  return (
    <OrdersSection
      orders={orders}
      page={page}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      limit={limit}
      total={total}
      onPageChange={(next) => goTo(next, limit)}
      onLimitChange={(next) => goTo(1, next)}
      listQuery={shownQuery}
      isLoading={!hasLoaded}
      isFetching={isFetching}
    />
  );
}
