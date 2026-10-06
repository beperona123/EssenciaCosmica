"use client";

import React from 'react';
import axios from 'axios';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { OrdersSection } from '../components/OrdersSection';
import { mapApiOrder, ApiOrder } from '../data/mapApiOrder';
import { OrderData } from '../schemas/orders.schema';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';

const DEFAULT_LIMIT = 20;

function positiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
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
  const limit = positiveInt(searchParams.get('limit'), DEFAULT_LIMIT);

  const [orders, setOrders] = React.useState<OrderData[]>([]);
  const [total, setTotal] = React.useState(0);
  const [hasError, setHasError] = React.useState(false);

  const loadOrders = React.useCallback(() => {
    setHasError(false);
    axios.get('/api/orders', { params: { page, limit } })
      .then((res) => {
        setOrders((res.data.data as ApiOrder[]).map(mapApiOrder));
        setTotal(res.data.total);
      })
      .catch(() => setHasError(true));
  }, [page, limit]);

  React.useEffect(() => {
    // Data fetch; `loadOrders` only calls its own setters.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadOrders();
  }, [loadOrders]);

  const goTo = (nextPage: number, nextLimit: number) => {
    const params = new URLSearchParams();
    if (nextPage !== 1) params.set('page', String(nextPage));
    if (nextLimit !== DEFAULT_LIMIT) params.set('limit', String(nextLimit));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  };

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
    />
  );
}
