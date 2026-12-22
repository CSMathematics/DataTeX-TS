import type { MantineThemeOverride } from "@mantine/core";

/** Semantic surface tokens used across the app chrome */
export interface SurfaceTokens {
  /** Main app background */
  background: string;
  /** Elevated surfaces (cards, modals, dropdowns) */
  surface: string;
  /** Higher elevation (tooltips, popovers) */
  surfaceRaised: string;
  /** Side panels (file tree, database, AI) */
  panel: string;
  /** Left sidebar / activity bar */
  sidebar: string;
  /** Top header / navigation bar */
  header: string;
  /** Bottom status bar */
  statusBar: string;
}

/** Semantic text tokens */
export interface TextTokens {
  /** Primary text on surfaces */
  text: string;
  /** Muted/secondary text */
  textMuted: string;
  /** Text on accent backgrounds */
  textOnAccent: string;
}

/** Semantic border/interaction tokens */
export interface BorderTokens {
  /** Default borders */
  border: string;
  /** Stronger borders (focus, active) */
  borderStrong: string;
  /** Hover backgrounds */
  hover: string;
  /** Selection backgrounds */
  selection: string;
  /** Focus ring color */
  focusRing: string;
}

/** Semantic status/feedback tokens */
export interface StatusTokens {
  success: string;
  warning: string;
  danger: string;
  info: string;
}

/** Accent tokens */
export interface AccentTokens {
  accent: string;
  accentHover: string;
}

/** Complete semantic token set for a theme */
export interface SemanticTokens {
  surfaces: SurfaceTokens;
  text: TextTokens;
  borders: BorderTokens;
  status: StatusTokens;
  accent: AccentTokens;
}

/** Theme appearance */
export type ThemeAppearance = "light" | "dark";

/** Built-in theme definition (source of truth) */
export interface ThemeDefinition {
  id: string;
  label: string;
  appearance: ThemeAppearance;
  /** Accent color for preview swatch */
  accentColor: string;
  /** Semantic tokens - single source of truth */
  tokens: SemanticTokens;
  /** Optional: custom Mantine color scale name if not "primary" */
  primaryColorName?: string;
}

/** Compiled output for MantineProvider */
export interface CompiledTheme {
  id: string;
  label: string;
  appearance: ThemeAppearance;
  accentColor: string;
  theme: MantineThemeOverride;
  /** CSS variables for app chrome (--app-*) */
  cssVariables: Record<string, string>;
  /** Resolved semantic tokens for advanced editor / Stoicheia bridge */
  tokens: SemanticTokens;
}

/** Custom theme override (user-facing) */
export interface CustomThemeOverrides {
  /** Override specific semantic tokens */
  surfaces?: Partial<SurfaceTokens>;
  text?: Partial<TextTokens>;
  borders?: Partial<BorderTokens>;
  status?: Partial<StatusTokens>;
  accent?: Partial<AccentTokens>;
  /** Legacy flat overrides for backward compat */
  appBg?: string;
  sidebarBg?: string;
  headerBg?: string;
  statusBarBg?: string;
  panelBg?: string;
  primaryColor?: string;
  accentColor?: string;
  borderColor?: string;
}

/** Saved custom theme */
export interface CustomTheme {
  id: string;
  label: string;
  baseThemeId: string;
  overrides: CustomThemeOverrides;
}

/** Color mode preference */
export type ColorMode = "system" | "light" | "dark";

/** Effective theme selection */
export interface EffectiveThemeSelection {
  colorMode: ColorMode;
  lightThemeId: string;
  darkThemeId: string;
}

/** Resolved active theme */
export interface ResolvedTheme {
  theme: CompiledTheme;
  effectiveAppearance: ThemeAppearance;
  isSystem: boolean;
}