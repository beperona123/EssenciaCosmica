import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { useCartReservations, resetCartReservations, ENDING_THRESHOLD_SECONDS } from './useCartReservations';
import { useCartStore } from '@/store/useCartStore';

// `axios` is mocked globally in jest.setup.ts.
const mockGet = axios.get as jest.Mock;
const mockPut = axios.put as jest.Mock;

const ENDPOINT = '/api/cart/reservations';

function ok(data: unknown) {
  return Promise.resolve({ data });
}
function httpError(status: number) {
  return Promise.reject({ response: { status, data: { error: 'down' } } });
}

const LINE = (productId: string, quantity: number) => ({
  productId, name: productId, category: 'c', image: 'i', price: 1, quantity,
});

beforeEach(() => {
  jest.useRealTimers();
  mockGet.mockReset();
  mockPut.mockReset();
  resetCartReservations();
  useCartStore.setState({ items: [] });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useCartReservations', () => {
  it('GETs the current holds on mount via axios', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));

    renderHook(() => useCartReservations());

    await waitFor(() => expect(mockGet).toHaveBeenCalledWith(ENDPOINT));
  });

  it('re-GETs on window focus', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));
    renderHook(() => useCartReservations());
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  });

  it('reserve() PUTs the line (url, body) and returns the grant', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b1', granted: 2, requested: 2, expiresAt: 'x', shortfall: 0 }),
    );

    const { result } = renderHook(() => useCartReservations());

    let grant!: Awaited<ReturnType<typeof result.current.reserve>>;
    await act(async () => {
      grant = await result.current.reserve({ productId: 'p1', quantity: 2 });
    });

    expect(grant).toMatchObject({ batchId: 'b1', granted: 2, shortfall: 0 });
    expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 2 });
  });

  it('records a shortfall when a grant is clamped', async () => {
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt: 'x' }], soonestExpiresAt: 'x' }),
    );
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b1', granted: 1, requested: 3, expiresAt: 'x', shortfall: 2 }),
    );

    const { result } = renderHook(() => useCartReservations());
    await act(async () => {
      await result.current.reserve({ productId: 'p1', quantity: 3 });
    });

    expect(result.current.shortfalls).toEqual([
      expect.objectContaining({ batchId: 'b1', productId: 'p1', short: 2 }),
    ]);
  });

  it('marks the store unavailable and rethrows with the status when a PUT fails', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));
    mockPut.mockReturnValueOnce(httpError(503));

    const { result } = renderHook(() => useCartReservations());

    await act(async () => {
      await expect(
        result.current.reserve({ productId: 'p1', quantity: 1 }),
      ).rejects.toMatchObject({ status: 503 });
    });
    expect(result.current.storeUnavailable).toBe(true);
  });

  it('marks the store unavailable when the mount GET fails', async () => {
    mockGet.mockReturnValue(httpError(500));

    const { result } = renderHook(() => useCartReservations());

    await waitFor(() => expect(result.current.storeUnavailable).toBe(true));
    expect(result.current.hasHolds).toBe(false);
  });

  it('counts secondsLeft down locally from soonestExpiresAt', async () => {
    const expiresAt = new Date(Date.now() + 10_000).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.secondsLeft).not.toBeNull());
    expect(result.current.secondsLeft).toBeLessThanOrEqual(10);
    expect(result.current.secondsLeft).toBeGreaterThan(7);
  });

  it('does NOT re-reserve on its own when the countdown reaches zero; status becomes unreserved', async () => {
    useCartStore.setState({ items: [LINE('p1', 2)] });
    const expiresAt = new Date(Date.now() + 900).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 2, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('ending'));

    await waitFor(() => expect(result.current.status).toBe('unreserved'), { timeout: 3000 });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('reports reserved / ending by the time left, using the server TTL', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    const far = new Date(Date.now() + 600_000).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt: far }], soonestExpiresAt: far, ttlSeconds: 900 }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('reserved'));
    expect(result.current.ttlSeconds).toBe(900);
    expect(ENDING_THRESHOLD_SECONDS).toBe(120);
  });

  it('a cart with items but no live holds is unreserved; an empty cart is idle', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
    useCartStore.setState({ items: [LINE('p1', 1)] });

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('unreserved'));

    act(() => {
      useCartStore.setState({ items: [] });
    });
    expect(result.current.status).toBe('idle');
  });

  it('reserveAgain() PUTs every cart line once and records shortfalls', async () => {
    useCartStore.setState({ items: [LINE('p1', 2), LINE('p2', 5)] });
    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
    mockPut.mockImplementation((_url, body) =>
      ok(
        body.productId === 'p2'
          ? { batchId: 'b2', granted: 3, requested: 5, expiresAt, shortfall: 2 }
          : { batchId: 'b1', granted: 2, requested: 2, expiresAt, shortfall: 0 },
      ),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('unreserved'));

    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 2, expiresAt }, { batchId: 'b2', quantity: 3, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );
    await act(async () => {
      await result.current.reserveAgain();
    });

    expect(mockPut).toHaveBeenCalledTimes(2);
    expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 2 });
    expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p2', quantity: 5 });
    expect(result.current.shortfalls).toEqual([
      expect.objectContaining({ productId: 'p2', short: 2, granted: 3 }),
    ]);
    expect(result.current.status).toBe('reserved');
  });

  it('reserving one line while unreserved also re-reserves the other lines', async () => {
    useCartStore.setState({ items: [LINE('p1', 1), LINE('p2', 1)] });
    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
    mockPut.mockImplementation((_url, body) =>
      ok({ batchId: `b-${body.productId}`, granted: body.quantity, requested: body.quantity, expiresAt, shortfall: 0 }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('unreserved'));

    await act(async () => {
      await result.current.reserve({ productId: 'p1', quantity: 2 });
    });

    expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 2 });
    expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p2', quantity: 1 });
    expect(mockPut).not.toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 1 });
  });

  it('reserveAgain() stays unavailable when a PUT failed, even if the holds GET succeeds', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
    mockPut.mockReturnValue(httpError(503));

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('unreserved'));

    await act(async () => {
      await result.current.reserveAgain();
    });

    expect(result.current.storeUnavailable).toBe(true);
    expect(result.current.status).toBe('unavailable');
  });

  it('stops re-rendering once the countdown reaches zero', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    const expiresAt = new Date(Date.now() + 900).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );

    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useCartReservations();
    });
    await waitFor(() => expect(result.current.status).toBe('unreserved'), { timeout: 3000 });

    const settled = renders;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 2200));
    });
    expect(renders).toBe(settled);
  });

  it('shares one state across consumers: a single GET on mount', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));

    renderHook(() => {
      useCartReservations();
      useCartReservations();
      return useCartReservations();
    });

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  });
});
