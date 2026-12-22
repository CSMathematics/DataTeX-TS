import {
  compileTheme,
  compileThemeWithOverrides,
  validateThemeContrast,
  type CompiledTheme,
} from "./theme-compiler";
import { BUILTIN_THEMES, BUILTIN_THEMES_BY_ID, DEFAULT_DARK_THEME_ID } from "./builtin-themes";
import type {
  CustomTheme,
  CustomThemeOverrides,
  SemanticTokens,
  CompiledTheme as CompiledThemeType,
  ThemeAppearance,
} from "./theme-types";

// Re-export types for backward compatibility
export type { ThemeAppearance, CustomThemeOverrides, CustomTheme, CompiledTheme } from "./theme-types";

export function mergeThemeOverrides(
  saved: CustomThemeOverrides = {},
  live: CustomThemeOverrides = {},
): CustomThemeOverrides {
  return {
    ...saved,
    ...live,
    surfaces: { ...saved.surfaces, ...live.surfaces },
    text: { ...saved.text, ...live.text },
    borders: { ...saved.borders, ...live.borders },
    status: { ...saved.status, ...live.status },
    accent: { ...saved.accent, ...live.accent },
  };
}

/** UITheme interface for backward compatibility with existing code */
export interface UITheme {
  id: string;
  label: string;
  type: ThemeAppearance;
  theme: CompiledThemeType["theme"]; // MantineThemeOverride
  // Legacy fields for components that read them directly
  accentColor: string;
  cssVariables: CompiledThemeType["cssVariables"];
  tokens: SemanticTokens;
}

/** Compile all built-in themes at module load */
const COMPILED_BUILTINS: Record<string, CompiledTheme> = Object.fromEntries(
  BUILTIN_THEMES.map((def) => [def.id, compileTheme(def)])
);

/** Validate all built-in themes on load (development only) */
if (import.meta.env.DEV) {
  for (const def of BUILTIN_THEMES) {
    const { issues } = validateThemeContrast(def.tokens);
    if (issues.length > 0) {
      console.warn(`[Theme Validation] ${def.id} (${def.label}):`, issues);
    }
  }
}

/** Get a compiled built-in theme by ID */
export function getBuiltinTheme(id: string): CompiledTheme | undefined {
  return COMPILED_BUILTINS[id];
}

/** Get all compiled built-in themes */
export function getAllBuiltinThemes(): CompiledTheme[] {
  return BUILTIN_THEMES.map((def) => COMPILED_BUILTINS[def.id]);
}

/** Get themes by appearance */
export function getBuiltinThemesByAppearance(appearance: ThemeAppearance): CompiledTheme[] {
  return BUILTIN_THEMES
    .filter((def) => def.appearance === appearance)
    .map((def) => COMPILED_BUILTINS[def.id]);
}

/** Main theme resolver - supports built-in, custom, and overrides */
export function getTheme(
  id: string,
  customThemes: CustomTheme[] = [],
  overrides?: CustomThemeOverrides,
): UITheme {
  // 1. Check built-in themes
  let compiled = COMPILED_BUILTINS[id];

  // 2. Check custom themes
  if (!compiled) {
    const custom = customThemes.find((t) => t.id === id);
    if (custom) {
      const parentDef = BUILTIN_THEMES_BY_ID[custom.baseThemeId] || BUILTIN_THEMES_BY_ID[DEFAULT_DARK_THEME_ID];
      if (parentDef) {
        compiled = compileThemeWithOverrides(parentDef, custom.overrides);
        compiled = { ...compiled, id: custom.id, label: custom.label };
      }
    }
  }

  // 3. Fallback
  if (!compiled) {
    compiled = COMPILED_BUILTINS[DEFAULT_DARK_THEME_ID];
  }

  // 4. Apply active overrides (from advanced editor)
  let finalCompiled = compiled;
  if (overrides) {
    const baseDef = BUILTIN_THEMES_BY_ID[id] || BUILTIN_THEMES_BY_ID[customThemes.find((t) => t.id === id)?.baseThemeId || DEFAULT_DARK_THEME_ID];
    if (baseDef) {
      const custom = customThemes.find((t) => t.id === id);
      finalCompiled = compileThemeWithOverrides(baseDef, mergeThemeOverrides(custom?.overrides, overrides));
      if (custom) finalCompiled = { ...finalCompiled, id: custom.id, label: custom.label };
    }
  }

  // Convert to legacy UITheme interface
  return {
    id: finalCompiled.id,
    label: finalCompiled.label,
    type: finalCompiled.appearance,
    theme: finalCompiled.theme,
    accentColor: finalCompiled.accentColor,
    cssVariables: finalCompiled.cssVariables,
    tokens: finalCompiled.tokens,
  };
}

/** Get effective theme for a color mode */
export function getEffectiveTheme(
  colorMode: "system" | "light" | "dark",
  lightThemeId: string,
  darkThemeId: string,
  customThemes: CustomTheme[] = [],
  overrides?: CustomThemeOverrides,
  prefersDark: boolean = false,
): UITheme {
  let effectiveThemeId: string;

  if (colorMode === "system") {
    effectiveThemeId = prefersDark ? darkThemeId : lightThemeId;
  } else if (colorMode === "light") {
    effectiveThemeId = lightThemeId;
  } else {
    effectiveThemeId = darkThemeId;
  }

  const theme = getTheme(effectiveThemeId, customThemes, overrides);
  return theme;
}

/** Resolve color mode to actual appearance */
export function resolveColorMode(
  colorMode: "system" | "light" | "dark",
  prefersDark: boolean = false,
): ThemeAppearance {
  if (colorMode === "system") {
    return prefersDark ? "dark" : "light";
  }
  return colorMode;
}

/** Legacy export for backward compatibility */
export const THEMES: Record<string, UITheme> = Object.fromEntries(
  Object.entries(COMPILED_BUILTINS).map(([id, compiled]) => [
    id,
    {
      id: compiled.id,
      label: compiled.label,
      type: compiled.appearance,
      theme: compiled.theme,
      accentColor: compiled.accentColor,
      cssVariables: compiled.cssVariables,
      tokens: compiled.tokens,
    },
  ])
);

// Re-export constants for backward compatibility
export { DEFAULT_LIGHT_THEME_ID, DEFAULT_DARK_THEME_ID } from "./builtin-themes";
export { BUILTIN_THEMES, BUILTIN_THEMES_BY_ID } from "./builtin-themes";
