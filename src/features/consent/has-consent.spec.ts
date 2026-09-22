import { hasConsent } from './has-consent';
import { cookies } from 'next/headers';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
}));

describe('hasConsent', () => {
  const mockCookies = cookies as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should return false if consent cookie is missing', async () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue(undefined),
    });

    expect(await hasConsent('analytics')).toBe(false);
  });

  it('should return false if consent cookie is invalid JSON', async () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: 'invalid-json' }),
    });

    expect(await hasConsent('analytics')).toBe(false);
  });

  it('should return false if category is not granted in valid consent cookie', async () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: JSON.stringify({ analytics: false }) }),
    });

    expect(await hasConsent('analytics')).toBe(false);
  });

  it('should return true if category is granted in valid consent cookie', async () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: JSON.stringify({ analytics: true }) }),
    });

    expect(await hasConsent('analytics')).toBe(true);
  });
});
