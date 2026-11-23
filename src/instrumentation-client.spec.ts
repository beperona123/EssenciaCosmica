/** @jest-environment jsdom */

const mockInit = jest.fn();
const mockGetClient = jest.fn();
const mockCaptureRouterTransitionStart = jest.fn();

jest.mock('@sentry/nextjs', () => ({
  init: (...args: unknown[]) => mockInit(...args),
  getClient: () => mockGetClient(),
  captureRouterTransitionStart: (...args: unknown[]) => mockCaptureRouterTransitionStart(...args),
}));

import { initClientMonitoring, onRouterTransitionStart } from './instrumentation-client';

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
});
