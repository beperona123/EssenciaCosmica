import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PAID_ORDER_STATUSES } from '@/lib/constants/order-status';

export interface CartItem {
  productId: string;
  name: string;
  category: string;
  image: string;
  price: number;
  quantity: number;
}

/**
 * The order placed from this cart that still awaits payment
 * (cart-stock-reservation "Placing an order releases that cart's holds").
 * While it is set the cart's items belong to that order, so no expiry dialog
 * asks to reserve them again. `expiresAt` is the Pix deadline, known once the
 * charge is issued; `lines` is what was ordered, so paying removes only that.
 */
export interface PendingOrder {
  id: string;
  placedAt: string;
  expiresAt: string | null;
  lines: Array<{ productId: string; quantity: number }>;
}

/** Paid, or paid and since replaced: the order took the cart for good. */
const SETTLED_ORDER_STATUSES: readonly string[] = [...PAID_ORDER_STATUSES, 'REPLACED'];

interface CartState {
  items: CartItem[];
  checkoutCep: string | null;
  checkoutShippingCost: number | null;
  isCheckoutFlow: boolean;
  selectedAddressId: string | null;
  pendingOrder: PendingOrder | null;
  isCartDrawerOpen: boolean;

  openCartDrawer: () => void;
  closeCartDrawer: () => void;
  addItem: (item: CartItem) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  /** Empties the cart, which also ends any pending order's claim on it. */
  clearCart: () => void;
  setCheckoutCep: (cep: string | null) => void;
  setCheckoutShippingCost: (cost: number | null) => void;
  setIsCheckoutFlow: (isFlow: boolean) => void;
  setSelectedAddressId: (id: string | null) => void;
  /** `lines` (as submitted) were just ordered as `orderId`. */
  setPendingOrder: (orderId: string, lines: PendingOrder['lines']) => void;
  /** Records the Pix deadline, only for the order the cart is waiting on. */
  notePendingOrderDeadline: (orderId: string, expiresAt: string) => void;
  clearPendingOrder: () => void;
  /**
   * Applies a read of the pending order: paid removes the ordered quantities
   * (items added since stay), cancelled hands the cart back as it is.
   */
  resolvePendingOrder: (orderId: string, status: string) => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      checkoutCep: null,
      checkoutShippingCost: null,
      isCheckoutFlow: false,
      selectedAddressId: null,
      pendingOrder: null,
      isCartDrawerOpen: false,

      openCartDrawer: () => set({ isCartDrawerOpen: true }),
      closeCartDrawer: () => set({ isCartDrawerOpen: false }),

      addItem: (item) => set((state) => {
        const existingItem = state.items.find((i) => i.productId === item.productId);
        if (existingItem) {
          return {
            items: state.items.map((i) =>
              i.productId === item.productId
                ? { ...i, quantity: i.quantity + item.quantity }
                : i
            ),
          };
        }
        return { items: [...state.items, item] };
      }),

      removeItem: (productId) => set((state) => ({
        items: state.items.filter((i) => i.productId !== productId),
      })),

      updateQuantity: (productId, quantity) => set((state) => ({
        items: state.items.map((i) =>
          i.productId === productId ? { ...i, quantity } : i
        ),
      })),

      clearCart: () => set({ items: [], pendingOrder: null }),

      setCheckoutCep: (cep) => set({ checkoutCep: cep }),

      setCheckoutShippingCost: (cost) => set({ checkoutShippingCost: cost }),

      setIsCheckoutFlow: (isFlow) => set({ isCheckoutFlow: isFlow }),

      setSelectedAddressId: (id) => set({ selectedAddressId: id }),

      setPendingOrder: (orderId, lines) =>
        set({ pendingOrder: { id: orderId, placedAt: new Date().toISOString(), expiresAt: null, lines } }),

      notePendingOrderDeadline: (orderId, expiresAt) => {
        const { pendingOrder } = get();
        if (pendingOrder?.id === orderId) set({ pendingOrder: { ...pendingOrder, expiresAt } });
      },

      clearPendingOrder: () => set({ pendingOrder: null }),

      resolvePendingOrder: (orderId, status) => {
        const { pendingOrder, items } = get();
        if (pendingOrder?.id !== orderId) return;
        if (SETTLED_ORDER_STATUSES.includes(status)) {
          const ordered = new Map(pendingOrder.lines.map((l) => [l.productId, l.quantity]));
          set({
            items: items
              .map((i) => ({ ...i, quantity: i.quantity - (ordered.get(i.productId) ?? 0) }))
              .filter((i) => i.quantity > 0),
            pendingOrder: null,
          });
        } else if (status === 'CANCELLED') {
          set({ pendingOrder: null });
        }
      },
    }),
    {
      // A cart persisted before `pendingOrder` existed keeps the initial
      // `null`: the default shallow merge only overrides keys it has.
      name: 'cart-storage',
      partialize: (state) => ({
        items: state.items,
        checkoutCep: state.checkoutCep,
        checkoutShippingCost: state.checkoutShippingCost,
        isCheckoutFlow: state.isCheckoutFlow,
        selectedAddressId: state.selectedAddressId,
        pendingOrder: state.pendingOrder,
      }),
    }
  )
);
