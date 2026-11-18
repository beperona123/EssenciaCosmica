import { useCartStore } from './useCartStore';

describe('useCartStore', () => {
  beforeEach(() => {
    useCartStore.setState({
      items: [],
      checkoutCep: null,
      isCheckoutFlow: false,
      selectedAddressId: null,
      pendingOrder: null,
      isCartDrawerOpen: false,
    });
  });

  it('should initialize with empty state', () => {
    const state = useCartStore.getState();
    expect(state.items).toEqual([]);
    expect(state.checkoutCep).toBeNull();
    expect(state.isCheckoutFlow).toBe(false);
  });

  it('should add an item to the cart', () => {
    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 1
    });

    const state = useCartStore.getState();
    expect(state.items.length).toBe(1);
    expect(state.items[0].productId).toBe('1');
  });

  it('should increment quantity if item already exists', () => {
    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 1
    });

    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 2
    });

    const state = useCartStore.getState();
    expect(state.items.length).toBe(1);
    expect(state.items[0].quantity).toBe(3);
  });

  it('should remove an item from the cart', () => {
    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 1
    });

    useCartStore.getState().removeItem('1');
    expect(useCartStore.getState().items.length).toBe(0);
  });

  it('should update item quantity', () => {
    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 1
    });

    useCartStore.getState().updateQuantity('1', 5);
    expect(useCartStore.getState().items[0].quantity).toBe(5);
  });

  it('should clear the cart', () => {
    useCartStore.getState().addItem({
      productId: '1',
      name: 'Product 1',
      category: 'Cat 1',
      image: 'img.jpg',
      price: 100,
      quantity: 1
    });

    useCartStore.getState().clearCart();
    expect(useCartStore.getState().items.length).toBe(0);
  });

  it('should set checkout CEP', () => {
    useCartStore.getState().setCheckoutCep('12345678');
    expect(useCartStore.getState().checkoutCep).toBe('12345678');
  });

  it('should set isCheckoutFlow', () => {
    useCartStore.getState().setIsCheckoutFlow(true);
    expect(useCartStore.getState().isCheckoutFlow).toBe(true);
  });

  describe('cart drawer UI state', () => {
    it('initializes isCartDrawerOpen as false', () => {
      expect(useCartStore.getState().isCartDrawerOpen).toBe(false);
    });

    it('opens and closes the cart drawer', () => {
      useCartStore.getState().openCartDrawer();
      expect(useCartStore.getState().isCartDrawerOpen).toBe(true);

      useCartStore.getState().closeCartDrawer();
      expect(useCartStore.getState().isCartDrawerOpen).toBe(false);
    });

    it('does not persist isCartDrawerOpen in localStorage', () => {
      useCartStore.getState().openCartDrawer();
      const persisted = JSON.parse(window.localStorage.getItem('cart-storage') || '{}');
      expect(persisted.state?.isCartDrawerOpen).toBeUndefined();
    });
  });
  describe('pendingOrder (checkout-order-handoff: the order takes its lines out of the cart)', () => {
    const ITEM = { productId: '1', name: 'P', category: 'C', image: 'i', price: 10, quantity: 1 };
    /** Orders the cart's current lines, as checkout submits them. */
    const place = () =>
      useCartStore.getState().setPendingOrder(
        'ord-1',
        useCartStore.getState().items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      );

    it('a persisted state without it reads as no pending order', async () => {
      window.localStorage.setItem('cart-storage', JSON.stringify({ state: { items: [ITEM] }, version: 0 }));
      await useCartStore.persist.rehydrate();

      expect(useCartStore.getState().items).toHaveLength(1);
      expect(useCartStore.getState().pendingOrder).toBeNull();
    });

    it('is set on order creation and persisted', () => {
      useCartStore.getState().addItem(ITEM);
      place();

      expect(useCartStore.getState().pendingOrder).toMatchObject({ id: 'ord-1', expiresAt: null });
      const persisted = JSON.parse(window.localStorage.getItem('cart-storage')!);
      expect(persisted.state.pendingOrder).toMatchObject({ id: 'ord-1' });
    });

    it('records the Pix deadline for its own order only', () => {
      place();
      useCartStore.getState().notePendingOrderDeadline('other', '2030-01-01T00:00:00.000Z');
      expect(useCartStore.getState().pendingOrder?.expiresAt).toBeNull();

      useCartStore.getState().notePendingOrderDeadline('ord-1', '2030-01-01T00:00:00.000Z');
      expect(useCartStore.getState().pendingOrder?.expiresAt).toBe('2030-01-01T00:00:00.000Z');
    });

    it('clearCart() empties the cart and clears it', () => {
      useCartStore.getState().addItem(ITEM);
      place();

      useCartStore.getState().clearCart();

      expect(useCartStore.getState().items).toEqual([]);
      expect(useCartStore.getState().pendingOrder).toBeNull();
    });

    it('placing the order removes the ordered quantities at once; the rest stays', () => {
      useCartStore.getState().addItem({ ...ITEM, quantity: 3 });
      useCartStore.getState().addItem({ ...ITEM, productId: '2' });

      useCartStore.getState().setPendingOrder('ord-1', [{ productId: '1', quantity: 2 }, { productId: '2', quantity: 1 }]);

      expect(useCartStore.getState().items.map((i) => [i.productId, i.quantity])).toEqual([['1', 1]]);
      const persisted = JSON.parse(window.localStorage.getItem('cart-storage')!);
      expect(persisted.state.items.map((i: { productId: string }) => i.productId)).toEqual(['1']);
    });

    it('an explicit clear drops the notice and leaves the cart alone', () => {
      useCartStore.getState().addItem(ITEM);
      place();
      useCartStore.getState().addItem({ ...ITEM, productId: '2' });

      useCartStore.getState().clearPendingOrder();

      expect(useCartStore.getState().items.map((i) => i.productId)).toEqual(['2']);
      expect(useCartStore.getState().pendingOrder).toBeNull();
    });

    it.each(['PAYMENT_APPROVED', 'SEPARATING', 'SHIPPED', 'DELIVERED', 'REPLACED'])(
      'resolvePendingOrder with %s empties the cart',
      (status) => {
        useCartStore.getState().addItem(ITEM);
        place();

        useCartStore.getState().resolvePendingOrder('ord-1', status);

        expect(useCartStore.getState().items).toEqual([]);
        expect(useCartStore.getState().pendingOrder).toBeNull();
      },
    );

    it('records the lines that were submitted, not whatever the cart holds by the time the order returns', () => {
      useCartStore.getState().addItem({ ...ITEM, quantity: 3 });
      useCartStore.getState().setPendingOrder('ord-1', [{ productId: '1', quantity: 2 }]);

      expect(useCartStore.getState().pendingOrder?.lines).toEqual([{ productId: '1', quantity: 2 }]);
    });

    it('a paid order removes nothing more: items added while it was pending stay', () => {
      useCartStore.getState().addItem({ ...ITEM, quantity: 2 });
      place();
      useCartStore.getState().addItem({ ...ITEM, productId: '2' });
      useCartStore.getState().addItem({ ...ITEM, quantity: 1 });

      useCartStore.getState().resolvePendingOrder('ord-1', 'PAYMENT_APPROVED');

      expect(useCartStore.getState().items.map((i) => [i.productId, i.quantity])).toEqual([['2', 1], ['1', 1]]);
      expect(useCartStore.getState().pendingOrder).toBeNull();
    });

    it('resolvePendingOrder with CANCELLED clears the marker and does not put the lines back ("Comprar novamente" does)', () => {
      useCartStore.getState().addItem(ITEM);
      place();
      useCartStore.getState().addItem({ ...ITEM, productId: '2' });

      useCartStore.getState().resolvePendingOrder('ord-1', 'CANCELLED');

      expect(useCartStore.getState().items.map((i) => i.productId)).toEqual(['2']);
      expect(useCartStore.getState().pendingOrder).toBeNull();
    });

    it('resolvePendingOrder ignores another order and AWAITING_PAYMENT', () => {
      useCartStore.getState().addItem(ITEM);
      place();

      useCartStore.getState().addItem({ ...ITEM, productId: '2' });

      useCartStore.getState().resolvePendingOrder('ord-2', 'PAYMENT_APPROVED');
      useCartStore.getState().resolvePendingOrder('ord-1', 'AWAITING_PAYMENT');

      expect(useCartStore.getState().items.map((i) => i.productId)).toEqual(['2']);
      expect(useCartStore.getState().pendingOrder?.id).toBe('ord-1');
    });
  });
});
