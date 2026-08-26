export class SignJWT {
  setProtectedHeader() { return this; }
  setIssuedAt() { return this; }
  setExpirationTime() { return this; }
  setJti() { return this; }
  async sign() { return 'mocked-jwt-token'; }
}

export const jwtVerify = async () => ({ payload: { userId: '123', role: 'CUSTOMER' } });
export const decodeJwt = () => ({ jti: 'test-jti', exp: Math.floor(Date.now() / 1000) + 3600 });
