import dns from 'node:dns';
import util from 'node:util';

const ORIGINAL_DNS_SYMBOL = Symbol.for('essencia.integration.originalDns');
const GUARD_STATE_SYMBOL = Symbol.for('essencia.integration.dnsGuardState');

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'] as const;

type LookupFn = typeof dns.lookup;
type PromisesLookupFn = typeof dns.promises.lookup;
type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

interface OriginalDns {
  lookup: LookupFn;
  promisesLookup: PromisesLookupFn;
}

interface GuardState {
  disallowedLookups: DisallowedDnsLookupError[];
  getCurrentTestName?: () => string | undefined;
}

type GlobalWithDnsGuard = typeof globalThis & {
  [ORIGINAL_DNS_SYMBOL]?: OriginalDns;
  [GUARD_STATE_SYMBOL]?: GuardState;
};

/**
 * Error raised when an integration test attempts a non-local DNS lookup
 * outside the test harness allowlist (database, Redis, loopback).
 */
export class DisallowedDnsLookupError extends Error {
  readonly host: string;
  readonly testName: string | undefined;

  constructor(host: string, testName?: string) {
    const location = testName ? ` during test "${testName}"` : '';
    super(
      `Disallowed non-local DNS lookup for "${host}"${location}. ` +
        'Integration tests must mock external services instead of making real network calls.',
    );
    this.name = 'DisallowedDnsLookupError';
    this.host = host;
    this.testName = testName;
  }
}

export function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function extractUrlHostname(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl).hostname;
    const normalized = normalizeHostname(parsed);
    return normalized.length > 0 ? normalized : null;
  } catch {
    return null;
  }
}

/**
 * Builds the DNS lookup allowlist dynamically from `DATABASE_URL`, `REDIS_URL`,
 * and loopback hosts so devcontainer, `worktree:test-env`, and CI hosts all pass.
 */
export function buildAllowedDnsHosts(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>(LOCAL_HOSTS);
  for (const url of [env.DATABASE_URL, env.REDIS_URL]) {
    const host = extractUrlHostname(url);
    if (host) allowed.add(host);
  }
  return allowed;
}

function getGuardState(): GuardState {
  const g = globalThis as GlobalWithDnsGuard;
  if (!g[GUARD_STATE_SYMBOL]) {
    g[GUARD_STATE_SYMBOL] = { disallowedLookups: [] };
  }
  return g[GUARD_STATE_SYMBOL];
}

function recordDisallowedLookup(hostname: string): DisallowedDnsLookupError {
  const state = getGuardState();
  const error = new DisallowedDnsLookupError(hostname, state.getCurrentTestName?.());
  state.disallowedLookups.push(error);
  return error;
}

function isAllowedHost(hostname: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return true;
  return buildAllowedDnsHosts(env).has(normalized);
}

/**
 * Drains and returns any disallowed DNS lookups recorded since the last check.
 */
export function consumeDisallowedDnsLookups(): DisallowedDnsLookupError[] {
  const state = getGuardState();
  return state.disallowedLookups.splice(0, state.disallowedLookups.length);
}

/**
 * Fails the current test/hook if any disallowed non-local DNS lookup occurred,
 * even if application code caught and swallowed the underlying network error.
 */
export function throwIfDisallowedDnsLookups(): void {
  const errors = consumeDisallowedDnsLookups();
  if (errors.length > 0) {
    throw errors[0];
  }
}

/**
 * Installs a process-wide guard on `dns.lookup` and `dns.promises.lookup`
 * (idempotent across Jest's per-file module registries).
 */
export function installDnsLookupGuard(options: { getCurrentTestName?: () => string | undefined } = {}): void {
  const g = globalThis as GlobalWithDnsGuard;
  const state = getGuardState();
  state.getCurrentTestName = options.getCurrentTestName;

  if (g[ORIGINAL_DNS_SYMBOL]) return;

  const originalLookup = dns.lookup.bind(dns) as LookupFn;
  const originalPromisesLookup = dns.promises.lookup.bind(dns.promises) as PromisesLookupFn;
  g[ORIGINAL_DNS_SYMBOL] = { lookup: originalLookup, promisesLookup: originalPromisesLookup };

  const guardedPromisesLookup = async function (
    hostname: string,
    ...rest: unknown[]
  ): ReturnType<PromisesLookupFn> {
    if (typeof hostname === 'string' && !isAllowedHost(hostname)) {
      throw recordDisallowedLookup(hostname);
    }
    return Reflect.apply(originalPromisesLookup, dns.promises, [hostname, ...rest]) as ReturnType<PromisesLookupFn>;
  } as PromisesLookupFn;

  const guardedLookup = function (hostname: string, ...rest: unknown[]): void {
    if (typeof hostname === 'string' && !isAllowedHost(hostname)) {
      const error = recordDisallowedLookup(hostname);
      const maybeCallback = rest[rest.length - 1];
      if (typeof maybeCallback === 'function') {
        const callback = maybeCallback as LookupCallback;
        process.nextTick(() => callback(error, '', 0));
        return;
      }
      throw error;
    }
    Reflect.apply(originalLookup, dns, [hostname, ...rest]);
  } as LookupFn;

  Object.defineProperty(guardedLookup, util.promisify.custom, {
    value: guardedPromisesLookup,
    configurable: true,
  });

  dns.lookup = guardedLookup;
  dns.promises.lookup = guardedPromisesLookup;
}
