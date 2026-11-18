import { useCartStore } from '@/store/useCartStore';
import { reserveAgain, type ReserveAgainOutcome } from '../hooks/useCartReservations';

export interface RebuyLine {
  productId: string;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  image?: string;
}

/**
 * `checkout-order-handoff` "A cancelled order can be bought again": merges the
 * order's lines into the cart, then reserves the whole cart the way "Reservar
 * novamente" does, so a line that can't be held is lowered or removed and
 * reported (the outcome is published for the dialog on `/carrinho`).
 */
export async function rebuyOrder(orderId: string, lines: readonly RebuyLine[]): Promise<ReserveAgainOutcome> {
  const cart = useCartStore.getState();
  // The cancelled order no longer awaits payment; another pending order keeps its notice.
  if (cart.pendingOrder?.id === orderId) cart.clearPendingOrder();
  for (const line of lines) {
    cart.addItem({
      productId: line.productId,
      name: line.name,
      category: line.category,
      image: line.image ?? '',
      price: line.unitPrice,
      quantity: line.quantity,
    });
  }
  return reserveAgain();
}
