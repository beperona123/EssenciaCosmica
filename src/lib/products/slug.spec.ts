import { slugify, uniqueSlug, isUuidShaped, RESERVED_SLUGS } from './slug';

describe('slugify', () => {
  it('lowercases, removes accents and joins words with single hyphens', () => {
    expect(slugify('Óleo Desejo')).toBe('oleo-desejo');
    expect(slugify('  Essência   Cósmica!! ')).toBe('essencia-cosmica');
    expect(slugify('Açaí & Ylang--Ylang')).toBe('acai-ylang-ylang');
  });

  it('falls back to "produto" when nothing usable remains', () => {
    expect(slugify('***')).toBe('produto');
    expect(slugify('')).toBe('produto');
  });
});

describe('uniqueSlug', () => {
  it('returns the base slug when it is free', () => {
    expect(uniqueSlug('Desejo', new Set())).toBe('desejo');
  });

  it('appends -2, -3 ... on collision', () => {
    expect(uniqueSlug('Desejo', new Set(['desejo']))).toBe('desejo-2');
    expect(uniqueSlug('Desejo', new Set(['desejo', 'desejo-2']))).toBe('desejo-3');
  });

  it('never returns a reserved storefront path', () => {
    for (const reserved of RESERVED_SLUGS) {
      expect(uniqueSlug(reserved, new Set())).not.toBe(reserved);
    }
    expect(uniqueSlug('Não encontrado', new Set())).toBe('nao-encontrado-2');
  });

  it('never returns a UUID-shaped slug', () => {
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    expect(isUuidShaped(uniqueSlug(uuid, new Set()))).toBe(false);
  });
});

describe('isUuidShaped', () => {
  it('recognises a UUID and nothing else', () => {
    expect(isUuidShaped('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(isUuidShaped('desejo')).toBe(false);
    expect(isUuidShaped('123e4567-e89b-12d3-a456')).toBe(false);
  });
});
