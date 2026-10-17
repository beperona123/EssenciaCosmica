import { authProviderOf, AUTH_PROVIDERS } from './authProvider';

describe('authProvider', () => {
  it('exports AUTH_PROVIDERS constant', () => {
    expect(AUTH_PROVIDERS).toEqual(['LOCAL', 'GOOGLE']);
  });

  describe('authProviderOf', () => {
    it.each([
      ['LOCAL', 'LOCAL'],
      ['local', 'LOCAL'],
      [' Local ', 'LOCAL'],
      ['lOcAl', 'LOCAL'],
    ])('maps %s to LOCAL', (input, expected) => {
      expect(authProviderOf(input)).toBe(expected);
    });

    it.each([
      ['GOOGLE', 'GOOGLE'],
      ['google', 'GOOGLE'],
      [' Google ', 'GOOGLE'],
      ['GoOgLe', 'GOOGLE'],
    ])('maps %s to GOOGLE', (input, expected) => {
      expect(authProviderOf(input)).toBe(expected);
    });

    it.each([
      [null],
      [undefined],
      [''],
      ['   '],
      ['github'],
      ['facebook'],
      ['apple'],
      ['invalid'],
      [123 as unknown as string],
    ])('maps unknown/invalid %s to null (fails closed)', (input) => {
      expect(authProviderOf(input)).toBeNull();
    });
  });
});
