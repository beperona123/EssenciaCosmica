import axios from 'axios';
import { useCartStore } from '@/store/useCartStore';
import { rebuyOrder } from './rebuyOrder';

const mockPut = axios.put as jest.Mock;
const mockGet = axios.get as jest.Mock;

const LINE = { productId: 'p1', name: 'Óleo', category: 'Óleo', quantity: 2, unitPrice: 80, image: '/i.png' };
const OTHER = { productId: 'p2', name: 'Vela', category: 'Vela', quantity: 1, unitPrice: 40 };

describe('rebuyOrder (checkout-order-handoff)', () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], pendingOrder: null });
    mockPut.mockReset();
    mockGet.mockReset();
    mockGet.mockResolvedValue({ data: { holds: [] } });
  });

  it('merges the order lines into the cart and reserves them', async () => {
    useCartStore.setState({ items: [{ productId: 'p1', name: 'Óleo', category: 'Óleo', image: '', price: 80, quantity: 1 }] });
    mockPut.mockImplementation((_url: string, body: { quantity: number }) => Promise.resolve({ data: { granted: body.quantity } }));

    const outcome = await rebuyOrder('ord-1', [LINE, OTHER]);

    expect(outcome).toEqual({ kind: 'full' });
    expect(useCartStore.getState().items.map((i) => [i.productId, i.quantity])).toEqual([['p1', 3], ['p2', 1]]);
    expect(mockPut).toHaveBeenCalledWith('/api/cart/reservations', { productId: 'p1', quantity: 3 });
  });

  it('clears the notice only for the order being bought again', async () => {
    mockPut.mockImplementation((_url: string, body: { quantity: number }) => Promise.resolve({ data: { granted: body.quantity } }));
    const pending = (id: string) => ({ id, placedAt: '', expiresAt: null, lines: [] });

    useCartStore.setState({ pendingOrder: pending('ord-other') });
    await rebuyOrder('ord-1', [LINE]);
    expect(useCartStore.getState().pendingOrder?.id).toBe('ord-other');

    useCartStore.setState({ pendingOrder: pending('ord-1') });
    await rebuyOrder('ord-1', [LINE]);
    expect(useCartStore.getState().pendingOrder).toBeNull();
  });

  it('reports a line that could not be held and keeps the rest', async () => {
    mockPut.mockImplementation((_url: string, body: { productId: string; quantity: number }) =>
      Promise.resolve({ data: { granted: body.productId === 'p2' ? 0 : body.quantity } }),
    );

    const outcome = await rebuyOrder('ord-1', [LINE, OTHER]);

    expect(outcome).toMatchObject({ kind: 'partial', changes: [{ productId: 'p2', wanted: 1, granted: 0 }] });
    expect(useCartStore.getState().items.map((i) => i.productId)).toEqual(['p1']);
  });
});
