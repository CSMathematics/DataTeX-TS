import {
  createTheme,
  MantineThemeOverride,
  mergeMantineTheme,
  DEFAULT_THEME,
  type MantineColorsTuple,
} from "@mantine/core";
import { baseTheme } from "./base-theme";
import type {
  ThemeDefinition,
  CompiledTheme,
  SemanticTokens,
  ThemeAppearance,
  CustomThemeOverrides,
} from "./theme-types";

// Re-export CompiledTheme for consumers
export type { CompiledTheme } from "./theme-types";

const fullBaseTheme = mergeMantineTheme(DEFAULT_THEME, baseTheme);

/** Generate a 10-step Mantine color scale from a base color */
function generateColorScale(baseHex: string): MantineColorsTuple {
  // Simple algorithm: create 10 steps from light to dark
  // For production, consider using a proper color manipulation library
  const raw = /^#[\da-f]{3}$/i.test(baseHex)
    ? `#${[...baseHex.slice(1)].map((c) => c + c).join("")}`
    : baseHex;
  const hex = (/^#[\da-f]{6}$/i.test(raw) ? raw : "#228be6").slice(1);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  const steps: string[] = [];
  for (let i = 0; i < 10; i++) {
    const ratio = i / 9;
    const mix = (channel: number) => Math.round(i <= 5
      ? channel + (255 - channel) * (1 - i / 5)
      : channel * (1 - (ratio - 5 / 9) * 1.65));
    const nr = mix(r);
    const ng = mix(g);
    const nb = mix(b);
    steps.push(`#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`);
  }
  return [steps[0], steps[1], steps[2], steps[3], steps[4], steps[5], steps[6], steps[7], steps[8], steps[9]] as MantineColorsTuple;
}

/** Generate neutral (gray/dark) scale for the theme */
function generateNeutralScale(appearance: ThemeAppearance): MantineColorsTuple {
  if (appearance === "light") {
    // Light neutral scale (gray)
    return [
      "#f8f9fa", // 0
      "#f1f3f5", // 1
      "#e9ecef", // 2
      "#dee2e6", // 3
      "#ced4da", // 4
      "#adb5bd", // 5
      "#868e96", // 6
      "#495057", // 7
      "#343a40", // 8
      "#212529", // 9
    ];
  } else {
    // Dark neutral scale (dark)
    return [
      "#f1f3f5", // 0
      "#e9ecef", // 1
      "#dee2e6", // 2
      "#ced4da", // 3
      "#25282b", // 4
      "#2e3236", // 5
      "#25282b", // 6
      "#343a40", // 7
      "#212529", // 8
      "#1a1b1e", // 9
    ];
  }
}

/** Apply semantic tokens to create Mantine theme override */
function tokensToMantineOverride(tokens: SemanticTokens, appearance: ThemeAppearance, primaryColorName: string): MantineThemeOverride {
  const { surfaces, text, borders, status, accent } = tokens;

  const primaryScale = generateColorScale(accent.accent);
  const neutralScale = generateNeutralScale(appearance);

  return {
    primaryColor: primaryColorName === "gray" ? "theme-primary" : primaryColorName,
    autoContrast: true,
    colors: {
      [primaryColorName === "gray" ? "theme-primary" : primaryColorName]: primaryScale,
      ...(appearance === "light" ? { gray: neutralScale } : {}),
      ...(appearance === "dark" ? { dark: neutralScale } : {}),
    },
    // Map semantic tokens to Mantine component defaults via CSS variables
    // These will be picked up by the CSSVariablesResolver
    other: {
      // Surfaces (legacy keys for backward compat)
      appBg: surfaces.background,
      sidebarBg: surfaces.sidebar,
      headerBg: surfaces.header,
      statusBarBg: surfaces.statusBar,
      panelBg: surfaces.panel,
      // Text
      appText: text.text,
      appTextMuted: text.textMuted,
      appTextOnAccent: text.textOnAccent,
      // Borders/Interactions
      appBorder: borders.border,
      appBorderStrong: borders.borderStrong,
      appHover: borders.hover,
      appSelection: borders.selection,
      appFocusRing: borders.focusRing,
      // Status
      appSuccess: status.success,
      appWarning: status.warning,
      appDanger: status.danger,
      appInfo: status.info,
      // Accent
      appAccent: accent.accent,
      appAccentHover: accent.accentHover,
      // Legacy aliases for backward compat with resolver
      accentColor: accent.accent,
      borderColor: borders.border,
    },
  };
}

/** Categorical icon colors that still swap with light/dark appearance. */
function buildIconTokens(appearance: ThemeAppearance): Record<string, string> {
  if (appearance === "light") {
    return {
      "--app-icon-folder": "#c2812d",
      "--app-icon-code": "#1c7ed6",
      "--app-icon-bib": "#d9480f",
      "--app-icon-pdf": "#e03131",
      "--app-icon-image": "#9c36b5",
      "--app-icon-package": "#6741d9",
      "--app-icon-data": "#6741d9",
      "--app-icon-default": "#495057",
      "--app-icon-muted": "#868e96",
      // Document outline accents (tuned for >= 4.5:1 AA contrast across light sidebars)
      "--app-outline-part": "#5436b0",
      "--app-outline-chapter": "#185a9a",
      "--app-outline-section": "#085f6e",
      "--app-outline-subsection": "#505861",
      "--app-outline-subsubsection": "#505861",
      "--app-outline-label": "#505861",
    };
  }
  return {
    "--app-icon-folder": "#dcb67a",
    "--app-icon-code": "#4dabf7",
    "--app-icon-bib": "#ffa94d",
    "--app-icon-pdf": "#ff6b6b",
    "--app-icon-image": "#be4bdb",
    "--app-icon-package": "#9775fa",
    "--app-icon-data": "#9775fa",
    "--app-icon-default": "#adb5bd",
    "--app-icon-muted": "#868e96",
    // Document outline accents (tuned for >= 4.5:1 AA contrast across dark sidebars)
    "--app-outline-part": "#b197fc",
    "--app-outline-chapter": "#74c0fc",
    "--app-outline-section": "#66d9e8",
    "--app-outline-subsection": "#ced4da",
    "--app-outline-subsubsection": "#adb5bd",
    "--app-outline-label": "#adb5bd",
  };
}

/** Create CSS variables for app chrome from semantic tokens */
function tokensToCssVariables(tokens: SemanticTokens, appearance: ThemeAppearance): Record<string, string> {
  const { surfaces, text, borders, status, accent } = tokens;
  return {
    "--app-bg": surfaces.background,
    "--app-surface": surfaces.surface,
    "--app-surface-raised": surfaces.surfaceRaised,
    "--app-panel-bg": surfaces.panel,
    "--app-sidebar-bg": surfaces.sidebar,
    "--app-header-bg": surfaces.header,
    "--app-status-bar-bg": surfaces.statusBar,
    "--app-text": text.text,
    "--app-text-muted": text.textMuted,
    "--app-text-on-accent": text.textOnAccent,
    "--app-status-bar-text": getContrastRatio("#ffffff", surfaces.statusBar) >= getContrastRatio("#000000", surfaces.statusBar) ? "#ffffff" : "#000000",
    "--app-border": borders.border,
    "--app-border-strong": borders.borderStrong,
    "--app-hover": borders.hover,
    "--app-selection": borders.selection,
    "--app-focus-ring": borders.focusRing,
    "--app-success": status.success,
    "--app-warning": status.warning,
    "--app-danger": status.danger,
    "--app-info": status.info,
    "--app-success-contrast": getContrastRatio("#ffffff", status.success) >= getContrastRatio("#000000", status.success) ? "#ffffff" : "#000000",
    "--app-warning-contrast": getContrastRatio("#ffffff", status.warning) >= getContrastRatio("#000000", status.warning) ? "#ffffff" : "#000000",
    "--app-danger-contrast": getContrastRatio("#ffffff", status.danger) >= getContrastRatio("#000000", status.danger) ? "#ffffff" : "#000000",
    "--app-info-contrast": getContrastRatio("#ffffff", status.info) >= getContrastRatio("#000000", status.info) ? "#ffffff" : "#000000",
    "--app-accent-color": accent.accent,
    "--app-accent-hover": accent.accentHover,
    "--app-accent-color-dimmed": `color-mix(in srgb, ${accent.accent}, transparent 90%)`,
    ...buildIconTokens(appearance),
  };
}

/** Compile a ThemeDefinition into a CompiledTheme for MantineProvider */
export function compileTheme(def: ThemeDefinition): CompiledTheme {
  const mantineOverride = tokensToMantineOverride(def.tokens, def.appearance, def.primaryColorName || "primary");
  const mergedTheme = mergeMantineTheme(fullBaseTheme, createTheme(mantineOverride));
  const cssVariables = tokensToCssVariables(def.tokens, def.appearance);

  return {
    id: def.id,
    label: def.label,
    appearance: def.appearance,
    accentColor: def.accentColor,
    theme: mergedTheme,
    cssVariables,
    tokens: def.tokens,
  };
}

/** Merge overrides into semantic tokens */
export function applyOverrides(baseTokens: SemanticTokens, overrides: CustomThemeOverrides): SemanticTokens {
  const result: SemanticTokens = {
    surfaces: { ...baseTokens.surfaces, ...overrides.surfaces },
    text: { ...baseTokens.text, ...overrides.text },
    borders: { ...baseTokens.borders, ...overrides.borders },
    status: { ...baseTokens.status, ...overrides.status },
    accent: { ...baseTokens.accent, ...overrides.accent },
  };

  // Handle legacy flat overrides
  if (overrides.appBg) result.surfaces.background = overrides.appBg;
  if (overrides.sidebarBg) result.surfaces.sidebar = overrides.sidebarBg;
  if (overrides.headerBg) result.surfaces.header = overrides.headerBg;
  if (overrides.statusBarBg) result.surfaces.statusBar = overrides.statusBarBg;
  if (overrides.panelBg) result.surfaces.panel = overrides.panelBg;
  if (overrides.primaryColor && /^#[\da-f]{3}([\da-f]{3})?$/i.test(overrides.primaryColor)) {
    result.accent.accent = overrides.primaryColor;
  }
  if (overrides.accentColor) result.accent.accent = overrides.accentColor;
  if (overrides.borderColor) result.borders.border = overrides.borderColor;
  // primaryColor is handled at Mantine theme level via color scale regeneration

  return result;
}

/** Create a compiled theme with overrides applied */
export function compileThemeWithOverrides(
  baseDef: ThemeDefinition,
  overrides: CustomThemeOverrides
): CompiledTheme {
  const mergedTokens = applyOverrides(baseDef.tokens, overrides);
  const defWithOverrides: ThemeDefinition = {
    ...baseDef,
    tokens: mergedTokens,
    // If primaryColor override is a hex, we'd need to regenerate the scale
    // For simplicity, we keep the original primaryColorName and let CSS variables handle accent
  };
  return compileTheme(defWithOverrides);
}

/** Contrast ratio calculation (WCAG) */
export function getContrastRatio(hex1: string, hex2: string): number {
  const luminance = (hex: string): number => {
    const rgb = hexToRgb(hex);
    if (!rgb) return NaN;
    const [r, g, b] = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const l1 = luminance(hex1);
  const l2 = luminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function hexToRgb(hex: string): [number, number, number] | null {
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) return null;
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

/** Validate theme tokens meet minimum contrast requirements */
export function validateThemeContrast(tokens: SemanticTokens): { pass: boolean; issues: string[] } {
  const issues: string[] = [];
  const { surfaces, text, borders, accent } = tokens;

  for (const [name, value] of Object.entries({ ...surfaces, ...text, focusRing: borders.focusRing, accent: accent.accent })) {
    if (!hexToRgb(value)) issues.push(`Invalid color: ${name}`);
  }
  // Text on surfaces
  if (getContrastRatio(text.text, surfaces.background) < 4.5) {
    issues.push("Primary text on background fails AA contrast (4.5:1)");
  }
  if (getContrastRatio(text.textMuted, surfaces.background) < 4.5) {
    issues.push("Muted text on background fails AA contrast (4.5:1)");
  }
  if (getContrastRatio(text.text, surfaces.surface) < 4.5) {
    issues.push("Primary text on surface fails AA contrast");
  }
  if (getContrastRatio(text.text, surfaces.panel) < 4.5) {
    issues.push("Primary text on panel fails AA contrast");
  }
  if (getContrastRatio(text.text, surfaces.sidebar) < 4.5) {
    issues.push("Primary text on sidebar fails AA contrast");
  }
  if (getContrastRatio(text.text, surfaces.header) < 4.5) {
    issues.push("Primary text on header fails AA contrast");
  }
  if (getContrastRatio(text.textOnAccent, accent.accent) < 4.5) {
    issues.push("Text on accent fails AA contrast");
  }

  // Borders
  if (getContrastRatio(borders.border, surfaces.background) < 3) {
    issues.push("Border on background fails AA large text contrast");
  }

  // Focus ring
  if (getContrastRatio(borders.focusRing, surfaces.background) < 3) {
    issues.push("Focus ring on background fails AA large text contrast");
  }

  return { pass: issues.length === 0, issues };
}
