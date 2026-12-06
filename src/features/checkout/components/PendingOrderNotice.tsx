import React from 'react';
import { Typography } from '@/reusable/ui/typography';
import { TransitionLink as Link } from '@/reusable/ui/TransitionLink';
import { useCartStore } from '@/store/useCartStore';

/**
 * `checkout-order-handoff`: the last order took its lines out of the cart and
 * still awaits payment. The cart is free for a new purchase; this only points
 * the buyer back to that order's payment.
 */
export function PendingOrderNotice() {
  const { pendingOrder } = useCartStore();
  if (!pendingOrder) return null;
  return (
    <div className="flex flex-col items-center gap-1 text-center" data-testid="pending-order-notice">
      <Typography variant="body" color="light-bg" className="!text-sm font-medium">
        Seu último pedido está esperando por você
      </Typography>
      <Link href={`/perfil/pedidos/${pendingOrder.id}`} className="underline underline-offset-2">
        <Typography as="span" variant="body" color="light-bg" className="!text-sm">Pagar pedido</Typography>
      </Link>
    </div>
  );
}
