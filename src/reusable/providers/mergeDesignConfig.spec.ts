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
  it('ignores sections that are not objects and values that are not strings', () => {
    const merged = mergeDesignConfig({ colors: 'red', typography: { headlineFont: {} }, spacing: ['x'] });
    expect(merged).toEqual(DEFAULT_DESIGN_CONFIG);
    expect(Object.keys(merged.colors)).toEqual(Object.keys(DEFAULT_DESIGN_CONFIG.colors));
  });

  it('merges onto a given base config', () => {
    const current = mergeDesignConfig({ colors: { primary: '#123456' } });
    const updated = mergeDesignConfig({ colors: { surface: '#ffffff' } }, current);
    expect(updated.colors.primary).toBe('#123456');
    expect(updated.colors.surface).toBe('#ffffff');
  });
  it('an editor update may clear a field (keepBlank), so it can be retyped', () => {
    const current = mergeDesignConfig({});
    const updated = mergeDesignConfig({ typography: { headlineFont: '' } }, current, { keepBlank: true });
    expect(updated.typography.headlineFont).toBe('');
    // …and rendering falls back to the default for it.
    expect(mergeDesignConfig(updated).typography.headlineFont).toBe(DEFAULT_DESIGN_CONFIG.typography.headlineFont);
  });
  it('a whitespace-only font name keeps the default (never a broken Google Fonts family)', () => {
    expect(mergeDesignConfig({ typography: { headlineFont: '   ' } }).typography.headlineFont).toBe(
      DEFAULT_DESIGN_CONFIG.typography.headlineFont,
    );
  });
});
