import { TextEncoder, TextDecoder } from 'util';

global.TextEncoder = TextEncoder as any;
global.TextDecoder = TextDecoder as any;

jest.mock('jose', () => {
  return {
    SignJWT: class {
      setProtectedHeader() { return this; }
      setJti() { return this; }
      setIssuedAt() { return this; }
      setExpirationTime() { return this; }
      async sign() { return 'mocked-jwt-token'; }
    },
    jwtVerify: async (token: string) => {
      if (token === 'invalid.token.here') throw new Error('Invalid token');
      return { payload: { userId: '123', role: 'CUSTOMER' } };
    }
  };
});

jest.mock('@prisma/client', () => {
  return {
    PrismaClient: class {
      user = {
        findUnique: jest.fn(),
        create: jest.fn(),
      }
    },
    Role: {
      CUSTOMER: 'CUSTOMER',
      ADMIN: 'ADMIN',
    }
  };
});

jest.mock('@/actions/authActions', () => ({
  requestOTPAction: jest.fn().mockResolvedValue({ success: true }),
  verifyOTPAction: jest.fn().mockResolvedValue({ success: true }),
  registerAction: jest.fn().mockResolvedValue({ success: true }),
  loginAction: jest.fn().mockResolvedValue({ success: true }),
  logoutAction: jest.fn().mockResolvedValue({ success: true }),
  getUserAction: jest.fn().mockResolvedValue({ userId: '123', role: 'CUSTOMER' }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
