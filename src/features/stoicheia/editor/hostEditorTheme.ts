import type { Monaco } from "@monaco-editor/react";
import type { SemanticTokens, ThemeAppearance } from "../../../themes/theme-types";
import { getContrastRatio } from "../../../themes/theme-compiler";

export const STOICHEIA_HOST_THEME_ID = "stoicheia-host";

function readable(color: string, background: string, fallback: string): string {
  const normalize = (value: string) => {
    if (/^#[\da-f]{3}$/i.test(value)) {
      return `#${[...value.slice(1)].map((c) => c + c).join("")}`;
    }
    return /^#[\da-f]{6}$/i.test(value) ? value : null;
  };
  const source = normalize(color);
  const bg = normalize(background);
  if (!source || !bg) return fallback;
  if (getContrastRatio(source, bg) >= 4.5) return source;
  const target = getContrastRatio("#ffffff", bg) > getContrastRatio("#000000", bg) ? 255 : 0;
  const rgb = [1, 3, 5].map((i) => parseInt(source.slice(i, i + 2), 16));
  for (let step = 1; step <= 100; step++) {
    const candidate = `#${rgb.map((v) => Math.round(v + (target - v) * step / 100).toString(16).padStart(2, "0")).join("")}`;
    if (getContrastRatio(candidate, bg) >= 4.5) return candidate;
  }
  return fallback;
}

export function defineStoicheiaHostTheme(monaco: Monaco, tokens: SemanticTokens, appearance: ThemeAppearance) {
  const background = tokens.surfaces.background;
  const text = readable(tokens.text.text, background, appearance === "dark" ? "#ffffff" : "#000000");
  const muted = readable(tokens.text.textMuted, background, text);
  const accent = readable(tokens.accent.accent, background, text);
  const info = readable(tokens.status.info, background, text);
  const success = readable(tokens.status.success, background, text);
  const warning = readable(tokens.status.warning, background, text);
  const danger = readable(tokens.status.danger, background, text);
  monaco.editor.defineTheme(STOICHEIA_HOST_THEME_ID, {
    base: appearance === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: muted.slice(1), fontStyle: "italic" },
      ...["keyword.environment", "type.environment", "delimiter.environment", "delimiter.curly", "delimiter.square"].map(token => ({ token, foreground: accent.slice(1) })),
      ...["function.point", "keyword.command", "number.coordinate", "delimiter.coordinate"].map(token => ({ token, foreground: info.slice(1) })),
      ...["function.shape", "function.tikz", "number.option"].map(token => ({ token, foreground: success.slice(1) })),
      ...["function.construction", "function.annotation", "operator.arrow", "keyword.math", "delimiter.math"].map(token => ({ token, foreground: warning.slice(1) })),
      ...["attribute.name", "string.color"].map(token => ({ token, foreground: danger.slice(1) })),
      ...["keyword.preamble", "operator", "delimiter.parenthesis"].map(token => ({ token, foreground: muted.slice(1) })),
      { token: "attribute.value", foreground: text.slice(1) },
    ],
    colors: {
      "editor.background": background,
      "editor.foreground": text,
      "editorLineNumber.foreground": muted,
      "editorLineNumber.activeForeground": text,
      "editor.lineHighlightBackground": tokens.surfaces.panel,
      "editor.selectionBackground": `${accent}55`,
      "editorCursor.foreground": accent,
      "editorBracketMatch.border": tokens.borders.focusRing,
    },
  });
}
