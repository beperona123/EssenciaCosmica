/**
 * The design-system default fonts are self-hosted by `next/font` in the root layout
 * (preloaded, no render-blocking Google Fonts stylesheet). A font picked in the
 * design editor that the app does not ship still loads from Google Fonts at runtime.
 */
const SHIPPED_FONT_VARIABLES: Record<string, string> = {
  "Cinzel Decorative": "--font-cinzel-decorative",
  Geist: "--font-geist",
};

export function fontFamilyValue(fontName: string, fallback: string): string {
  const variable = Object.hasOwn(SHIPPED_FONT_VARIABLES, fontName)
    ? SHIPPED_FONT_VARIABLES[fontName]
    : undefined;
  return variable ? `var(${variable}), ${fallback}` : `"${fontName}", ${fallback}`;
}

export function googleFontUrl(fontNames: string[]): string | null {
  const families = Array.from(new Set(fontNames))
    .filter((font) => font && !Object.hasOwn(SHIPPED_FONT_VARIABLES, font))
    .map((font) => `family=${font.replace(/ /g, "+")}:wght@300;400;500;700`);
  return families.length ? `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap` : null;
}
