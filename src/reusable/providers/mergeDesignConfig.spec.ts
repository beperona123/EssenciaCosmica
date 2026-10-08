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
});
