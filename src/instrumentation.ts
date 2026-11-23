import type { Instrumentation } from 'next';

/**
 * Next.js runs `register()` once per server start, before any request is
 * served (`environment-tiers` design D2). The work lives in a Node-only module
 * so the Edge bundle never sees `process.exit`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerNode } = await import('./instrumentation-node');
    await registerNode();
  }
}

/**
 * Next calls this for every failure it catches while rendering, running a
 * route handler or an action (`error-monitoring`). It is ours, not the SDK's
 * `captureRequestError`: that one attaches the request headers and path, and
 * does not know the errors `apiHandler` already reported. Node only; the Edge
 * bundle never reaches the SDK.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // The positive branch is the form Next's bundler folds away for the Edge build.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { reportRequestError } = await import('./lib/monitoring/onRequestError');
      reportRequestError(error, request, context);
    } catch {
      // The hook must never break the response Next is about to send.
    }
  }
};
