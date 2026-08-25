import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CartItem {
  productId: string;
  name: string;
  category: string;
  image: string;
  price: number;
  quantity: number;
}

interface CartState {
  items: CartItem[];
  checkoutCep: string | null;
  checkoutShippingCost: number | null;
  isCheckoutFlow: boolean;
  selectedAddressId: string | null;
  
  addItem: (item: CartItem) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setCheckoutCep: (cep: string | null) => void;
  setCheckoutShippingCost: (cost: number | null) => void;
  setIsCheckoutFlow: (isFlow: boolean) => void;
  setSelectedAddressId: (id: string | null) => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      checkoutCep: null,
      checkoutShippingCost: null,
      isCheckoutFlow: false,
      selectedAddressId: null,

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

      clearCart: () => set({ items: [] }),

      setCheckoutCep: (cep) => set({ checkoutCep: cep }),
      
      setCheckoutShippingCost: (cost) => set({ checkoutShippingCost: cost }),

      setIsCheckoutFlow: (isFlow) => set({ isCheckoutFlow: isFlow }),

      setSelectedAddressId: (id) => set({ selectedAddressId: id }),
    }),
    {
      name: 'cart-storage',
    }
  )
);
