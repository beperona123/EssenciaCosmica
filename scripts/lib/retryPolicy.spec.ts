import { E2E_DEFAULT_WORKERS, playwrightRunPolicy, resolveRetryPolicy } from './retryPolicy';

describe('retry policy (test-gate-retry-policy)', () => {
  it('gives e2e one retry and unit/integration none', () => {
    expect(resolveRetryPolicy('e2e').retries).toBe(1);
    expect(resolveRetryPolicy('unit').retries).toBe(0);
    expect(resolveRetryPolicy('integration').retries).toBe(0);
  });

  it('runs Playwright with the same retry count locally and in CI', () => {
    expect(playwrightRunPolicy({}).retries).toBe(resolveRetryPolicy('e2e').retries);
    expect(playwrightRunPolicy({ CI: 'true' }).retries).toBe(resolveRetryPolicy('e2e').retries);
  });

  it('fails on a flaky test in CI only (the local gate names it instead)', () => {
    expect(playwrightRunPolicy({}).failOnFlakyTests).toBe(false);
    expect(playwrightRunPolicy({ CI: 'true' }).failOnFlakyTests).toBe(true);
  });

  it('defaults to two workers and honours PLAYWRIGHT_WORKERS', () => {
    expect(E2E_DEFAULT_WORKERS).toBe(2);
    expect(playwrightRunPolicy({}).workers).toBe(2);
    expect(playwrightRunPolicy({ PLAYWRIGHT_WORKERS: '3' }).workers).toBe(3);
    expect(playwrightRunPolicy({ PLAYWRIGHT_WORKERS: '1' }).workers).toBe(1);
  });

  it('refuses a PLAYWRIGHT_WORKERS that is not a positive integer', () => {
    expect(() => playwrightRunPolicy({ PLAYWRIGHT_WORKERS: 'x' })).toThrow(/PLAYWRIGHT_WORKERS/);
    expect(() => playwrightRunPolicy({ PLAYWRIGHT_WORKERS: '0' })).toThrow(/PLAYWRIGHT_WORKERS/);
  });
});
