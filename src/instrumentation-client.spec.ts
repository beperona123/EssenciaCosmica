/** @jest-environment jsdom */

const mockInit = jest.fn();
const mockGetClient = jest.fn();
const mockCaptureRouterTransitionStart = jest.fn();
const mockCaptureException = jest.fn();

jest.mock('@sentry/nextjs', () => ({
  init: (...args: unknown[]) => mockInit(...args),
  getClient: () => mockGetClient(),
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  captureRouterTransitionStart: (...args: unknown[]) => mockCaptureRouterTransitionStart(...args),
}));

import { initClientMonitoring, onRouterTransitionStart, registerBrowserCheckHandler } from './instrumentation-client';
import { BROWSER_CHECK_REQUEST_EVENT, BROWSER_CHECK_RESULT_EVENT } from '@/lib/browserCheck';

describe('instrumentation-client', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetClient.mockReturnValue(undefined);
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('exports Sentry.captureRouterTransitionStart for Next App Router navigations', () => {
    expect(onRouterTransitionStart).toBeDefined();
  });

  it('does not initialize Sentry in dev/test (when /api/monitoring/config reports disabled)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ enabled: false, tier: null, dsn: null, tunnelPath: null }),
    }) as unknown as typeof fetch;

    const started = await initClientMonitoring();
    expect(started).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('fails open without throwing when fetching /api/monitoring/config fails', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    const started = await initClientMonitoring();
    expect(started).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it.each(['staging', 'production'] as const)(
    'initializes browser Sentry once in %s with /monitoring tunnel and zero personal data collection',
    async (tier) => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          enabled: true,
          tier,
          dsn: 'https://key@example.test/1',
          tunnelPath: '/monitoring',
        }),
      }) as unknown as typeof fetch;

      const started = await initClientMonitoring();
      expect(started).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith('/api/monitoring/config', { cache: 'no-store' });
      expect(mockInit).toHaveBeenCalledTimes(1);

      const opts = mockInit.mock.calls[0]![0];
      expect(opts.dsn).toBe('https://key@example.test/1');
      expect(opts.environment).toBe(tier);
      expect(opts.tunnel).toBe('/monitoring');
      expect(opts.sendClientReports).toBe(false);
      expect(opts.dataCollection).toMatchObject({
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        urlQueryParams: false,
      });
      expect(typeof opts.beforeSend).toBe('function');
      expect(typeof opts.beforeSendSpan).toBe('function');
      expect(typeof opts.tracesSampler).toBe('function');
    },
  );

  describe('browser check handler', () => {
    let dispose: () => void;
    let answers: Array<Record<string, unknown>>;
    const onResult = (event: Event) => {
      answers.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    const request = (requestId: string) =>
      window.dispatchEvent(new CustomEvent(BROWSER_CHECK_REQUEST_EVENT, { detail: { requestId } }));

    beforeEach(() => {
      answers = [];
      window.addEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
      dispose = registerBrowserCheckHandler();
    });
    afterEach(() => {
      dispose();
      window.removeEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
    });

    it('captures a tagged exception and answers with the same request id', () => {
      mockGetClient.mockReturnValue({});
      mockCaptureException.mockReturnValue('evt-1');
      request('r1');

      expect(mockCaptureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ tags: expect.objectContaining({ check: 'true', surface: 'admin-check' }) }),
      );
      expect(answers).toEqual([{ requestId: 'r1', reported: true, eventId: 'evt-1', failed: false }]);
    });

    it('answers reported:false with a null event id when the SDK is not initialized', () => {
      mockGetClient.mockReturnValue(undefined);
      mockCaptureException.mockReturnValue(undefined);
      request('r2');
      expect(answers).toEqual([{ requestId: 'r2', reported: false, eventId: null, failed: false }]);
    });

    it('answers failed:true when capturing throws', () => {
      mockCaptureException.mockImplementation(() => {
        throw new Error('boom');
      });
      request('r3');
      expect(answers).toEqual([{ requestId: 'r3', reported: false, eventId: null, failed: true }]);
    });

    it('ignores a request without a request id and stops answering once disposed', () => {
      window.dispatchEvent(new CustomEvent(BROWSER_CHECK_REQUEST_EVENT, { detail: {} }));
      expect(answers).toEqual([]);
      dispose();
      request('r4');
      expect(answers).toEqual([]);
    });
  });
});
