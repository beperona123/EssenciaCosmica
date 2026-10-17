import { maskEmail } from './maskEmail';

describe('maskEmail', () => {
  it.each([
    ['ana.souza@gmail.com', 'an***@g***.com'],
    ['ana@empresa.com.br', 'an***@e***.com.br'],
    ['jo@x.io', 'j***@x***.io'],
    ['a@b.co', 'a***@b***.co'],
    ['  Ana@Gmail.COM ', 'an***@g***.com'],
  ])('masks %s as %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });

  it('never returns the full local part or domain label', () => {
    const masked = maskEmail('mariana.oliveira@protonmail.com');
    expect(masked).not.toContain('mariana');
    expect(masked).not.toContain('protonmail');
  });

  it('masks a string with no @ entirely', () => {
    expect(maskEmail('not-an-email')).toBe('***');
  });
});
