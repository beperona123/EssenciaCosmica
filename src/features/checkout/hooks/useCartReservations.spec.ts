import { act, renderHook, waitFor } from '@testing-library/react';
import axios from 'axios';
import { useCartReservations } from './useCartReservations';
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

beforeEach(() => {
  jest.useRealTimers();
  mockGet.mockReset();
  mockPut.mockReset();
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

  it('re-PUTs every cart line when the countdown reaches zero (reset branch)', async () => {
    useCartStore.setState({
      items: [
        { productId: 'p1', name: 'A', category: 'c', image: 'i', price: 1, quantity: 2 },
        { productId: 'p2', name: 'B', category: 'c', image: 'i', price: 1, quantity: 1 },
      ],
    });
    const expiresAt = new Date(Date.now() + 900).toISOString();

    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'b1', quantity: 2, expiresAt }], soonestExpiresAt: expiresAt }),
    );
    mockPut.mockImplementation((_url, body) =>
      ok({
        batchId: body.productId,
        granted: body.quantity,
        requested: body.quantity,
        expiresAt,
        shortfall: 0,
      }),
    );

    const { result } = renderHook(() => useCartReservations());
    await waitFor(() => expect(result.current.secondsLeft).not.toBeNull());

    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(result.current.shortfalls).toEqual([]);
  });

  it('populates shortfalls when a line can no longer be granted in full on expiry', async () => {
    useCartStore.setState({
      items: [{ productId: 'p1', name: 'A', category: 'c', image: 'i', price: 1, quantity: 5 }],
    });
    const expiresAt = new Date(Date.now() + 900).toISOString();

    mockGet.mockReturnValue(
      ok({ holds: [{ batchId: 'p1', quantity: 5, expiresAt }], soonestExpiresAt: expiresAt }),
    );
    mockPut.mockImplementation(() =>
      ok({ batchId: 'p1', granted: 2, requested: 5, expiresAt, shortfall: 3 }),
    );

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
