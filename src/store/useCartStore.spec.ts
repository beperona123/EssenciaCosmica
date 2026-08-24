import { useCartStore } from './useCartStore';

describe('useCartStore', () => {
  beforeEach(() => {
    useCartStore.setState({
      items: [],
      checkoutCep: null,
      isCheckoutFlow: false,
      selectedAddressId: null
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
});
