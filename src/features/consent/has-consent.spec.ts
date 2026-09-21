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

  it('should return false if consent cookie is missing', () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue(undefined),
    });

    expect(hasConsent('analytics')).toBe(false);
  });

  it('should return false if consent cookie is invalid JSON', () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: 'invalid-json' }),
    });

    expect(hasConsent('analytics')).toBe(false);
  });

  it('should return false if category is not granted in valid consent cookie', () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: JSON.stringify({ analytics: false }) }),
    });

    expect(hasConsent('analytics')).toBe(false);
  });

  it('should return true if category is granted in valid consent cookie', () => {
    mockCookies.mockReturnValue({
      get: jest.fn().mockReturnValue({ value: JSON.stringify({ analytics: true }) }),
    });

    expect(hasConsent('analytics')).toBe(true);
  });
});
