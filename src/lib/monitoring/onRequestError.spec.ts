/**
 * `error-monitoring` — Next's `onRequestError` hook feeds the same seam as
 * `apiHandler` and the actions (`reportError`), so a render failure is reported
 * once, an error an inner seam already reported is not reported again, and
 * nothing about the request (path, query, headers, cookies, digest) travels.
 */
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(() => ({})),
}));

import * as Sentry from '@sentry/nextjs';
import { ExternalServiceError, NotFoundError, ValidationError } from '../errors';
import { reportError } from './reportError';
import { reportRequestError } from './onRequestError';

const captureException = jest.mocked(Sentry.captureException);

const request = {
  path: '/produtos/lavanda?email=maria@example.com&token=SECRET_QUERY',
  method: 'GET',
  headers: { cookie: 'session=SECRET_COOKIE', authorization: 'Bearer SECRET_AUTH' },
};
const context = {
  routerKind: 'App Router',
  routePath: '/produtos/[slug]',
  routeType: 'render',
  renderSource: 'react-server-components',
  revalidateReason: undefined,
  renderType: 'dynamic',
} as const;

function controlFlow(digest: string): Error {
  return Object.assign(new Error(digest.split(';')[0]), { digest });
}

describe('reportRequestError', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reports a render failure once, tagged render, located by the route pattern', () => {
    const error = new Error('boom');

    reportRequestError(error, request, context);

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'render' },
      extra: { where: 'render /produtos/[slug]' },
    });
  });

  it('reports a route handler failure by its pattern as well', () => {
    reportRequestError(new Error('boom'), request, { ...context, routeType: 'route', routePath: '/api/orders/[id]' });

    expect(captureException.mock.calls[0][1]).toEqual({
      tags: { surface: 'render' },
      extra: { where: 'route /api/orders/[id]' },
    });
  });

  it('does not report again an error apiHandler or an action already reported', () => {
    const error = new ExternalServiceError('brevo down');
    reportError(error, { surface: 'api', where: 'POST /api/orders' });

    reportRequestError(error, request, context);
    reportRequestError(new Error('outer', { cause: error }), request, context);

    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a 4xx validation failure', new ValidationError('bad')],
    ['a not-found failure', new NotFoundError()],
    ['a redirect', controlFlow('NEXT_REDIRECT;replace;/login;307;')],
    ['notFound()', controlFlow('NEXT_HTTP_ERROR_FALLBACK;404')],
    ['a legacy notFound digest', controlFlow('NEXT_NOT_FOUND')],
    ['a prerender bailout', controlFlow('DYNAMIC_SERVER_USAGE')],
  ])('does not report %s', (_name, error) => {
    reportRequestError(error, request, context);

    expect(captureException).not.toHaveBeenCalled();
  });

  it('sends nothing about the request: no path, query, headers, cookies or digest', () => {
    const error = Object.assign(new Error('boom'), { digest: 'DIGEST_OF_USER_DATA' });

    reportRequestError(error, request, context);

    const [, options] = captureException.mock.calls[0];
    const sent = JSON.stringify(options);
    for (const secret of ['SECRET_QUERY', 'SECRET_COOKIE', 'SECRET_AUTH', 'maria@example.com', 'DIGEST_OF_USER_DATA', 'cookie', 'authorization', '?']) {
      expect(sent).not.toContain(secret);
    }
  });

  it('keeps only a plain route pattern: a query or an oversized path in routePath is cut', () => {
    reportRequestError(new Error('boom'), request, { ...context, routePath: `/p/[id]?x=${'a'.repeat(500)}` });

    const where = (captureException.mock.calls[0][1] as { extra: { where: string } }).extra.where;
    expect(where).toBe('render /p/[id]');
  });

  it('never throws, whatever it receives or whatever the SDK does', () => {
    captureException.mockImplementationOnce(() => {
      throw new Error('sdk down');
    });
    expect(() => reportRequestError(new Error('boom'), request, context)).not.toThrow();
    expect(() => reportRequestError(null, undefined as never, undefined as never)).not.toThrow();
    expect(() => reportRequestError('string', {} as never, {} as never)).not.toThrow();
  });
});
