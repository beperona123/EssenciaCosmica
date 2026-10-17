import { TextEncoder, TextDecoder } from 'util';
import crypto from 'crypto';
import { ReadableStream as NodeReadableStream } from 'stream/web';

global.TextEncoder = TextEncoder as unknown as typeof TextEncoder;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
global.TextDecoder = TextDecoder as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
global.Request = class Request {} as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
global.Response = class Response {} as any;
if (!global.ReadableStream) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  global.ReadableStream = NodeReadableStream as any;
}


// Crypto-based jose mock: produces real HS256 JWT structures so jwt.spec.ts
// can test signing, verification, expiry, jti uniqueness, and tampered signatures.
// Other specs (auth.service.spec.ts) just check that tokens are defined strings.
//
// Signs/verifies with whatever key the caller actually passes to .sign()/jwtVerify()
// (as jose itself does) rather than a hardcoded secret — every jose consumer in this
// codebase (jwt.ts, remote-preview-gate.ts, ...) passes its own TextEncoder-encoded
// secret, and a mock that ignored it would "verify" a token against the wrong key.
jest.mock('jose', () => {
  const cryptoModule = crypto;

  function b64url(obj: unknown): string {
    return Buffer.from(JSON.stringify(obj)).toString('base64url');
  }

  function keyToBuffer(key: unknown): Buffer {
    if (key instanceof Uint8Array) return Buffer.from(key);
    if (typeof key === 'string') return Buffer.from(key);
    return Buffer.from(String(key));
  }

  function sign(header: string, payload: string, key: unknown): string {
    return cryptoModule
      .createHmac('sha256', keyToBuffer(key))
      .update(`${header}.${payload}`)
      .digest('base64url');
  }

  class MockSignJWT {
    private _payload: Record<string, unknown> = {};
    private _header: Record<string, unknown> = { alg: 'HS256' };

    constructor(payload: Record<string, unknown>) {
      this._payload = { ...payload };
    }

    setProtectedHeader(h: Record<string, unknown>) { this._header = h; return this; }

    setJti(jti: string) { this._payload.jti = jti; return this; }

    setAudience(aud: string | string[]) { this._payload.aud = aud; return this; }

    setIssuedAt(iat?: number) {
      this._payload.iat = iat ?? Math.floor(Date.now() / 1000);
      return this;
    }

    setExpirationTime(exp: string | number) {
      if (typeof exp === 'number') {
        this._payload.exp = exp;
      } else {
        // Parse "15m", "7d", etc.
        const match = String(exp).match(/^(\d+)([smhd])$/);
        if (match) {
          const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
          this._payload.exp = Math.floor(Date.now() / 1000) + Number(match[1]) * (units[match[2]] ?? 1);
        }
      }
      return this;
    }

    async sign(key: unknown) {
      const header = b64url(this._header);
      const payload = b64url(this._payload);
      const signature = sign(header, payload, key);
      return `${header}.${payload}.${signature}`;
    }
  }

  return {
    SignJWT: MockSignJWT,
    jwtVerify: async (token: string, key: unknown, options?: { audience?: string | string[] }) => {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT structure');

      const [header, payload, signature] = parts;
      const expected = sign(header, payload, key);
      if (signature !== expected) throw new Error('Signature verification failed');

      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
      const now = Math.floor(Date.now() / 1000);
      if (decoded.exp && decoded.exp < now) throw new Error('Token expired');

      if (options?.audience) {
        const expectedAud = Array.isArray(options.audience) ? options.audience : [options.audience];
        const tokenAud = Array.isArray(decoded.aud) ? decoded.aud : decoded.aud ? [decoded.aud] : [];
        const hasMatch = expectedAud.some((aud) => tokenAud.includes(aud));
        if (!hasMatch) throw new Error('JWTClaimValidationFailed: aud claim mismatch');
      }

      return { payload: decoded };
    },
    decodeJwt: (token: string) => {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT');
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    },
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
  getProfileAction: jest.fn().mockResolvedValue({
    data: { firstName: '', lastName: '', email: '', phone: '', cpf: '' },
  }),
}));

jest.mock('@/actions/addressActions', () => ({
  getUserAddressesAction: jest.fn().mockResolvedValue({ data: [] }),
  createAddressAction: jest.fn().mockResolvedValue({ success: true }),
  updateAddressAction: jest.fn().mockResolvedValue({ success: true }),
  deleteAddressAction: jest.fn().mockResolvedValue({ success: true }),
  lookupCepAction: jest.fn().mockResolvedValue({ status: 'unavailable' }),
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
    patch: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  },
  get: jest.fn().mockResolvedValue({ data: {} }),
  post: jest.fn().mockResolvedValue({ data: { success: true } }),
  put: jest.fn().mockResolvedValue({ data: {} }),
  patch: jest.fn().mockResolvedValue({ data: {} }),
  delete: jest.fn().mockResolvedValue({ data: {} }),
}));

jest.mock('next/cache', () => ({
  cacheLife: jest.fn(),
  cacheTag: jest.fn(),
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
  updateTag: jest.fn(),
}));
