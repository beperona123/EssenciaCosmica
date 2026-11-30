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
import { useTransitionReady } from '@/reusable/providers/TransitionProvider';

const DEFAULT_LIMIT = 20;

function positiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** `?limit=` only when the selector offers it (all within the API's max of 100), so client and API page alike. */
function pageSize(value: string | null): number {
  const parsed = positiveInt(value, DEFAULT_LIMIT);
  return DEFAULT_LIMIT_OPTIONS.includes(parsed) ? parsed : DEFAULT_LIMIT;
}

/** The list's own query for a page and size, defaults left out (`page=2&limit=50`). */
function listQueryFor(page: number, limit: number): string {
  const params = new URLSearchParams();
  if (page !== 1) params.set('page', String(page));
  if (limit !== DEFAULT_LIMIT) params.set('limit', String(limit));
  return params.toString();
}

/**
 * `/perfil/pedidos`: the buyer's orders, a page at a time. The page and page
 * size live in the URL (`?page=&limit=`), so returning from an order keeps the
 * page the buyer was on (profile-routes-and-order-payment D2).
 */
export function ProfileOrdersPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const page = positiveInt(searchParams.get('page'), 1);
  const limit = pageSize(searchParams.get('limit'));

  const [orders, setOrders] = React.useState<OrderData[]>([]);
  const [total, setTotal] = React.useState(0);
  const [hasError, setHasError] = React.useState(false);
  // Only the first load replaces the list with "Carregando pedidos...": later
  // page changes keep the list and its pagination (and keyboard focus) on screen.
  const [hasLoaded, setHasLoaded] = React.useState(false);
  // A later page is on its way: the list stays, marked busy.
  const [isFetching, setIsFetching] = React.useState(true);
  // The query of the page actually on screen, so each row links back to it
  // (not to a page still loading).
  const [shownQuery, setShownQuery] = React.useState('');
  // Only the latest request may update the list (a slower, older one is dropped).
  const latestRequest = React.useRef(0);

  useTransitionReady(hasLoaded || hasError);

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
