import * as Sentry from '@sentry/nextjs';
import { toClientError } from '../errors';

/**
 * The one seam through which a server-side failure reaches the error tracker
 * (`error-monitoring`). It is fire-and-forget: it never throws, never awaits
 * the network and never changes the HTTP response or the action result its
 * caller is about to return. Without a client (no DSN, SDK not initialised) it
 * does nothing.
 */
export type ReportContext = {
  /** Which kind of seam caught it: `render` is Next's `onRequestError` hook. */
  surface: 'api' | 'action' | 'render' | 'service';
  /** Route pattern or action name; never request data. */
  where: string;
};

/** Digests Next uses for control flow (redirect, notFound, prerender bookkeeping); never failures. */
const CONTROL_FLOW_DIGESTS = [
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
  'NEXT_HTTP_ERROR_FALLBACK',
  'NEXT_PRERENDER_INTERRUPTED',
  'NEXT_STATIC_GEN_BAILOUT',
  'DYNAMIC_SERVER_USAGE',
  'BAILOUT_TO_CLIENT_SIDE_RENDERING',
  'HANGING_PROMISE_REJECTION',
];

const MAX_CAUSE_DEPTH = 16;

function isControlFlow(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return false;
  const { digest } = error;
  return typeof digest === 'string' && CONTROL_FLOW_DIGESTS.some((prefix) => digest.startsWith(prefix));
}

/**
 * Whether `error` is an unexpected failure worth a human's attention: what
 * `toClientError` calls server-side (5xx and untyped throws). Validation,
 * authentication, authorization, not-found, conflict, rate-limit and the other
 * 4xx business failures are not, and Next control flow never is.
 */
export function isReportable(error: unknown): boolean {
  if (isControlFlow(error)) return false;
  return toClientError(error).isServerSide;
}

/** Errors already handed to the SDK. Held weakly, so it never keeps one alive. */
const reported = new WeakSet<object>();

/** `error` and its `cause` chain (loop-safe, bounded). */
function chainOf(error: object): object[] {
  const chain: object[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !chain.includes(current) && chain.length < MAX_CAUSE_DEPTH) {
    chain.push(current);
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

/**
 * Reports `error` once. An error that crosses two seams (an action that logs
 * and rethrows into `apiHandler`) is reported by the first; the same object,
 * or any error sharing a cause chain with one already reported, is not reported again.
 */
export function reportError(error: unknown, context: ReportContext): void {
  try {
    if (!isReportable(error)) return;
    const chain = typeof error === 'object' && error !== null ? chainOf(error) : [];
    // Any link already reported: the same error, a cause of it, or a wrapper's cause reported by an inner seam.
    if (chain.some((link) => reported.has(link))) return;
    if (Sentry.getClient() === undefined) return;

    for (const link of chain) reported.add(link);
    Sentry.captureException(error, { tags: { surface: context.surface }, extra: { where: context.where } });
  } catch {
    // Reporting must never change what the caller returns.
  }
}
