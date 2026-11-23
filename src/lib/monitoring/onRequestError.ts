import { reportError } from './reportError';

/**
 * Next's `onRequestError` context. Only `routeType` and `routePath` are read;
 * the request (path, query, headers, cookies) and the error's digest are never
 * forwarded, because they can carry user data.
 */
type RequestErrorContext = Readonly<{ routeType: string; routePath: string }>;

const MAX_PATTERN_LENGTH = 200;

/** The route pattern (`/produtos/[slug]`) without any query or fragment, bounded. */
function patternOf(routePath: unknown): string {
  if (typeof routePath !== 'string') return 'unknown';
  return routePath.split(/[?#]/)[0].slice(0, MAX_PATTERN_LENGTH);
}

/**
 * Feeds a failure Next caught (a server component, a route handler, an action
 * that threw) to the shared reporting seam, so it is classified and
 * de-duplicated exactly like the failures `apiHandler` and the actions
 * report. Never throws.
 */
export function reportRequestError(error: unknown, _request: unknown, context: RequestErrorContext): void {
  try {
    const routeType = typeof context?.routeType === 'string' ? context.routeType.slice(0, 20) : 'unknown';
    reportError(error, { surface: 'render', where: `${routeType} ${patternOf(context?.routePath)}` });
  } catch {
    // Reporting must never change what Next does with the failure.
  }
}
