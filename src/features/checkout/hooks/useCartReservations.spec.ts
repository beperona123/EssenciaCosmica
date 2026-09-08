import { act, renderHook, waitFor } from '@testing-library/react';
import { useCartReservations } from './useCartReservations';
import { useCartStore } from '@/store/useCartStore';

function jsonResponse(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

const fetchMock = jest.fn();

beforeEach(() => {
  jest.useRealTimers();
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  useCartStore.setState({ items: [] });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useCartReservations', () => {
  it('GETs the current holds on mount', async () => {
    fetchMock.mockReturnValue(jsonResponse({ holds: [], soonestExpiresAt: null }));

    renderHook(() => useCartReservations());

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/cart/reservations', { method: 'GET' }),
    );
  });

  it('re-GETs on window focus', async () => {
    fetchMock.mockReturnValue(jsonResponse({ holds: [], soonestExpiresAt: null }));
    renderHook(() => useCartReservations());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('reserve() PUTs the line and returns the grant', async () => {
    fetchMock
      .mockReturnValueOnce(jsonResponse({ holds: [], soonestExpiresAt: null })) // mount GET
      .mockReturnValueOnce(
        jsonResponse({ batchId: 'b1', granted: 2, requested: 2, expiresAt: 'x', shortfall: 0 }),
      ) // PUT
      .mockReturnValueOnce(
        jsonResponse({
          holds: [{ batchId: 'b1', quantity: 2, expiresAt: 'x' }],
          soonestExpiresAt: 'x',
        }),
      ); // refresh GET

    const { result } = renderHook(() => useCartReservations());

    let grant!: Awaited<ReturnType<typeof result.current.reserve>>;
    await act(async () => {
      grant = await result.current.reserve({ productId: 'p1', quantity: 2 });
    });

    expect(grant).toMatchObject({ batchId: 'b1', granted: 2, shortfall: 0 });
    const putCall = fetchMock.mock.calls.find((c) => c[1]?.method === 'PUT');
    expect(JSON.parse(putCall![1].body)).toEqual({ productId: 'p1', quantity: 2 });
  });

  it('records a shortfall when a grant is clamped', async () => {
    fetchMock
      .mockReturnValueOnce(jsonResponse({ holds: [], soonestExpiresAt: null }))
      .mockReturnValueOnce(
        jsonResponse({ batchId: 'b1', granted: 1, requested: 3, expiresAt: 'x', shortfall: 2 }),
      )
      .mockReturnValue(
        jsonResponse({
          holds: [{ batchId: 'b1', quantity: 1, expiresAt: 'x' }],
          soonestExpiresAt: 'x',
        }),
      );

    const { result } = renderHook(() => useCartReservations());
    await act(async () => {
      await result.current.reserve({ productId: 'p1', quantity: 3 });
    });

    expect(result.current.shortfalls).toEqual([
      expect.objectContaining({ batchId: 'b1', productId: 'p1', short: 2 }),
    ]);
  });

  it('marks the store unavailable when a PUT fails', async () => {
    fetchMock
      .mockReturnValueOnce(jsonResponse({ holds: [], soonestExpiresAt: null }))
      .mockReturnValueOnce(jsonResponse({ error: 'down' }, false, 503));

    const { result } = renderHook(() => useCartReservations());

    await act(async () => {
      await expect(result.current.reserve({ productId: 'p1', quantity: 1 })).rejects.toThrow();
    });
    expect(result.current.storeUnavailable).toBe(true);
  });

  it('counts secondsLeft down locally from soonestExpiresAt', async () => {
    const expiresAt = new Date(Date.now() + 10_000).toISOString();
    fetchMock.mockReturnValue(jsonResponse({ holds: [{ batchId: 'b1', quantity: 1, expiresAt }], soonestExpiresAt: expiresAt }));

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.secondsLeft).not.toBeNull());
    expect(result.current.secondsLeft).toBeLessThanOrEqual(10);
    expect(result.current.secondsLeft).toBeGreaterThan(7);
  });

  it('re-PUTs every cart line when the countdown reaches zero (reset branch)', async () => {
    useCartStore.setState({
      items: [
        { productId: 'p1', name: 'A', category: 'c', image: 'i', price: 1, quantity: 2 },
        { productId: 'p2', name: 'B', category: 'c', image: 'i', price: 1, quantity: 1 },
      ],
    });
    const expiresAt = new Date(Date.now() + 900).toISOString(); // ~0.9s out

    fetchMock.mockImplementation((_url, opts) => {
      if (!opts || opts.method === 'GET') {
        return jsonResponse({
          holds: [{ batchId: 'b1', quantity: 2, expiresAt }],
          soonestExpiresAt: expiresAt,
        });
      }
      const { productId, quantity } = JSON.parse(opts.body);
      return jsonResponse({
        batchId: productId,
        granted: quantity,
        requested: quantity,
        expiresAt,
        shortfall: 0,
      });
    });

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.secondsLeft).not.toBeNull());

    await waitFor(
      () => {
        const puts = fetchMock.mock.calls.filter((c) => c[1]?.method === 'PUT');
        expect(puts).toHaveLength(2);
      },
      { timeout: 3000 },
    );
    expect(result.current.shortfalls).toEqual([]);
  });

  it('populates shortfalls when a line can no longer be granted in full on expiry', async () => {
    useCartStore.setState({
      items: [{ productId: 'p1', name: 'A', category: 'c', image: 'i', price: 1, quantity: 5 }],
    });
    const expiresAt = new Date(Date.now() + 900).toISOString();

    fetchMock.mockImplementation((_url, opts) => {
      if (!opts || opts.method === 'GET') {
        return jsonResponse({
          holds: [{ batchId: 'p1', quantity: 5, expiresAt }],
          soonestExpiresAt: expiresAt,
        });
      }
      return jsonResponse({
        batchId: 'p1',
        granted: 2,
        requested: 5,
        expiresAt,
        shortfall: 3,
      });
    });

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.secondsLeft).not.toBeNull());

    await waitFor(
      () =>
        expect(result.current.shortfalls).toEqual([
          expect.objectContaining({ batchId: 'p1', short: 3, granted: 2 }),
        ]),
      { timeout: 3000 },
    );
  });
});
