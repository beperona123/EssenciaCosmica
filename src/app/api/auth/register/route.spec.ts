/**
 * `auth-terms-and-entry-fixes` — the e-mail sign-up route refuses an account
 * without acceptance of the Terms of Use and Privacy Policy.
 */
const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };

jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
}));

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    body: unknown;
    headers = new Map<string, string>();
    constructor(body?: unknown, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
    static json(body: unknown, init?: { status?: number }) {
      return new MockNextResponse(body, init);
    }
  }
  return { NextResponse: MockNextResponse };
});

jest.mock('@/services/auth.service', () => ({
  AuthService: { register: jest.fn() },
  registrationNotAuthorizedError: jest.fn(),
}));

import { POST } from './route';
import { AuthService } from '@/services/auth.service';

const VALID_BODY = {
  registerToken: 'reg-token-123',
  email: 'buyer@example.com',
  password: 'StrongPassword1#',
  name: 'Maria Silva',
  phone: '(11) 99999-9999',
  cpf: '529.982.247-25',
  address: {
    cep: '01001-000',
    street: 'Praça da Sé',
    number: '100',
    district: 'Sé',
    city: 'São Paulo',
    state: 'SP',
  },
};

function makeRequest(body: unknown) {
  return {
    json: async () => body,
    headers: { get: () => null },
  } as unknown as Parameters<typeof POST>[0];
}

type MockResponse = { status: number; body: { code?: string } };

describe('POST /api/auth/register (terms acceptance)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['missing agreeToTerms', VALID_BODY],
    ['agreeToTerms: false', { ...VALID_BODY, agreeToTerms: false }],
  ])('rejects %s with 400 VALIDATION_ERROR without calling AuthService.register', async (_label, payload) => {
    const res = (await POST(makeRequest(payload), { params: Promise.resolve({}) })) as unknown as MockResponse;

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(AuthService.register).not.toHaveBeenCalled();
  });

  it('accepts agreeToTerms: true and passes it to AuthService.register', async () => {
    (AuthService.register as jest.Mock).mockResolvedValueOnce({ accessToken: 'at', refreshToken: 'rt' });

    const res = (await POST(makeRequest({ ...VALID_BODY, agreeToTerms: true }), {
      params: Promise.resolve({}),
    })) as unknown as MockResponse;

    expect(res.status).toBe(201);
    expect(AuthService.register).toHaveBeenCalledWith(
      expect.objectContaining({ agreeToTerms: true }),
      'reg-token-123',
    );
  });
});
