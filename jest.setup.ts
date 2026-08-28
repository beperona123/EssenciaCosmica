import { TextEncoder, TextDecoder } from 'util';

global.TextEncoder = TextEncoder as any;
global.TextDecoder = TextDecoder as any;

global.Request = class Request {} as any;
global.Response = class Response {} as any;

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

jest.mock('@/actions/profileActions', () => ({
  updatePersonalDataAction: jest.fn().mockResolvedValue({ success: true }),
  changePasswordAction: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock('@/actions/addressActions', () => ({
  createAddressAction: jest.fn().mockResolvedValue({ success: true }),
  updateAddressAction: jest.fn().mockResolvedValue({ success: true }),
  deleteAddressAction: jest.fn().mockResolvedValue({ success: true }),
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

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({ data: {} }),
    post: jest.fn().mockResolvedValue({ data: { success: true } }),
    put: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  },
  get: jest.fn().mockResolvedValue({ data: {} }),
  post: jest.fn().mockResolvedValue({ data: { success: true } }),
  put: jest.fn().mockResolvedValue({ data: {} }),
  delete: jest.fn().mockResolvedValue({ data: {} }),
}));
