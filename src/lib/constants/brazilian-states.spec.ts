import { BRAZILIAN_STATES, UF_CODES, ufSchema, stateName } from './brazilian-states';

describe('brazilian-states', () => {
  it('lists the 26 states plus the Distrito Federal, each once', () => {
    expect(BRAZILIAN_STATES).toHaveLength(27);
    expect(new Set(UF_CODES).size).toBe(27);
    expect(UF_CODES).toContain('DF');
    expect(stateName('SP')).toBe('São Paulo');
    expect(stateName('DF')).toBe('Distrito Federal');
  });

  it('accepts only the 27 upper-case abbreviations', () => {
    expect(ufSchema.safeParse('SP').success).toBe(true);
    expect(ufSchema.safeParse('TO').success).toBe(true);
    for (const bad of ['XX', 'sp', 'S', 'SPP', '', 'ZZ']) {
      expect(ufSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('explains a rejected UF in pt-BR', () => {
    const result = ufSchema.safeParse('XX');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Selecione um estado da lista');
  });
});
