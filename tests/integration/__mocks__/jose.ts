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

  setIssuedAt() {
    this.payload.iat = Math.floor(Date.now() / 1000);
    return this;
  }

  setExpirationTime() {
    this.payload.exp = Math.floor(Date.now() / 1000) + 15 * 60;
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

export const jwtVerify = async (token: string) => {
  // Back-compat with the previous static stub token.
  if (token === 'mocked-jwt-token') {
    return { payload: { userId: '123', role: 'CUSTOMER' } };
  }
  return { payload: decode(token) };
};

export const decodeJwt = (token: string) => {
  try {
    return decode(token);
  } catch {
    return { jti: 'test-jti', exp: Math.floor(Date.now() / 1000) + 3600 };
  }
};
