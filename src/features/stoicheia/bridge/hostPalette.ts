import type { SemanticTokens } from "../../../themes/theme-types";
import { getContrastRatio } from "../../../themes/theme-compiler";

/** Canvas colors remain independent: they represent the drawing, not app chrome. */
export function stoicheiaHostPalette(tokens: SemanticTokens): Record<string, string> {
  const { surfaces, text, borders, accent, status } = tokens;
  const statusText = getContrastRatio("#ffffff", surfaces.statusBar) >=
    getContrastRatio("#000000", surfaces.statusBar) ? "#ffffff" : "#000000";
  return {
    "--app-bg": surfaces.background,
    "--chrome-bg": surfaces.header,
    "--navigation-bg": surfaces.sidebar,
    "--editor-bg": surfaces.background,
    "--surface": surfaces.surface,
    "--surface-subtle": surfaces.panel,
    "--surface-raised": surfaces.surfaceRaised,
    "--input-bg": surfaces.surface,
    "--text": text.text,
    "--text-muted": text.textMuted,
    "--text-faint": text.textMuted,
    "--border": borders.border,
    "--border-strong": borders.borderStrong,
    "--focus-ring": borders.focusRing,
    "--accent": accent.accent,
    "--accent-soft": borders.selection,
    "--hover": borders.hover,
    "--scrollbar": borders.borderStrong,
    "--titlebar-bg": surfaces.header,
    "--activity-bg": surfaces.sidebar,
    "--panel-header-bg": surfaces.panel,
    "--command-bg": surfaces.surfaceRaised,
    "--status-bg": surfaces.statusBar,
    "--status-text": statusText,
    "--success": status.success,
    "--warning": status.warning,
    "--danger": status.danger,
    "--info": status.info,
  };
}
