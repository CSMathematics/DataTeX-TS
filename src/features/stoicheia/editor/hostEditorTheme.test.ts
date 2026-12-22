import { describe, expect, it, vi } from "vitest";
import type { Monaco } from "@monaco-editor/react";
import { getAllBuiltinThemes } from "../../../themes/ui-themes";
import { getContrastRatio } from "../../../themes/theme-compiler";
import { defineStoicheiaHostTheme, STOICHEIA_HOST_THEME_ID } from "./hostEditorTheme";

describe("Stoicheia host editor theme", () => {
  it("uses each host background and readable syntax colors", () => {
    const defineTheme = vi.fn();
    const monaco = { editor: { defineTheme } } as unknown as Monaco;
    for (const theme of getAllBuiltinThemes()) {
      defineStoicheiaHostTheme(monaco, theme.tokens, theme.appearance);
      const [id, data] = defineTheme.mock.lastCall!;
      expect(id).toBe(STOICHEIA_HOST_THEME_ID);
      expect(data.colors["editor.background"]).toBe(theme.tokens.surfaces.background);
      for (const rule of data.rules) {
        expect(getContrastRatio(`#${rule.foreground}`, data.colors["editor.background"]), `${theme.id}: ${rule.token}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
