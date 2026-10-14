/**
 * `parseProviderResponse` — a response outside its contract fails as an
 * `ExternalServiceError` whose provider name and field list stay internal
 * (`user-safe-error-messages` D5).
 */
import { z } from 'zod';
import { ExternalServiceError } from './errors';
import { parseProviderResponse } from './providerContract';

describe('parseProviderResponse', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('returns the parsed data for a response inside the contract', () => {
    expect(parseProviderResponse('Brevo', z.object({ messageId: z.string() }), { messageId: 'm1' })).toEqual({
      messageId: 'm1',
    });
  });

  it('a response outside the contract names the provider and fields only in the internal message', () => {
    let error: unknown;
    try {
      parseProviderResponse('SuperFrete', z.object({ balance: z.number() }), { balance: 'x' });
    } catch (e) {
      error = e;
    }

    expect(error).toBeInstanceOf(ExternalServiceError);
    const typed = error as ExternalServiceError;
    expect(typed.message).toContain('SuperFrete');
    expect(typed.message).toContain('balance');
    expect(typed.userMessage).toBeUndefined();
  });
});
