import { signAccessToken, verifyAccessToken } from './jwt';

describe('JWT Utilities', () => {
  it('signs and verifies a valid token', async () => {
    const payload = { userId: '123', role: 'CUSTOMER' };
    const token = await signAccessToken(payload);
    
    expect(typeof token).toBe('string');
    
    const verified = await verifyAccessToken(token);
    expect(verified).toMatchObject(payload);
  });

  it('returns null for an invalid token', async () => {
    const verified = await verifyAccessToken('invalid.token.here');
    expect(verified).toBeNull();
  });
});
