export function substituteDesignTokens(mjmlSource: string, colors: Record<string, string>): string {
  return mjmlSource.replace(/\{\{color\.(\w+)\}\}/g, (match, key: string) => {
    if (!(key in colors)) {
      throw new Error(`Unknown design color token: {{color.${key}}} — no such key in DEFAULT_DESIGN_CONFIG.colors`);
    }
    return colors[key];
  });
}
