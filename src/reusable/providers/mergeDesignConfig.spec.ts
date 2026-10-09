import { DEFAULT_DESIGN_CONFIG, mergeDesignConfig } from './DesignSystemProvider';

/** A design config saved before a token existed still gets that token's default. */
describe('mergeDesignConfig', () => {
  it('keeps saved values and fills in colours the saved config predates', () => {
    const saved = { colors: { primary: '#000001' } };
    const merged = mergeDesignConfig(saved);
    expect(merged.colors.primary).toBe('#000001');
    expect(merged.colors.successOnSurface).toBe(DEFAULT_DESIGN_CONFIG.colors.successOnSurface);
    expect(merged.typography).toEqual(DEFAULT_DESIGN_CONFIG.typography);
  });
  it('treats a stored value that is not a config object as no saved config', () => {
    expect(mergeDesignConfig(null)).toEqual(DEFAULT_DESIGN_CONFIG);
    expect(mergeDesignConfig(42)).toEqual(DEFAULT_DESIGN_CONFIG);
  });

  it('keeps a token default when the saved value was cleared to an empty string', () => {
    expect(mergeDesignConfig({ colors: { errorOnSurface: '' } }).colors.errorOnSurface).toBe(DEFAULT_DESIGN_CONFIG.colors.errorOnSurface);
  });
});
