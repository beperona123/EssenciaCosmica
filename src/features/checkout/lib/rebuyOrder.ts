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

// Mescla os itens do pedido cancelado no carrinho e re-reserva o carrinho inteiro, publicando ajustes para o diálogo em /carrinho
export async function rebuyOrder(orderId: string, lines: readonly RebuyLine[]): Promise<ReserveAgainOutcome> {
  const cart = useCartStore.getState();
  // Limpa pendingOrder apenas se for o próprio pedido cancelado, preservando outro pedido pendente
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
