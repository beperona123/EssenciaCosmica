import { hashPassword, comparePassword } from './password';

describe('Password Utilities', () => {
  it('hashes a password deterministically different but comparable', async () => {
    const password = 'mysecretpassword';
    const hash = await hashPassword(password);
    
    expect(hash).not.toBe(password);
    
    const isValid = await comparePassword(password, hash);
    expect(isValid).toBe(true);
  });

  it('returns false for invalid comparison', async () => {
    const password = 'mysecretpassword';
    const hash = await hashPassword(password);
    
    const isValid = await comparePassword('wrongpassword', hash);
    expect(isValid).toBe(false);
  });
});
