import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { useCartReservations, resetCartReservations, ENDING_THRESHOLD_SECONDS, type ReserveAgainOutcome } from './useCartReservations';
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
  it('does NOT fetch /api/cart/reservations on mount or attach a focus listener when the cart is empty', async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));
    const addListenerSpy = jest.spyOn(window, 'addEventListener');
    try {
      renderHook(() => useCartReservations());
      await new Promise((r) => setTimeout(r, 20));

      expect(mockGet).not.toHaveBeenCalled();
      expect(addListenerSpy.mock.calls.some(([type]) => type === 'focus')).toBe(false);

      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(mockGet).not.toHaveBeenCalled();
    } finally {
      addListenerSpy.mockRestore();
    }
  });

  it('GETs the current holds on mount via axios when the cart has items', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));

    renderHook(() => useCartReservations());

    await waitFor(() => expect(mockGet).toHaveBeenCalledWith(ENDPOINT));
  });

  it('re-GETs on window focus when the cart has items, throttled to ~30s', async () => {
    jest.useFakeTimers();
    try {
      useCartStore.setState({ items: [LINE('p1', 1)] });
      mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null }));
      renderHook(() => useCartReservations());
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGet).toHaveBeenCalledTimes(1);

      // Immediate focus within 30s is throttled.
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await Promise.resolve();
      });
      expect(mockGet).toHaveBeenCalledTimes(1);

      // Focus after 30s triggers a refetch.
      await act(async () => {
        jest.advanceTimersByTime(30_000);
        window.dispatchEvent(new Event('focus'));
        await Promise.resolve();
      });
      expect(mockGet).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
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
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('first line into an empty cart re-reads the holds', async () => {
    useCartStore.setState({ items: [] });

    const { result } = renderHook(() => useCartReservations());
    expect(mockGet).not.toHaveBeenCalled();

    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b1', granted: 1, requested: 1, expiresAt, shortfall: 0 }),
    );

    await act(async () => {
      await result.current.reserve({ productId: 'p1', quantity: 1 });
    });

    act(() => {
      useCartStore.getState().addItem(LINE('p1', 1));
    });

    expect(mockGet).toHaveBeenCalled();
    expect(result.current.status).toBe('reserved');
  });

  it('buying again right after a paid order re-reads the holds', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    mockGet.mockReturnValueOnce(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));

    act(() => {
      useCartStore.getState().clearCart();
    });

    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    mockGet.mockReturnValueOnce(
      ok({ holds: [{ batchId: 'b2', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
    );
    mockPut.mockReturnValueOnce(
      ok({ batchId: 'b2', granted: 1, requested: 1, expiresAt, shortfall: 0 }),
    );

    await act(async () => {
      await result.current.reserve({ productId: 'p2', quantity: 1 });
    });

    act(() => {
      useCartStore.getState().addItem(LINE('p2', 1));
    });

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('reserved');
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
    useCartStore.setState({ items: [LINE('p1', 1)] });
    mockGet.mockReturnValue(httpError(500));

    const { result } = renderHook(() => useCartReservations());

    await waitFor(() => expect(result.current.storeUnavailable).toBe(true));
    expect(result.current.hasHolds).toBe(false);
  });

  it('counts secondsLeft down locally from soonestExpiresAt', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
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

  it('defaults ttlSeconds to 1800 when omitted by the endpoint', async () => {
    useCartStore.setState({ items: [LINE('p1', 1)] });
    const far = new Date(Date.now() + 600_000).toISOString();
    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt: far }], soonestExpiresAt: far }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('reserved'));
    expect(result.current.ttlSeconds).toBe(1800);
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

  it("reports expiryReason as 'returned' when the first read has no holds", async () => {
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
    useCartStore.setState({ items: [LINE('p1', 1)] });

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.status).toBe('unreserved'));

    expect((result.current as { expiryReason?: string }).expiryReason).toBe('returned');
  });

  it("reports expiryReason as 'expired' after a read with live holds whose countdown reaches zero", async () => {
    jest.useFakeTimers();
    try {
      useCartStore.setState({ items: [LINE('p1', 1)] });
      const expiresAt = new Date(Date.now() + 5000).toISOString();
      mockGet.mockReturnValue(
        ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
      );

      const { result } = renderHook(() => useCartReservations());
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(result.current.status).toBe('ending');

      await act(async () => {
        await jest.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.status).toBe('unreserved');
      expect((result.current as { expiryReason?: string }).expiryReason).toBe('expired');
    } finally {
      jest.useRealTimers();
    }
  });

  it("reports expiryReason as 'expired' when a later focus read finds them gone", async () => {
    jest.useFakeTimers();
    try {
      useCartStore.setState({ items: [LINE('p1', 1)] });
      const expiresAt = new Date(Date.now() + 600_000).toISOString();
      mockGet.mockReturnValueOnce(
        ok({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
      );

      const { result } = renderHook(() => useCartReservations());
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.status).toBe('reserved');

      mockGet.mockReturnValueOnce(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
      await act(async () => {
        jest.advanceTimersByTime(30_000);
        window.dispatchEvent(new Event('focus'));
        await Promise.resolve();
      });

      expect(result.current.status).toBe('unreserved');
      expect((result.current as { expiryReason?: string }).expiryReason).toBe('expired');
    } finally {
      jest.useRealTimers();
    }
  });

  describe('reserveAgain() outcome', () => {
    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    const grant = (granted: Record<string, number>) => (_url: string, body: { productId: string; quantity: number }) =>
      ok({
        batchId: `b-${body.productId}`,
        granted: Math.min(granted[body.productId] ?? body.quantity, body.quantity),
        requested: body.quantity,
        expiresAt: granted[body.productId] === 0 ? null : expiresAt,
        shortfall: Math.max(0, body.quantity - (granted[body.productId] ?? body.quantity)),
      });

    async function mountUnreserved() {
      mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
      const hook = renderHook(() => useCartReservations());
      await waitFor(() => expect(hook.result.current.status).toBe('unreserved'));
      return hook;
    }

    it('full: PUTs every cart line once and leaves the cart alone', async () => {
      useCartStore.setState({ items: [LINE('p1', 2), LINE('p2', 5)] });
      mockPut.mockImplementation(grant({}));
      const { result } = await mountUnreserved();
      mockGet.mockReturnValue(
        ok({ holds: [{ batchId: 'b-p1', quantity: 2, expiresAt }, { batchId: 'b-p2', quantity: 5, expiresAt }], soonestExpiresAt: expiresAt, ttlSeconds: 900 }),
      );

      let outcome!: ReserveAgainOutcome;
      await act(async () => {
        outcome = await result.current.reserveAgain();
      });

      expect(outcome).toEqual({ kind: 'full' });
      expect(mockPut).toHaveBeenCalledTimes(2);
      expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 2 });
      expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p2', quantity: 5 });
      expect(useCartStore.getState().items.map((i) => i.quantity)).toEqual([2, 5]);
      expect(result.current.status).toBe('reserved');
      expect(result.current.lastOutcome).toBeNull();
    });

    it('partial: lowers short lines, removes zero-granted ones, and publishes the changes', async () => {
      useCartStore.setState({ items: [LINE('p1', 3), LINE('p2', 1), LINE('p3', 1)] });
      mockPut.mockImplementation(grant({ p1: 1, p2: 0 }));
      const { result } = await mountUnreserved();

      let outcome!: ReserveAgainOutcome;
      await act(async () => {
        outcome = await result.current.reserveAgain();
      });

      const expected = {
        kind: 'partial',
        changes: [
          { productId: 'p1', name: 'p1', wanted: 3, granted: 1 },
          { productId: 'p2', name: 'p2', wanted: 1, granted: 0 },
        ],
      };
      expect(outcome).toEqual(expected);
      expect(useCartStore.getState().items.map((i) => [i.productId, i.quantity])).toEqual([['p1', 1], ['p3', 1]]);
      expect(result.current.lastOutcome).toEqual(expected);
    });

    it('soldOut: nothing granted on any line empties the cart', async () => {
      useCartStore.setState({ items: [LINE('p1', 2), LINE('p2', 1)] });
      mockPut.mockImplementation(grant({ p1: 0, p2: 0 }));
      const { result } = await mountUnreserved();

      let outcome!: ReserveAgainOutcome;
      await act(async () => {
        outcome = await result.current.reserveAgain();
      });

      expect(outcome).toEqual({ kind: 'soldOut' });
      expect(useCartStore.getState().items).toEqual([]);
      expect(result.current.lastOutcome).toEqual({ kind: 'soldOut' });
    });

    it('failed: any PUT error leaves the cart unchanged and claims no stock was lost', async () => {
      useCartStore.setState({ items: [LINE('p1', 3), LINE('p2', 1)] });
      mockPut.mockImplementation((_url, body) =>
        body.productId === 'p2' ? httpError(503) : grant({ p1: 1 })(_url, body),
      );
      const { result } = await mountUnreserved();

      let outcome!: ReserveAgainOutcome;
      await act(async () => {
        outcome = await result.current.reserveAgain();
      });

      expect(outcome).toEqual({ kind: 'failed' });
      expect(useCartStore.getState().items.map((i) => [i.productId, i.quantity])).toEqual([['p1', 3], ['p2', 1]]);
      expect(result.current.lastOutcome).toBeNull();
      expect(result.current.storeUnavailable).toBe(true);
    });

    it('an empty cart is a no-op', async () => {
      mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));
      const { result } = renderHook(() => useCartReservations());

      let outcome!: ReserveAgainOutcome;
      await act(async () => {
        outcome = await result.current.reserveAgain();
      });

      expect(outcome).toEqual({ kind: 'full' });
      expect(mockPut).not.toHaveBeenCalled();
    });

    it("adding to an expired cart publishes the other lines' outcome instead of adjusting silently", async () => {
      useCartStore.setState({ items: [LINE('p1', 1), LINE('p2', 3)] });
      mockPut.mockImplementation(grant({ p2: 2 }));
      const { result } = await mountUnreserved();

      await act(async () => {
        await result.current.reserve({ productId: 'p1', quantity: 2 });
      });

      expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p2', quantity: 3 });
      expect(useCartStore.getState().items.find((i) => i.productId === 'p2')?.quantity).toBe(2);
      expect(result.current.lastOutcome).toEqual({
        kind: 'partial',
        changes: [{ productId: 'p2', name: 'p2', wanted: 3, granted: 2 }],
      });
    });

    it('adding to an expired cart whose other lines all sold out reports them removed, not the whole cart sold out', async () => {
      useCartStore.setState({ items: [LINE('p1', 1), LINE('p2', 3)] });
      mockPut.mockImplementation(grant({ p2: 0 }));
      const { result } = await mountUnreserved();

      await act(async () => {
        await result.current.reserve({ productId: 'p1', quantity: 2 });
      });

      expect(useCartStore.getState().items.map((i) => i.productId)).toEqual(['p1']);
      expect(result.current.lastOutcome).toEqual({
        kind: 'partial',
        changes: [{ productId: 'p2', name: 'p2', wanted: 3, granted: 0 }],
      });
    });

    // checkout-order-handoff: the cart's lines are never the pending order's
    // (they left the cart when it was placed), so an unreserved cart is re-reserved.
    it('adding while an earlier order awaits payment re-reserves the cart\'s other lines', async () => {
      useCartStore.setState({
        items: [LINE('p1', 2)],
        pendingOrder: { id: 'ord-1', placedAt: new Date().toISOString(), expiresAt: null, lines: [{ productId: 'p1', quantity: 2 }] },
      });
      mockPut.mockImplementation(grant({}));
      const { result } = await mountUnreserved();

      await act(async () => {
        await result.current.reserve({ productId: 'p2', quantity: 1 });
      });

      expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p2', quantity: 1 });
      expect(mockPut).toHaveBeenCalledWith(ENDPOINT, { productId: 'p1', quantity: 2 });
      useCartStore.setState({ pendingOrder: null });
    });

    it('dismissOutcome() clears the published outcome', async () => {
      useCartStore.setState({ items: [LINE('p1', 2)] });
      mockPut.mockImplementation(grant({ p1: 0 }));
      const { result } = await mountUnreserved();
      await act(async () => {
        await result.current.reserveAgain();
      });
      expect(result.current.lastOutcome).not.toBeNull();

      act(() => result.current.dismissOutcome());

      expect(result.current.lastOutcome).toBeNull();
    });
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
    useCartStore.setState({ items: [LINE('p1', 1)] });
    mockGet.mockReturnValue(ok({ holds: [], soonestExpiresAt: null, ttlSeconds: 900 }));

    renderHook(() => {
      useCartReservations();
      useCartReservations();
      return useCartReservations();
    });

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  });
});
