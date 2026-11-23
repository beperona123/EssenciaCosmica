/**
 * `error-monitoring` "Unexpected errors are reported; expected business
 * failures are not": `isReportable` is the single classification, and
 * `reportError` is a fire-and-forget seam that can never change a response.
 */
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(),
}));

import * as Sentry from '@sentry/nextjs';
import {
  ApplicationError,
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  ExternalServiceError,
  InfrastructureError,
  InputLimitExceededError,
  NotFoundError,
  ProductLimitExceededError,
  RateLimitError,
  RequestTooLargeError,
  ServiceUnavailableError,
  ValidationError,
} from '../errors';
import { isReportable, reportError } from './reportError';

const captureException = jest.mocked(Sentry.captureException);
const getClient = jest.mocked(Sentry.getClient);

/** What Next throws for `redirect()`, `notFound()` and its prerender bookkeeping. */
function controlFlow(digest: string): Error {
  return Object.assign(new Error(digest.split(';')[0]), { digest });
}

describe('isReportable', () => {
  it.each([
    ['ValidationError', new ValidationError('bad')],
    ['AuthenticationError', new AuthenticationError()],
    ['AuthorizationError', new AuthorizationError()],
    ['NotFoundError', new NotFoundError()],
    ['ConflictError', new ConflictError('dup')],
    ['RateLimitError', new RateLimitError()],
    ['ProductLimitExceededError (422)', new ProductLimitExceededError(5)],
    ['InputLimitExceededError (422)', new InputLimitExceededError('too many')],
    ['RequestTooLargeError (413)', new RequestTooLargeError()],
  ])('does not report the expected failure %s', (_name, error) => {
    expect(isReportable(error)).toBe(false);
  });

  it.each([
    ['ExternalServiceError', new ExternalServiceError('brevo down')],
    ['InfrastructureError', new InfrastructureError('missing key')],
    ['ServiceUnavailableError (503)', new ServiceUnavailableError('redis')],
    ['a custom 500 ApplicationError', new ApplicationError('x', 'CUSTOM', 500)],
    ['a bare Error', new Error('boom')],
    ['a TypeError', new TypeError('undefined is not a function')],
    ['a thrown string', 'boom'],
    ['a thrown null', null],
  ])('reports the unexpected failure %s', (_name, error) => {
    expect(isReportable(error)).toBe(true);
  });

  it.each([
    'NEXT_REDIRECT;replace;/login;307;',
    'NEXT_HTTP_ERROR_FALLBACK;404',
    'NEXT_NOT_FOUND',
    'DYNAMIC_SERVER_USAGE',
    'BAILOUT_TO_CLIENT_SIDE_RENDERING',
    'NEXT_PRERENDER_INTERRUPTED',
    'HANGING_PROMISE_REJECTION',
  ])('never reports the Next control-flow error %s', (digest) => {
    expect(isReportable(controlFlow(digest))).toBe(false);
  });

  it('still reports an error whose digest is Next\'s hash of an ordinary failure', () => {
    expect(isReportable(Object.assign(new Error('boom'), { digest: '2871650821' }))).toBe(true);
  });
});

describe('reportError', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    getClient.mockReturnValue({} as ReturnType<typeof Sentry.getClient>);
  });

  it('captures a reportable error once, with the surface and where it happened', () => {
    const error = new ExternalServiceError('brevo down');

    reportError(error, { surface: 'api', where: 'POST /api/orders' });

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'api' },
      extra: { where: 'POST /api/orders' },
    });
  });

  it('captures nothing for an expected failure or a control-flow error', () => {
    reportError(new ValidationError('bad'), { surface: 'api', where: 'POST /api/x' });
    reportError(controlFlow('NEXT_REDIRECT;replace;/x;307;'), { surface: 'action', where: 'a' });

    expect(captureException).not.toHaveBeenCalled();
  });

  it('is a no-op without a client (no DSN, or the SDK was never initialised)', () => {
    getClient.mockReturnValue(undefined);

    reportError(new Error('boom'), { surface: 'api', where: 'GET /x' });

    expect(captureException).not.toHaveBeenCalled();
  });

  it('reports the same error object once even when it crosses two seams', () => {
    const error = new Error('boom');

    reportError(error, { surface: 'action', where: 'inner' });
    reportError(error, { surface: 'api', where: 'outer' });

    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('treats a reported wrapper and its cause chain as one report', () => {
    const root = new Error('db down');
    const wrapper = new ExternalServiceError('wrapped', { cause: new Error('mid', { cause: root }) });

    reportError(wrapper, { surface: 'api', where: 'a' });
    reportError(root, { surface: 'action', where: 'b' });

    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('does not report a wrapper whose cause was already reported (inner seam first, outer seam wraps it)', () => {
    const inner = new Error('db down');
    reportError(inner, { surface: 'action', where: 'inner' });

    const outer = new ExternalServiceError('wrapped', { cause: inner });
    reportError(outer, { surface: 'api', where: 'outer' });

    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('survives a cause chain that loops', () => {
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    Object.defineProperty(a, 'cause', { value: b });

    expect(() => reportError(b, { surface: 'api', where: 'x' })).not.toThrow();
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('never throws, whatever the SDK does, and hands nothing back to await', () => {
    captureException.mockImplementation(() => {
      throw new Error('sdk exploded');
    });
    expect(reportError(new Error('boom'), { surface: 'api', where: 'x' })).toBeUndefined();

    getClient.mockImplementation(() => {
      throw new Error('no client');
    });
    expect(reportError(new Error('boom'), { surface: 'api', where: 'x' })).toBeUndefined();
  });

  it('does not report an error again after a failed capture of another', () => {
    captureException.mockImplementationOnce(() => {
      throw new Error('sdk exploded');
    });
    const first = new Error('first');
    const second = new Error('second');

    reportError(first, { surface: 'api', where: 'x' });
    reportError(second, { surface: 'api', where: 'x' });

    expect(captureException).toHaveBeenCalledTimes(2);
  });
});
