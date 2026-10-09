"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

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
export function mergeDesignConfig(saved: unknown): DesignConfig {
  // Anything that isn't a config object (`null`, a number) counts as nothing saved.
  const config = (saved && typeof saved === 'object' ? saved : {}) as PartialDesignConfig;
  return {
    colors: withDefaults(DEFAULT_DESIGN_CONFIG.colors, config.colors),
    typography: withDefaults(DEFAULT_DESIGN_CONFIG.typography, config.typography),
    spacing: withDefaults(DEFAULT_DESIGN_CONFIG.spacing, config.spacing),
    components: withDefaults(DEFAULT_DESIGN_CONFIG.components, config.components),
  };
}

/** `values` over `defaults`, skipping blanks: a value cleared to '' keeps the default, not an empty CSS variable. */
function withDefaults<T extends object>(defaults: T, values: Partial<T> | undefined): T {
  const out = { ...defaults } as Record<string, unknown>;
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value !== '' && value !== null && value !== undefined) out[key] = value;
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
    const saved = localStorage.getItem("essencia-design-config");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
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
      const updated = {
        ...prev,
        ...newConfig,
        colors: { ...prev.colors, ...(newConfig.colors || {}) },
        typography: { ...prev.typography, ...(newConfig.typography || {}) },
        spacing: { ...prev.spacing, ...(newConfig.spacing || {}) },
        components: { ...(prev.components || DEFAULT_DESIGN_CONFIG.components), ...(newConfig.components || {}) },
      };
      localStorage.setItem("essencia-design-config", JSON.stringify(updated));
      return updated;
    });
  };

  const resetConfig = () => {
    setConfig(DEFAULT_DESIGN_CONFIG);
    localStorage.removeItem("essencia-design-config");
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
      updateConfig(parsed);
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

  const fontUrl = buildGoogleFontUrl([
    config.typography.headlineFont,
    config.typography.bodyFont,
    config.typography.labelFont,
  ]);

  return (
    <DesignSystemContext.Provider
      value={{ config, updateConfig, resetConfig, exportConfig, importConfig }}
    >
      {fontUrl && <link href={fontUrl} rel="stylesheet" />}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        :root {
          --color-surface: ${config.colors.surface};
          --color-surface-container: ${config.colors.surfaceContainer};
          --color-on-surface: ${config.colors.onSurface};
          --color-outline: ${config.colors.outline};
          --color-primary: ${config.colors.primary};
          --color-primary-container: ${config.colors.primaryContainer};
          --color-secondary: ${config.colors.secondary};
          --color-secondary-container: ${config.colors.secondaryContainer};
          --color-tertiary: ${config.colors.tertiary};
          --color-tertiary-container: ${config.colors.tertiaryContainer};
          --color-umber: ${config.colors.umber};
          --color-starlight: ${config.colors.starlight};
          --color-pure-white: ${config.colors.pureWhite};
          --color-void-black: ${config.colors.voidBlack};
          --color-text-on-image-light: ${config.colors.textOnImageLight || "#000000"};
          --color-text-on-image-dark: ${config.colors.textOnImageDark || "#FFFFFF"};
          --color-logo-color: ${config.colors.logoColor || "#FFFFFF"};
          --color-success: ${config.colors.success || "#16A34A"};
          --color-success-container: ${config.colors.successContainer || "#DCFCE7"};
          --color-error: ${config.colors.error || "#DC2626"};
          --color-error-container: ${config.colors.errorContainer || "#FEE2E2"};
          --color-warning: ${config.colors.warning || "#D97706"};
          --color-warning-container: ${config.colors.warningContainer || "#FEF3C7"};
          --color-info: ${config.colors.info || "#2563EB"};
          --color-info-container: ${config.colors.infoContainer || "#DBEAFE"};
          --color-success-on-surface: ${config.colors.successOnSurface || "#016630"};
          --color-error-on-surface: ${config.colors.errorOnSurface || "#9F0712"};
          --color-warning-on-surface: ${config.colors.warningOnSurface || "#7B3306"};
          --color-info-on-surface: ${config.colors.infoOnSurface || "#193CB8"};
          
          --font-headline: "${config.typography.headlineFont}", serif;
          --font-body: "${config.typography.bodyFont}", sans-serif;
          --font-label: "${config.typography.labelFont}", sans-serif;
          
          --radius: ${config.spacing.radius};
          --page-margin: ${config.spacing.pageMargin};

          --button-gradient: ${config.components?.buttonGradient || DEFAULT_DESIGN_CONFIG.components.buttonGradient};
          --button-shadow: ${config.components?.buttonShadow || DEFAULT_DESIGN_CONFIG.components.buttonShadow};
          --button-text-color: ${config.components?.buttonTextColor || DEFAULT_DESIGN_CONFIG.components.buttonTextColor};
          --navbar-hover-color: ${config.components?.navbarHoverColor || DEFAULT_DESIGN_CONFIG.components.navbarHoverColor};
          --navbar-transition-duration: ${config.components?.navbarTransitionDuration || DEFAULT_DESIGN_CONFIG.components.navbarTransitionDuration};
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
