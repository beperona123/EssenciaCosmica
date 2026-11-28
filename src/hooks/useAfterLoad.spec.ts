import { act, renderHook } from '@testing-library/react';
import { useAfterLoad } from './useAfterLoad';

const setReadyState = (state: DocumentReadyState) =>
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });

describe('useAfterLoad', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    setReadyState('complete');
  });

  it('stays false while the page is loading and turns true once the load event has passed', () => {
    setReadyState('loading');
    const { result } = renderHook(() => useAfterLoad());
    expect(result.current).toBe(false);

    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(result.current).toBe(false);

    act(() => {
      setReadyState('complete');
      window.dispatchEvent(new Event('load'));
      jest.runOnlyPendingTimers();
    });
    expect(result.current).toBe(true);
  });

  it('turns true soon after mount on a page that has already loaded (client navigation)', () => {
    setReadyState('complete');
    const { result } = renderHook(() => useAfterLoad());
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(result.current).toBe(true);
  });
});
