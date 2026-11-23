/**
 * `error-monitoring` — the two generic seams (`apiHandler` and
 * `toActionError`) report server-side failures to the tracker and nothing
 * else, and an error that crosses both is reported once.
 */
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  getClient: jest.fn(() => ({})),
}));
jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers = new Headers();
    constructor(body: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

import * as Sentry from '@sentry/nextjs';
import { toActionError } from '../actionError';
import { apiHandler } from '../apiHandler';
import { AuthenticationError, ExternalServiceError, GENERIC_USER_MESSAGES, ValidationError } from '../errors';

const captureException = jest.mocked(Sentry.captureException);

const request = {
  method: 'POST',
  url: 'http://localhost/api/orders?token=SECRET_QUERY',
  headers: { get: () => null },
} as unknown as Parameters<ReturnType<typeof apiHandler>>[0];

async function respond(thrown: unknown) {
  const handler = apiHandler(async () => {
    throw thrown;
  });
  return (await handler(request)) as unknown as { status: number; body: Record<string, unknown> };
}

describe('apiHandler reports to the error tracker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('reports a server-side failure once, by method and path without the query, and still answers generic copy', async () => {
    const error = new ExternalServiceError('brevo down');

    const res = await respond(error);

    expect(res.status).toBe(502);
    expect(res.body.error).toBe(GENERIC_USER_MESSAGES.EXTERNAL_SERVICE_ERROR);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'api' },
      extra: { where: 'POST /api/orders' },
    });
  });

  it('reports an untyped throw as a 500', async () => {
    const res = await respond(new TypeError('x is undefined'));

    expect(res.status).toBe(500);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it.each([new ValidationError('bad'), new AuthenticationError()])('does not report the expected failure %p', async (error) => {
    await respond(error);

    expect(captureException).not.toHaveBeenCalled();
  });

  it('answers the same response when the tracker throws', async () => {
    captureException.mockImplementationOnce(() => {
      throw new Error('sdk exploded');
    });

    const res = await respond(new ExternalServiceError('brevo down'));

    expect(res.status).toBe(502);
    expect(res.body.error).toBe(GENERIC_USER_MESSAGES.EXTERNAL_SERVICE_ERROR);
  });
});

describe('toActionError reports to the error tracker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('reports a server-side failure once with the action name, and returns the same result', () => {
    const error = new ExternalServiceError('brevo down');

    const result = toActionError(error, 'updateAddressAction');

    expect(result).toEqual({ error: GENERIC_USER_MESSAGES.EXTERNAL_SERVICE_ERROR, code: 'EXTERNAL_SERVICE_ERROR' });
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { surface: 'action' },
      extra: { where: 'updateAddressAction' },
    });
  });

  it('does not report a validation failure', () => {
    toActionError(new ValidationError('bad'), 'updateAddressAction');

    expect(captureException).not.toHaveBeenCalled();
  });

  it('an action error rethrown into apiHandler is reported once, not twice', async () => {
    const error = new ExternalServiceError('brevo down');
    toActionError(error, 'someAction');

    await respond(error);

    expect(captureException).toHaveBeenCalledTimes(1);
  });
});
