import { postSaveDestination, safeReturnTo } from './returnTo';

describe('safeReturnTo (complete-profile-page-redesign D3)', () => {
  it.each(['/carrinho', '/perfil?x=1', '/produtos/abc'])('keeps the same-origin path %s', (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    ['protocol-relative', '//evil.com'],
    ['backslash trick', '/\\evil.com'],
    ['absolute URL', 'https://evil.com'],
    ['script URL', 'javascript:alert(1)'],
    ['empty', ''],
    ['missing', null],
    ['tab after the slash', '/\t/evil.com'],
    ['newline after the slash', '/\n/evil.com'],
    ['carriage return after the slash', '/\r/evil.com'],
  ])('falls back to / for a %s value', (_label, value) => {
    expect(safeReturnTo(value)).toBe('/');
  });

  it('never sends the buyer back to /completar-perfil itself', () => {
    expect(safeReturnTo('/completar-perfil')).toBe('/');
  });
});

describe('postSaveDestination', () => {
  it('prefers a safe returnTo', () => {
    expect(postSaveDestination('/perfil', true)).toBe('/perfil');
  });

  it('falls back to the cart while a checkout is in progress (Google sign-up from the cart)', () => {
    expect(postSaveDestination(null, true)).toBe('/carrinho');
  });

  it('otherwise goes home', () => {
    expect(postSaveDestination(null, false)).toBe('/');
    expect(postSaveDestination('//evil.com', false)).toBe('/');
  });
});
