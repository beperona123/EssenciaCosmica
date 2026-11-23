"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetStorageItem,
} from "@/lib/safeStorage";

export type DesignConfig = {
  colors: {
    surface: string;
    surfaceContainer: string;
    onSurface: string;
    outline: string;
    primary: string;
    primaryContainer: string;
    secondary: string;
    secondaryContainer: string;
    tertiary: string;
    tertiaryContainer: string;
    umber: string;
    starlight: string;
    voidBlack: string;
    textOnImageLight: string;
    textOnImageDark: string;
    logoColor: string;
    pureWhite: string;
    success: string;
    successContainer: string;
    error: string;
    errorContainer: string;
    warning: string;
    warningContainer: string;
    info: string;
    infoContainer: string;
    /** Status text drawn straight on the light `surface` (AA, 4.5:1): order statuses, discounts, reasons. */
    successOnSurface: string;
    errorOnSurface: string;
    warningOnSurface: string;
    infoOnSurface: string;
  };
  typography: {
    headlineFont: string;
    bodyFont: string;
    labelFont: string;
  };
  spacing: {
    radius: string;
    pageMargin: string;
  };
  components: {
    buttonGradient: string;
    buttonShadow: string;
    buttonTextColor: string;
    navbarHoverColor: string;
    navbarTransitionDuration: string;
  };
};

export const DEFAULT_DESIGN_CONFIG: DesignConfig = {
  colors: {
    surface: "#d6cede",
    surfaceContainer: "#261E1A",
    onSurface: "#F0DFD8",
    outline: "#8A919C",
    // #167FCC darkened just enough for white button text to meet WCAG AA (4.95:1; storefront-accessibility).
    primary: "#1474BB",
    primaryContainer: "#3C95E4",
    secondary: "#9342B3",
    secondaryContainer: "#721F93",
    tertiary: "#9E7C65",
    tertiaryContainer: "#AD8A72",
    umber: "#2A211D",
    starlight: "#A4CEEB",
    voidBlack: "#000000",
    pureWhite: "#FFFFFF",
    textOnImageLight: "#111111", // Off-black
    textOnImageDark: "#F5F5F5",  // Off-white
    logoColor: "#FFFFFF",
    success: "#16A34A",
    successContainer: "#DCFCE7",
    error: "#DC2626",
    errorContainer: "#FEE2E2",
    warning: "#D97706",
    warningContainer: "#FEF3C7",
    info: "#2563EB",
    infoContainer: "#DBEAFE",
    // The plain status colours fall to about 2-3:1 as text on `surface`; these meet AA (storefront-accessibility).
    successOnSurface: "#016630",
    errorOnSurface: "#9F0712",
    warningOnSurface: "#7B3306",
    infoOnSurface: "#193CB8",
  },
  typography: {
    headlineFont: "Cinzel Decorative",
    bodyFont: "Geist",
    labelFont: "Geist",
  },
  spacing: {
    radius: "0.5rem",
    pageMargin: "5vw",
  },
  components: {
    buttonGradient: "linear-gradient(to right, #1474BB, #3C95E4)",
    buttonShadow: "0 0 20px rgba(22, 127, 204, 0.3)",
    buttonTextColor: "#FFFFFF",
    navbarHoverColor: "#9342B3",
    navbarTransitionDuration: "0.3s",
  }
};

/**
 * A saved config over the defaults, one level deep: a config saved before a
 * token existed (e.g. the `*OnSurface` colours) still gets that token's default.
 */
export function mergeDesignConfig(
  saved: unknown,
  base: DesignConfig = DEFAULT_DESIGN_CONFIG,
  { keepBlank = false }: { keepBlank?: boolean } = {},
): DesignConfig {
  // Anything that isn't a config object (`null`, a number) counts as nothing saved.
  const config = isPlainObject(saved) ? saved : {};
  return {
    colors: withDefaults(base.colors, config.colors, keepBlank),
    typography: withDefaults(base.typography, config.typography, keepBlank),
    spacing: withDefaults(base.spacing, config.spacing, keepBlank),
    components: withDefaults(base.components, config.components, keepBlank),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `values` over `defaults`, for known keys and string values only (never an
 * `[object Object]` CSS variable). A blank string keeps the default, except
 * for an editor update (`keepBlank`), where a field must be clearable while
 * typing; rendering still falls back to the default for it (the provider's `css`).
 */
function withDefaults<T extends object>(defaults: T, values: unknown, keepBlank = false): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (!isPlainObject(values)) return out as T;
  for (const key of Object.keys(defaults)) {
    const value = values[key];
    if (typeof value === 'string' && (keepBlank || value.trim() !== '')) out[key] = value;
  }
  return out as T;
}

// `updateConfig` deep-merges each nested section (see its implementation below),
// so a caller may supply just the keys it's changing within any section.
export type PartialDesignConfig = {
  [K in keyof DesignConfig]?: Partial<DesignConfig[K]>;
};

type DesignSystemContextType = {
  config: DesignConfig;
  updateConfig: (newConfig: PartialDesignConfig) => void;
  resetConfig: () => void;
  exportConfig: () => void;
  importConfig: (jsonString: string) => void;
};

const DesignSystemContext = createContext<DesignSystemContextType | undefined>(
  undefined
);

export function useDesignSystem() {
  const context = useContext(DesignSystemContext);
  if (!context) {
    throw new Error(
      "useDesignSystem must be used within a DesignSystemProvider"
    );
  }
  return context;
}

export function DesignSystemProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [config, setConfig] = useState<DesignConfig>(DEFAULT_DESIGN_CONFIG);
  const [, setMounted] = useState(false);

  useEffect(() => {
    // One-time read of an external system (localStorage) on mount — there's no
    // change-subscription API for same-tab localStorage to wrap this in.
    const saved = safeGetStorageItem("essencia-design-config");
    if (saved.ok && saved.value) {
      try {
        const parsed = JSON.parse(saved.value);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setConfig(mergeDesignConfig(parsed));
      } catch (e) {
        console.error("Failed to parse design config", e);
      }
    }
    setMounted(true);
  }, []);

  const updateConfig = (newConfig: PartialDesignConfig) => {
    setConfig((prev) => {
      // Known keys and strings only; a field cleared while typing stays empty.
      const updated = mergeDesignConfig(newConfig, prev, { keepBlank: true });
      safeSetStorageItem("essencia-design-config", JSON.stringify(updated));
      return updated;
    });
  };

  const resetConfig = () => {
    setConfig(DEFAULT_DESIGN_CONFIG);
    safeRemoveStorageItem("essencia-design-config");
  };

  const exportConfig = () => {
    const dataStr =
      "data:text/json;charset=utf-8," +
      encodeURIComponent(JSON.stringify(config, null, 2));
    const downloadAnchorNode = document.createElement("a");
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "design-config.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const importConfig = (jsonString: string) => {
    try {
      const parsed = JSON.parse(jsonString);
      // An imported file is normalized like a load (blanks keep the defaults), not like a keystroke.
      const imported = mergeDesignConfig(parsed);
      safeSetStorageItem("essencia-design-config", JSON.stringify(imported));
      setConfig(imported);
    } catch (e) {
      console.error("Failed to import config", e);
      throw e;
    }
  };

  const buildGoogleFontUrl = (fontNames: string[]) => {
    const uniqueFonts = Array.from(new Set(fontNames)).filter(Boolean);
    if (uniqueFonts.length === 0) return null;
    const families = uniqueFonts
      .map((font) => `family=${font.replace(/ /g, "+")}:wght@300;400;500;700`)
      .join("&");
    return `https://fonts.googleapis.com/css2?${families}&display=swap`;
  };

  // What the page renders: the config with blank fields (cleared in the
  // editor) back on their defaults. Fonts and CSS variables both read it.
  const css = useMemo(() => mergeDesignConfig(config), [config]);
  const fontUrl = buildGoogleFontUrl([
    css.typography.headlineFont,
    css.typography.bodyFont,
    css.typography.labelFont,
  ]);

  return (
    <DesignSystemContext.Provider
      value={{ config, updateConfig, resetConfig, exportConfig, importConfig }}
    >
      {fontUrl && <link href={fontUrl} rel="stylesheet" />}
      <style
        // Blank values (a field cleared in the editor) fall back to the defaults here, in one place.
        dangerouslySetInnerHTML={{
          __html: `
        :root {
          --color-surface: ${css.colors.surface};
          --color-surface-container: ${css.colors.surfaceContainer};
          --color-on-surface: ${css.colors.onSurface};
          --color-outline: ${css.colors.outline};
          --color-primary: ${css.colors.primary};
          --color-primary-container: ${css.colors.primaryContainer};
          --color-secondary: ${css.colors.secondary};
          --color-secondary-container: ${css.colors.secondaryContainer};
          --color-tertiary: ${css.colors.tertiary};
          --color-tertiary-container: ${css.colors.tertiaryContainer};
          --color-umber: ${css.colors.umber};
          --color-starlight: ${css.colors.starlight};
          --color-pure-white: ${css.colors.pureWhite};
          --color-void-black: ${css.colors.voidBlack};
          --color-text-on-image-light: ${css.colors.textOnImageLight};
          --color-text-on-image-dark: ${css.colors.textOnImageDark};
          --color-logo-color: ${css.colors.logoColor};
          --color-success: ${css.colors.success};
          --color-success-container: ${css.colors.successContainer};
          --color-error: ${css.colors.error};
          --color-error-container: ${css.colors.errorContainer};
          --color-warning: ${css.colors.warning};
          --color-warning-container: ${css.colors.warningContainer};
          --color-info: ${css.colors.info};
          --color-info-container: ${css.colors.infoContainer};
          --color-success-on-surface: ${css.colors.successOnSurface};
          --color-error-on-surface: ${css.colors.errorOnSurface};
          --color-warning-on-surface: ${css.colors.warningOnSurface};
          --color-info-on-surface: ${css.colors.infoOnSurface};
          
          --font-headline: "${css.typography.headlineFont}", serif;
          --font-body: "${css.typography.bodyFont}", sans-serif;
          --font-label: "${css.typography.labelFont}", sans-serif;
          
          --radius: ${css.spacing.radius};
          --page-margin: ${css.spacing.pageMargin};

          --button-gradient: ${css.components.buttonGradient};
          --button-shadow: ${css.components.buttonShadow};
          --button-text-color: ${css.components.buttonTextColor};
          --navbar-hover-color: ${css.components.navbarHoverColor};
          --navbar-transition-duration: ${css.components.navbarTransitionDuration};
        }
      `,
        }}
      />
      {/* To avoid hydration mismatch, only render children when mounted if needed, but since it's just CSS vars, it's fine */}
      <div style={{ display: 'contents' }}>
        {children}
      </div>
    </DesignSystemContext.Provider>
  );
}
