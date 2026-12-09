/** @jest-environment jsdom */

const mockInit = jest.fn();
const mockGetClient = jest.fn();
const mockCaptureRouterTransitionStart = jest.fn();
const mockCaptureException = jest.fn();

const createSentryMockModule = () => ({
  init: (...args: unknown[]) => mockInit(...args),
  getClient: () => mockGetClient(),
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  captureRouterTransitionStart: (...args: unknown[]) => mockCaptureRouterTransitionStart(...args),
});

jest.mock('@sentry/nextjs', () => createSentryMockModule());

import { initClientMonitoring, onRouterTransitionStart, registerBrowserCheckHandler } from './instrumentation-client';
import { BROWSER_CHECK_REQUEST_EVENT, BROWSER_CHECK_RESULT_EVENT } from '@/lib/browserCheck';

function mockFreshSentryInIsolation(): jest.Mock {
  const onLoad = jest.fn();
  jest.resetModules();
  jest.doMock('@sentry/nextjs', () => {
    onLoad();
    return createSentryMockModule();
  });
  return onLoad;
}

function installFetchMock(body: Record<string, unknown>, ok = true): jest.Mock {
  const fn = jest.fn().mockResolvedValue({
    ok,
    json: async () => body,
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: fn,
  });
  return fn;
}

const flushMicrotasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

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

  it('does not load zod when evaluating instrumentation-client', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('zod', () => {
        throw new Error('zod must not be bundled into instrumentation-client');
      });
      try {
        await expect(import('./instrumentation-client')).resolves.toBeDefined();
      } finally {
        jest.dontMock('zod');
      }
    });
  });

  it('leaves the monitoring options and tracing (redaction route list) out of the first load', async () => {
    await jest.isolateModulesAsync(async () => {
      const notAtStartup = () => {
        throw new Error('loaded at startup');
      };
      jest.doMock('@/lib/monitoring/options', notAtStartup);
      jest.doMock('@/lib/monitoring/tracing', notAtStartup);
      try {
        await expect(import('./instrumentation-client')).resolves.toBeDefined();
      } finally {
        jest.dontMock('@/lib/monitoring/options');
        jest.dontMock('@/lib/monitoring/tracing');
      }
    });
  });

  it('does not load @sentry/nextjs when monitoring is disabled and keeps onRouterTransitionStart a safe no-op', async () => {
    installFetchMock({ enabled: false, tier: null, dsn: null, tunnelPath: null });

    await jest.isolateModulesAsync(async () => {
      const onSentryLoad = mockFreshSentryInIsolation();
      const mod = await import('./instrumentation-client');
      expect(onSentryLoad).not.toHaveBeenCalled();

      expect(() => mod.onRouterTransitionStart('/produtos', 'push')).not.toThrow();
      expect(mockCaptureRouterTransitionStart).not.toHaveBeenCalled();
      expect(onSentryLoad).not.toHaveBeenCalled();

      const started = await mod.initClientMonitoring();
      expect(started).toBe(false);
      expect(mockInit).not.toHaveBeenCalled();
      expect(onSentryLoad).not.toHaveBeenCalled();
    });
  });

  it('dynamically loads @sentry/nextjs once when enabled, deduplicates concurrent init, and forwards router transitions', async () => {
    const fetchMock = installFetchMock({
      enabled: true,
      tier: 'production',
      dsn: 'https://key@example.test/1',
      tunnelPath: '/monitoring',
    });
    mockInit.mockImplementation(() => {
      mockGetClient.mockReturnValue({});
    });

    await jest.isolateModulesAsync(async () => {
      const onSentryLoad = mockFreshSentryInIsolation();
      const mod = await import('./instrumentation-client');
      expect(onSentryLoad).not.toHaveBeenCalled();

      const [first, second] = await Promise.all([mod.initClientMonitoring(), mod.initClientMonitoring()]);
      expect([first, second]).toEqual([true, false]);
      expect(onSentryLoad).toHaveBeenCalledTimes(1);
      expect(mockInit).toHaveBeenCalledTimes(1);

      const third = await mod.initClientMonitoring();
      expect(third).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      mod.onRouterTransitionStart('/produtos', 'push');
      expect(mockCaptureRouterTransitionStart).toHaveBeenCalledWith('/produtos', 'push');
    });
  });

  it('defers module-startup initClientMonitoring until after the page load event and idle callback', async () => {
    const fetchMock = installFetchMock({ enabled: false, tier: null, dsn: null, tunnelPath: null });
    const originalNodeEnv = process.env.NODE_ENV;
    const addedListeners: Array<[string, EventListenerOrEventListenerObject]> = [];
    const origAddEventListener = window.addEventListener.bind(window);

    jest.useFakeTimers();
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' });
    Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, writable: true, value: 'production' });
    const addSpy = jest.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      addedListeners.push([type, listener]);
      origAddEventListener(type, listener, options);
    });

    try {
      await jest.isolateModulesAsync(async () => {
        await import('./instrumentation-client');
      });
      expect(fetchMock).not.toHaveBeenCalled();

      Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'complete' });
      window.dispatchEvent(new Event('load'));
      jest.runOnlyPendingTimers();
      await Promise.resolve();

      expect(fetchMock).toHaveBeenCalledWith('/api/monitoring/config', { cache: 'no-store' });
    } finally {
      addSpy.mockRestore();
      for (const [type, listener] of addedListeners) {
        window.removeEventListener(type, listener);
      }
      Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'complete' });
      Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, writable: true, value: originalNodeEnv });
      jest.useRealTimers();
    }
  });

  it('returns false with zero /api/monitoring/config requests when inline config disables monitoring', async () => {
    const fetchMock = installFetchMock({ enabled: true, tier: 'production', dsn: 'https://key@example.test/1', tunnelPath: '/monitoring' });
    window.__MONITORING_CONFIG__ = { enabled: false, tier: null, dsn: null, tunnelPath: null };
    try {
      const started = await initClientMonitoring();
      expect(started).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockInit).not.toHaveBeenCalled();
    } finally {
      delete window.__MONITORING_CONFIG__;
    }
  });

  it('initializes Sentry with zero /api/monitoring/config requests when inline config enables monitoring', async () => {
    const fetchMock = installFetchMock({ enabled: false, tier: null, dsn: null, tunnelPath: null });
    window.__MONITORING_CONFIG__ = {
      enabled: true,
      tier: 'staging',
      dsn: 'https://key@example.test/1',
      tunnelPath: '/monitoring',
    };
    try {
      const started = await initClientMonitoring();
      expect(started).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockInit).toHaveBeenCalledTimes(1);
    } finally {
      delete window.__MONITORING_CONFIG__;
    }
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

  describe('errors before the SDK is ready', () => {
    const dispatchError = (error: Error) => {
      target.dispatchEvent(new ErrorEvent('error', { error, message: error.message }));
    };
    // A plain EventTarget: jsdom reports error events dispatched on window as uncaught test failures.
    let target: EventTarget;
    beforeEach(() => {
      target = new EventTarget();
    });
    const dispatchRejection = (reason: unknown) => {
      const event = new Event('unhandledrejection');
      Object.defineProperty(event, 'reason', { value: reason });
      target.dispatchEvent(event);
    };

    it('keeps uncaught errors and rejections and hands them over once, then stops listening', async () => {
      const { startEarlyErrorCapture } = await import('./instrumentation-client');
      const capture = startEarlyErrorCapture(target);
      const boom = new Error('hydration boom');
      dispatchError(boom);
      dispatchRejection('late promise');

      const sent: unknown[] = [];
      capture.flush((error) => sent.push(error));
      dispatchError(new Error('after flush'));

      expect(sent).toEqual([boom, 'late promise']);
    });

    it('drops what it kept when monitoring does not start', async () => {
      const { startEarlyErrorCapture } = await import('./instrumentation-client');
      const capture = startEarlyErrorCapture(target);
      dispatchError(new Error('kept'));
      capture.stop();
      dispatchError(new Error('ignored'));

      const sent: unknown[] = [];
      capture.flush((error) => sent.push(error));
      expect(sent).toEqual([]);
    });

    it('sends the kept errors to Sentry right after init', async () => {
      installFetchMock({ enabled: true, tier: 'production', dsn: 'https://key@example.test/1', tunnelPath: '/monitoring' });
      mockInit.mockImplementation(() => mockGetClient.mockReturnValue({}));

      await jest.isolateModulesAsync(async () => {
        mockFreshSentryInIsolation();
        const mod = await import('./instrumentation-client');
        const capture = mod.startEarlyErrorCapture(target);
        const boom = new Error('before init');
        dispatchError(boom);

        await expect(mod.startClientMonitoring(capture)).resolves.toBe(true);
        expect(mockCaptureException).toHaveBeenCalledWith(boom);
      });
    });
  });

  describe('browser check handler', () => {
    let dispose: () => void;
    let answers: Array<Record<string, unknown>>;
    const onResult = (event: Event) => {
      answers.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    const request = async (requestId: string): Promise<void> => {
      window.dispatchEvent(new CustomEvent(BROWSER_CHECK_REQUEST_EVENT, { detail: { requestId } }));
      await flushMicrotasks();
    };

    beforeEach(() => {
      answers = [];
      window.addEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
      dispose = registerBrowserCheckHandler();
    });
    afterEach(() => {
      dispose();
      window.removeEventListener(BROWSER_CHECK_RESULT_EVENT, onResult);
    });

    it('captures a tagged exception and answers with the same request id', async () => {
      mockGetClient.mockReturnValue({});
      mockCaptureException.mockReturnValue('evt-1');
      await request('r1');

      expect(mockCaptureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ tags: expect.objectContaining({ check: 'true', surface: 'admin-check' }) }),
      );
      expect(answers).toEqual([{ requestId: 'r1', reported: true, eventId: 'evt-1', failed: false }]);
    });

    it('answers reported:false with a null event id when the SDK is not initialized', async () => {
      mockGetClient.mockReturnValue(undefined);
      mockCaptureException.mockReturnValue(undefined);
      await request('r2');
      expect(answers).toEqual([{ requestId: 'r2', reported: false, eventId: null, failed: false }]);
    });

    it('answers failed:true when capturing throws', async () => {
      mockCaptureException.mockImplementation(() => {
        throw new Error('boom');
      });
      await request('r3');
      expect(answers).toEqual([{ requestId: 'r3', reported: false, eventId: null, failed: true }]);
    });

    it('ignores a request without a request id and stops answering once disposed', async () => {
      window.dispatchEvent(new CustomEvent(BROWSER_CHECK_REQUEST_EVENT, { detail: {} }));
      await flushMicrotasks();
      expect(answers).toEqual([]);
      dispose();
      await request('r4');
      expect(answers).toEqual([]);
    });

    it('waits for a monitoring init already under way before answering', async () => {
      dispose();
      let releaseConfig: (value: unknown) => void = () => undefined;
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        writable: true,
        value: jest.fn(() => new Promise((resolve) => (releaseConfig = resolve))),
      });
      mockInit.mockImplementation(() => mockGetClient.mockReturnValue({}));
      mockCaptureException.mockReturnValue('evt-wait');

      await jest.isolateModulesAsync(async () => {
        mockFreshSentryInIsolation();
        const mod = await import('./instrumentation-client');
        const isolatedDispose = mod.registerBrowserCheckHandler();
        try {
          const started = mod.startClientMonitoring();
          await request('r-wait');
          releaseConfig({
            ok: true,
            json: async () => ({ enabled: true, tier: 'production', dsn: 'https://key@example.test/1', tunnelPath: '/monitoring' }),
          });
          await started;
          await flushMicrotasks();
          expect(answers).toEqual([{ requestId: 'r-wait', reported: true, eventId: 'evt-wait', failed: false }]);
        } finally {
          isolatedDispose();
        }
      });
    });

    it('loads @sentry/nextjs on demand when a browser check request arrives before SDK init', async () => {
      dispose();
      mockGetClient.mockReturnValue({});
      mockCaptureException.mockReturnValue('evt-lazy');

      await jest.isolateModulesAsync(async () => {
        const onSentryLoad = mockFreshSentryInIsolation();
        const mod = await import('./instrumentation-client');
        expect(onSentryLoad).not.toHaveBeenCalled();

        const isolatedDispose = mod.registerBrowserCheckHandler();
        try {
          expect(onSentryLoad).not.toHaveBeenCalled();
          await request('r-lazy');
          expect(onSentryLoad).toHaveBeenCalledTimes(1);
          expect(answers).toEqual([{ requestId: 'r-lazy', reported: true, eventId: 'evt-lazy', failed: false }]);
        } finally {
          isolatedDispose();
        }
      });
    });
  });
});
