/**
 * `auth-terms-and-entry-fixes` (B-10): the special-character rule accepts any
 * non-alphanumeric ASCII symbol, `#` included.
 */
import { passwordSchema, PASSWORD_SPECIAL_CHAR_REGEX } from './auth.schema';

describe('password rule', () => {
  it.each(['Abcdef1#', 'Abcdef1@', 'Abcdef1-', 'Abcdef1_', 'Abcdef1.', 'Abcdef1~'])('accepts %s', (password) => {
    expect(passwordSchema.safeParse({ password }).success).toBe(true);
  });

  it.each([
    ['no symbol', 'Abcdefg1'],
    ['too short', 'Abc1#'],
    ['no uppercase', 'abcdef1#'],
    ['a space', 'Abc def1#'],
  ])('rejects %s', (_label, password) => {
    expect(passwordSchema.safeParse({ password }).success).toBe(false);
  });

  it('shares the special-character predicate with the requirements list', () => {
    expect(PASSWORD_SPECIAL_CHAR_REGEX.test('#')).toBe(true);
    expect(PASSWORD_SPECIAL_CHAR_REGEX.test('a')).toBe(false);
    expect(PASSWORD_SPECIAL_CHAR_REGEX.test('1')).toBe(false);
  });
});
