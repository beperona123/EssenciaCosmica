/**
 * `error-monitoring` "Only production and staging report to the error tracker":
 * the shared init options are the single place that decides whether the SDK is
 * on and what it may collect. Nothing here calls `Sentry.init`.
 */
import type { ErrorEvent } from '@sentry/nextjs';
import { buildMonitoringOptions } from './options';

const DSN = 'https://abc123@o1.ingest.sentry.io/42';

describe('buildMonitoringOptions — when the tracker is on', () => {
  it.each(['staging', 'production'])('is enabled in %s with a DSN, tagged with the tier', (tier) => {
    const options = buildMonitoringOptions({ APP_ENV: tier, SENTRY_DSN: DSN });

    expect(options).toMatchObject({ enabled: true, dsn: DSN, environment: tier });
  });

  it.each(['staging', 'production'])('is disabled in %s without a DSN (blank counts as unset)', (tier) => {
    expect(buildMonitoringOptions({ APP_ENV: tier }).enabled).toBe(false);
    expect(buildMonitoringOptions({ APP_ENV: tier, SENTRY_DSN: '  ' })).toMatchObject({ enabled: false, dsn: undefined });
  });

  it.each(['dev', 'test'])('is disabled in %s even if a DSN slipped through, and carries none', (tier) => {
    expect(buildMonitoringOptions({ APP_ENV: tier, SENTRY_DSN: DSN })).toMatchObject({ enabled: false, dsn: undefined });
  });

  it.each([undefined, '', 'development'])('is disabled, without throwing, for APP_ENV=%p', (appEnv) => {
    expect(buildMonitoringOptions({ APP_ENV: appEnv, SENTRY_DSN: DSN }).enabled).toBe(false);
  });
});

describe('buildMonitoringOptions — what the SDK may collect', () => {
  const options = buildMonitoringOptions({ APP_ENV: 'production', SENTRY_DSN: DSN });

  it('turns off every automatic data source: user info, cookies, headers, bodies, query, variables, db and queue data', () => {
    expect(options.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    });
  });

  it('leaves tracing off: no sample rate and no sampler', () => {
    expect(options).not.toHaveProperty('tracesSampleRate');
    expect(options).not.toHaveProperty('tracesSampler');
  });
});

describe('buildMonitoringOptions — hooks', () => {
  const options = buildMonitoringOptions({ APP_ENV: 'production', SENTRY_DSN: DSN });

  it('beforeSend sends the scrubbed copy', () => {
    const event: ErrorEvent = { type: undefined, message: 'fail for maria@example.com', user: { id: '1', email: 'maria@example.com' } };

    const sent = options.beforeSend(event);

    expect(JSON.stringify(sent)).not.toContain('maria@example.com');
    expect(sent).toMatchObject({ user: { id: '1' } });
  });

  it('beforeSend drops the event when scrubbing fails', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const hostile: ErrorEvent = {
      type: undefined,
      extra: {
        get boom(): string {
          throw new Error('no');
        },
      },
    };

    expect(options.beforeSend(hostile)).toBeNull();
    warn.mockRestore();
  });

  it('beforeBreadcrumb sends the scrubbed copy', () => {
    const crumb = options.beforeBreadcrumb({ message: 'to maria@example.com' });

    expect(JSON.stringify(crumb)).not.toContain('maria@example.com');
  });
});
