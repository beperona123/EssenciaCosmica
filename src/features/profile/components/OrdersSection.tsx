import React from 'react';
import Link from 'next/link';
import { OrderData, ORDER_STATUS_LABELS, ORDER_STATUS_TEXT_COLOR, formatOrderDate } from '../schemas/orders.schema';
import { PROFILE_PATHS } from './ProfileSidebar';

/** Support contact — configurable per environment, digits only (no `+`). */
const SUPPORT_WHATSAPP = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '5511999999999';
import { Typography } from '@/reusable/ui/typography';
import { Button } from '@/reusable/ui/button';
import { ListPagination } from '@/reusable/ui/ListPagination';

interface OrdersSectionProps {
  orders: OrderData[];
  /** Pagination — all optional so existing callers/tests keep working unpaginated. */
  page?: number;
  totalPages?: number;
  limit?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  /** The list's own query (`page=&limit=`), carried into each order link so its back arrow returns here. */
  listQuery?: string;
  /** The first page hasn't arrived yet: say so, rather than "no orders yet". */
  isLoading?: boolean;
  /** Another page is loading: the list stays on screen, marked busy. */
  isFetching?: boolean;
}

export function OrdersSection({
  orders,
  page = 1,
  totalPages = 1,
  limit = 20,
  total = orders.length,
  onPageChange,
  onLimitChange,
  listQuery = '',
  isLoading = false,
  isFetching = false,
}: OrdersSectionProps) {
  const handleHelpClick = (orderId: string) => {
    const message = encodeURIComponent(`Olá, tive um problema com o meu pedido ${orderId}. Quero falar sobre ele.`);
    window.open(`https://wa.me/${SUPPORT_WHATSAPP}?text=${message}`, '_blank');
  };

  if (isLoading) {
    return (
      <div className="w-full flex flex-col items-center justify-center py-12">
        <Typography variant="body" color="light-bg">Carregando pedidos...</Typography>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="w-full flex flex-col items-center justify-center py-12">
        <Typography variant="body" color="light-bg">
          Você ainda não possui pedidos.
        </Typography>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-6 animate-in fade-in duration-300">
      <Typography variant="h3" className="mb-2">Meus Pedidos</Typography>

      <div
        data-testid="orders-list"
        aria-busy={isFetching}
        className={`flex flex-col gap-4 transition-opacity motion-reduce:transition-none ${isFetching ? 'opacity-60' : ''}`}
      >
        {orders.map((order) => (
          <div key={order.id} className="flex flex-col md:flex-row rounded-xl px-6 py-10 gap-4 bg-surface border-outline border rounded-[var(--radius)] items-center justify-between">
            {/* Left Column: ID and Status */}
            <div className="flex flex-col md:w-1/4">
              <Typography variant="h3">Pedido {order.id}</Typography>
              <Typography variant="body" className={`!text-md mt-1 ${ORDER_STATUS_TEXT_COLOR[order.status]}`}>
                {ORDER_STATUS_LABELS[order.status]}
              </Typography>
            </div>

            {/* Center Column: Products */}
            <div className="flex flex-col md:w-2/4 gap-2 border-y md:border-y-0 md:border-x border-outline/10 py-4 md:py-0 md:px-4">
              {order.products.map((p) => (
                <div key={p.productId} className="flex justify-between items-center">
                  <div className="flex flex-col gap-1">
                    <Typography variant="label" className="opacity-80">
                      {p.category}
                    </Typography>
                    <Typography variant="body" className="text-sm font-medium">
                      {p.name}
                    </Typography>
                  </div>
                  <Typography variant="body" className="text-xs text-black/60 font-bold ml-4">
                    {p.quantity}x
                  </Typography>
                </div>
              ))}
            </div>

            {/* Right Column: Totals and Actions */}
            <div className="flex flex-col md:w-1/4 md:items-end gap-3">
              <div className="flex flex-col md:items-end gap-1">
                <Typography variant="label" className="opacity-80">
                  Data do pedido: {formatOrderDate(order.date)}
                </Typography>
                <Typography variant="h2" as="span" className="mt-1 font-body">
                  R$ {order.total.toFixed(2).replace('.', ',')}
                </Typography>
              </div>
              <div className="flex flex-col md:flex-row gap-2 w-full md:w-auto">
                <Button variant="outline" onClick={() => handleHelpClick(order.id)} title="Ajuda">
                  Algum problema com o pedido?
                </Button>
                <Button asChild variant="modal" className="flex-1 md:flex-none">
                  <Link href={`${PROFILE_PATHS.orders}/${order.id}${listQuery ? `?${listQuery}` : ''}`}>Detalhes</Link>
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {onPageChange && onLimitChange && total > 0 && (
        <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
          <Typography as="span" variant="body" color="light-bg" className="text-sm">
            {`${total} pedido${total !== 1 ? 's' : ''}`}
          </Typography>
          <ListPagination
            page={page}
            totalPages={totalPages}
            limit={limit}
            onPageChange={onPageChange}
            onLimitChange={onLimitChange}
          />
        </div>
      )}
    </div>
  );
}
