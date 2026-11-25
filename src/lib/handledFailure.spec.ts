jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), getClient: jest.fn() }));

import * as Sentry from '@sentry/nextjs';
import { ConflictError, ExternalServiceError } from './errors';
import { recordHandledFailure } from './handledFailure';

const captureException = jest.mocked(Sentry.captureException);
const getClient = jest.mocked(Sentry.getClient);

describe('recordHandledFailure', () => {
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    getClient.mockReturnValue({} as ReturnType<typeof Sentry.getClient>);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('logs one redacted entry with status and excerpt, and reports a 502', () => {
    const err = new ExternalServiceError('SuperFrete checkout failed', {
      provider: { provider: 'superfrete', operation: 'checkout', status: 400, body: '{"error":"nota 99","cpf":"123.456.789-09"}' },
    });
    recordHandledFailure('shipment.service', 'shipment s1', err);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(errorSpy.mock.calls[0]);
    expect(logged).toContain('shipment s1');
    expect(logged).toContain('400');
    expect(logged).toContain('nota 99');
    expect(logged).not.toContain('123.456.789-09');
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(captureException.mock.calls[0]?.[1])).toContain('"service"');
  });

  it('logs a 409 as a warning without stack and does not report it', () => {
    recordHandledFailure('shipment.service', 'shipment s1', new ConflictError('O envio mudou.'));
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(warnSpy.mock.calls[0])).not.toMatch(/\bat \w/);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('never throws, even when logging breaks', () => {
    errorSpy.mockImplementation(() => {
      throw new Error('stdout closed');
    });
    expect(() => recordHandledFailure('p', 'w', new Error('x'))).not.toThrow();
  });

  it('still reports when the log call throws, leaving one constant warning line', () => {
    errorSpy.mockImplementationOnce(() => {
      throw new Error('stdout closed secret');
    });
    expect(() => recordHandledFailure('p', 'w', new ExternalServiceError('x'))).not.toThrow();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('secret');
  });
});
