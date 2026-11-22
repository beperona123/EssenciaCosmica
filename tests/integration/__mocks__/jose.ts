import crypto from 'crypto';

// jose test double for the integration suite. Unlike a no-op stub it round-trips
// the JWT payload through the base64url-encoded middle segment, so guards that
// read the decoded `role` (e.g. `requireAdmin`) see the real minted claims.
// Signature verification is skipped; structure is not.

function encode(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `mockheader.${body}.mocksig`;
}

function decode(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid mock JWT');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

export class SignJWT {
  private payload: Record<string, unknown>;

  constructor(payload: Record<string, unknown> = {}) {
    this.payload = { ...payload };
  }

  setProtectedHeader() {
    return this;
  }

  // Honours an explicit instant like the real `jose` does (the app passes
  // fractional epoch seconds, `fix-auth-session-hardening`).
  setIssuedAt(input?: number) {
    this.payload.iat = typeof input === 'number' ? input : Math.floor(Date.now() / 1000);
    return this;
  }

  setExpirationTime() {
    this.payload.exp = Math.floor(Date.now() / 1000) + 15 * 60;
    return this;
  }

  setAudience(aud?: string | string[]) {
    this.payload.aud = aud;
    return this;
  }

  setJti(jti?: string) {
    this.payload.jti = jti ?? crypto.randomUUID();
    return this;
  }

  async sign() {
    if (!this.payload.jti) this.payload.jti = crypto.randomUUID();
    if (!this.payload.exp) this.payload.exp = Math.floor(Date.now() / 1000) + 15 * 60;
    return encode(this.payload);
  }
}

export const jwtVerify = async (token: string, _key?: unknown, options?: { audience?: string | string[] }) => {
  // Back-compat with the previous static stub token.
  if (token === 'mocked-jwt-token') {
    return { payload: { userId: '123', role: 'CUSTOMER', aud: 'storefront' } };
  }
  const payload = decode(token);
  if (options?.audience) {
    const expectedAud = Array.isArray(options.audience) ? options.audience : [options.audience];
    const tokenAud = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    const hasMatch = expectedAud.some((aud) => tokenAud.includes(aud));
    if (!hasMatch) throw new Error('JWTClaimValidationFailed: aud claim mismatch');
  }
  return { payload };
};

export const decodeJwt = (token: string) => {
  try {
    return decode(token);
  } catch {
    return { jti: 'test-jti', exp: Math.floor(Date.now() / 1000) + 3600 };
  }
};
