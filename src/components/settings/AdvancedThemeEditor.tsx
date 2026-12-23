import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Stack,
  Title,
  Text,
  ColorInput,
  Button,
  Group,
  TextInput,
  Paper,
  Divider,
} from "@mantine/core";
import {
  CustomThemeOverrides,
  CustomTheme,
  AppSettings,
} from "../../hooks/useSettings";
import { getTheme, mergeThemeOverrides } from "../../themes/ui-themes";

const rgbToHex = (value: string): string => {
  const match = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(value.trim());
  if (!match) return "";
  return `#${[match[1], match[2], match[3]]
    .map((channel) => Number(channel).toString(16).padStart(2, "0"))
    .join("")}`;
};

/** Turn raw theme tokens (hex or CSS var) into a concrete color for the swatch. */
const resolveCssColor = (value: string): string => {
  if (!value) return "";
  if (!value.includes("var(")) return value;
  if (typeof document === "undefined") return "";
  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.color = value;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return rgbToHex(computed);
};

interface AdvancedThemeEditorProps {
  settings: AppSettings;
  onUpdateOverride: (overrides: CustomThemeOverrides | undefined) => void;
  onSaveTheme: (theme: CustomTheme) => void;
  onUpdateUi: (theme: string) => void;
}

export const AdvancedThemeEditor: React.FC<AdvancedThemeEditorProps> = ({
  settings,
  onUpdateOverride,
  onSaveTheme,
  onUpdateUi,
}) => {
  const { t } = useTranslation();
  const [themeName, setThemeName] = useState("");
  const overrides = settings.customThemeOverrides || {};
  const activeTheme = getTheme(settings.uiTheme, settings.customThemes).theme;
  const themeOther = activeTheme.other || {};
  const primaryPalette =
    activeTheme.colors?.[activeTheme.primaryColor || "blue"];
  const inheritedPrimaryColor = primaryPalette?.[6] || "#228be6";

  const displayedColor = (
    key: keyof CustomThemeOverrides,
    inherited: string,
  ) => resolveCssColor(overrides[key] || inherited);

  const handleColorChange = (key: keyof CustomThemeOverrides, val: string) => {
    onUpdateOverride({
      ...overrides,
      [key]: val,
    });
  };

  const handleReset = () => {
    onUpdateOverride(undefined);
  };

  const handleSave = () => {
    if (!themeName.trim()) return;

    const currentCustom = settings.customThemes?.find(
      (t) => t.id === settings.uiTheme,
    );
    const newTheme: CustomTheme = {
      id: `custom-${Date.now()}`,
      label: themeName,
      baseThemeId: currentCustom ? currentCustom.baseThemeId : settings.uiTheme,
      overrides: mergeThemeOverrides(currentCustom?.overrides, overrides),
    };

    onSaveTheme(newTheme);
    onUpdateUi(newTheme.id);
    onUpdateOverride(undefined);
    setThemeName("");
  };

  return (
    <Paper p="md" withBorder mt="md" bg="var(--mantine-color-default)">
      <Stack gap="sm">
        <Title order={5}>{t("settings.theme.advanced.title")}</Title>
        <Text size="xs" c="dimmed">
          {t("settings.theme.advanced.description")}
        </Text>

        <ColorInput
          label={t("settings.theme.advanced.appBg.label")}
          description={t("settings.theme.advanced.appBg.description")}
          placeholder="#ffffff"
          value={displayedColor(
            "appBg",
            themeOther.appBg || "var(--mantine-color-body)",
          )}
          onChange={(val) => handleColorChange("appBg", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.sidebarBg.label")}
          description={t("settings.theme.advanced.sidebarBg.description")}
          placeholder="#f8f9fa"
          value={displayedColor(
            "sidebarBg",
            themeOther.sidebarBg || "var(--mantine-color-default)",
          )}
          onChange={(val) => handleColorChange("sidebarBg", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.headerBg.label")}
          description={t("settings.theme.advanced.headerBg.description")}
          placeholder="#ffffff"
          value={displayedColor(
            "headerBg",
            themeOther.headerBg || "var(--mantine-color-default)",
          )}
          onChange={(val) => handleColorChange("headerBg", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.panelBg.label")}
          description={t("settings.theme.advanced.panelBg.description")}
          placeholder="#f8f9fa"
          value={displayedColor(
            "panelBg",
            themeOther.panelBg || "var(--mantine-color-default)",
          )}
          onChange={(val) => handleColorChange("panelBg", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.statusBarBg.label")}
          description={t("settings.theme.advanced.statusBarBg.description")}
          placeholder="#blue"
          value={displayedColor(
            "statusBarBg",
            themeOther.statusBarBg || "var(--mantine-primary-color-filled)",
          )}
          onChange={(val) => handleColorChange("statusBarBg", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.primaryColor.label")}
          description={t("settings.theme.advanced.primaryColor.description")}
          placeholder="blue" // Mantine color name or hex
          value={displayedColor("primaryColor", inheritedPrimaryColor)}
          onChange={(val) => handleColorChange("primaryColor", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.accentColor.label")}
          description={t("settings.theme.advanced.accentColor.description")}
          placeholder="#339af0"
          value={displayedColor(
            "accentColor",
            themeOther.accentColor || "var(--mantine-primary-color-filled)",
          )}
          onChange={(val) => handleColorChange("accentColor", val)}
        />
        <ColorInput
          label={t("settings.theme.advanced.borderColor.label")}
          description={t("settings.theme.advanced.borderColor.description")}
          placeholder="default"
          value={displayedColor(
            "borderColor",
            themeOther.borderColor || "var(--mantine-color-default-border)",
          )}
          onChange={(val) => handleColorChange("borderColor", val)}
        />

        <Divider
          my="xs"
          label={t("settings.theme.advanced.actions")}
          labelPosition="center"
        />

        <Group justify="space-between" align="flex-end">
          <Button variant="subtle" color="var(--app-danger)" size="xs" onClick={handleReset}>
            {t("settings.theme.advanced.resetOverrides")}
          </Button>

          <Group gap="xs" align="flex-end">
            <TextInput
              size="xs"
              placeholder={t("settings.theme.advanced.newThemeName")}
              value={themeName}
              onChange={(e) => setThemeName(e.currentTarget.value)}
              style={{ width: 150 }}
            />
            <Button
              size="xs"
              variant="light"
              disabled={!themeName.trim()}
              onClick={handleSave}
            >
              {t("settings.theme.advanced.saveAsTheme")}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Paper>
  );
};
