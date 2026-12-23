import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { ThemePreview } from "./ThemePreview";
import { getAllBuiltinThemes, getTheme, mergeThemeOverrides } from "../../themes/ui-themes";
import { getContrastRatio, validateThemeContrast } from "../../themes/theme-compiler";

describe("theme previews", () => {
  it("uses each theme's own colors instead of the active application's colors", () => {
    const themes = getAllBuiltinThemes();
    const light = themes.find((theme) => theme.id === "light-github")!;
    const dark = themes.find((theme) => theme.id === "dark-dracula")!;
    const { container } = render(
      <MantineProvider>
        <ThemePreview theme={light} />
        <ThemePreview theme={dark} />
      </MantineProvider>,
    );
    const previews = Array.from(container.querySelectorAll<HTMLElement>("[style]"))
      .filter((element) => element.style.getPropertyValue("--app-bg"));
    expect(previews[0].style.getPropertyValue("--app-bg")).toBe(light.tokens.surfaces.background);
    expect(previews[1].style.getPropertyValue("--app-bg")).toBe(dark.tokens.surfaces.background);
    expect(previews[0].style.getPropertyValue("--app-bg")).not.toBe(previews[1].style.getPropertyValue("--app-bg"));
  });

  it("preserves saved custom colors when applying live overrides", () => {
    const custom = [{ id: "custom-test", label: "Custom", baseThemeId: "dark-dracula", overrides: { appBg: "#123456" } }];
    const theme = getTheme("custom-test", custom, { borderColor: "#abcdef" });
    expect(theme.id).toBe("custom-test");
    expect(theme.tokens.surfaces.background).toBe("#123456");
    expect(theme.tokens.borders.border).toBe("#abcdef");
  });

  it("provides complete Mantine color scales for every built-in theme", () => {
    for (const theme of getAllBuiltinThemes()) {
      for (const colors of Object.values(theme.theme.colors ?? {})) {
        expect(Array.isArray(colors)).toBe(true);
        expect(colors).toHaveLength(10);
      }
    }
  });

  it("uses a readable status foreground for every built-in theme", () => {
    for (const theme of getAllBuiltinThemes()) {
      expect(getContrastRatio(theme.cssVariables["--app-status-bar-text"], theme.tokens.surfaces.statusBar), theme.id).toBeGreaterThanOrEqual(4.5);
      expect(theme.theme.autoContrast, theme.id).toBe(true);
    }
  });

  it("provides readable status foregrounds and icon tokens for every built-in theme", () => {
    for (const theme of getAllBuiltinThemes()) {
      for (const status of ["success", "warning", "danger", "info"]) {
        const background = theme.cssVariables[`--app-${status}`];
        const foreground = theme.cssVariables[`--app-${status}-contrast`];
        expect(foreground, `${theme.id} ${status}`).toBeDefined();
        expect(getContrastRatio(foreground, background), `${theme.id} ${status}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const icon of ["folder", "code", "bib", "pdf", "image", "package", "data", "default", "muted"]) {
        expect(theme.cssVariables[`--app-icon-${icon}`], `${theme.id} icon/${icon}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it("reports invalid colors instead of treating them as black", () => {
    const tokens = getAllBuiltinThemes()[0].tokens;
    const result = validateThemeContrast({ ...tokens, text: { ...tokens.text, text: "#xyz" } });
    expect(result.pass).toBe(false);
    expect(result.issues).toContain("Invalid color: text");
  });

  it("merges nested overrides without discarding saved colors", () => {
    const overrides = mergeThemeOverrides(
      { surfaces: { background: "#123456", panel: "#234567" } },
      { surfaces: { panel: "#345678" } },
    );
    expect(overrides.surfaces).toEqual({ background: "#123456", panel: "#345678" });
  });

  it("applies a primary color override", () => {
    const theme = getTheme("dark-dracula", [], { primaryColor: "#123456" });
    expect(theme.tokens.accent.accent).toBe("#123456");
  });

  it("keeps muted text and focus rings legible on every chrome surface", () => {
    for (const theme of getAllBuiltinThemes()) {
      for (const [name, surface] of Object.entries(theme.tokens.surfaces)) {
        if (name === "statusBar") continue;
        expect(getContrastRatio(theme.tokens.text.textMuted, surface), `${theme.id} muted/${name}`).toBeGreaterThanOrEqual(4.5);
        expect(getContrastRatio(theme.tokens.borders.focusRing, surface), `${theme.id} focus/${name}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
