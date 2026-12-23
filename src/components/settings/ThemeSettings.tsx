import React, { useState, useMemo, useCallback } from "react";
import {
  ActionIcon,
  Box,
  Group,
  Stack,
  Text,
  Title,
  TextInput,
  ScrollArea,
  Divider,
  Tooltip,
  Badge,
  RadioGroup,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faAdjust,
  faSun,
  faMoon,
  faPaintbrush,
  faTrash,
  faSearch,
} from "@fortawesome/free-solid-svg-icons";
import {
  AppSettings,
  CustomTheme,
  CustomThemeOverrides,
} from "../../hooks/useSettings";
import { AdvancedThemeEditor } from "./AdvancedThemeEditor";
import { ThemePreview, ColorModePreview } from "./ThemePreview";
import {
  getAllBuiltinThemes,
  getBuiltinThemesByAppearance,
  getTheme,
  type CompiledTheme,
} from "../../themes/ui-themes";

/** Unified theme item for the theme grid */
type ThemeItem = CompiledTheme & { isCustom: boolean };

interface ThemeSettingsProps {
  settings: AppSettings;
  onUpdateUi: (theme: string) => void;
  onUpdateCustomThemeOverride: (
    overrides: CustomThemeOverrides | undefined
  ) => void;
  onAddCustomTheme: (theme: CustomTheme) => void;
  onRemoveCustomTheme: (id: string) => void;
  onSetColorMode: (mode: "system" | "light" | "dark") => void;
  onSetLightThemeId: (themeId: string) => void;
  onSetDarkThemeId: (themeId: string) => void;
}

export const ThemeSettings: React.FC<ThemeSettingsProps> = ({
  settings,
  onUpdateUi,
  onUpdateCustomThemeOverride,
  onAddCustomTheme,
  onRemoveCustomTheme,
  onSetColorMode,
  onSetLightThemeId,
  onSetDarkThemeId,
}) => {
  const { t } = useTranslation();

  // State
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"light" | "dark">(() =>
    settings.colorMode === "dark" ||
    (settings.colorMode === "system" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches)
      ? "dark" : "light",
  );
  const [showAdvancedEditor, setShowAdvancedEditor] = useState(false);

  // Get all built-in themes
  const allBuiltinThemes = useMemo(() => getAllBuiltinThemes(), []);
  const lightThemes = useMemo(() => getBuiltinThemesByAppearance("light"), []);
  const darkThemes = useMemo(() => getBuiltinThemesByAppearance("dark"), []);

  // Custom themes grouped by appearance
  const customThemes = settings.customThemes || [];
  const customLightThemes = customThemes.filter((t: CustomTheme) => {
    const base = allBuiltinThemes.find((b: CompiledTheme) => b.id === t.baseThemeId);
    return base?.appearance === "light";
  });
  const customDarkThemes = customThemes.filter((t: CustomTheme) => {
    const base = allBuiltinThemes.find((b: CompiledTheme) => b.id === t.baseThemeId);
    return base?.appearance === "dark";
  });

  // Combined themes for each tab
  const themesForActiveTab = useMemo<ThemeItem[]>(() => {
    if (activeTab === "light") {
      return [
        ...customLightThemes.map((t) => ({ ...getTheme(t.id, customThemes), appearance: "light" as const, isCustom: true })),
        ...lightThemes.map((t) => ({ ...t, isCustom: false } as ThemeItem)),
      ];
    }
    return [
      ...customDarkThemes.map((t) => ({ ...getTheme(t.id, customThemes), appearance: "dark" as const, isCustom: true })),
      ...darkThemes.map((t) => ({ ...t, isCustom: false } as ThemeItem)),
    ];
  }, [activeTab, customThemes, customLightThemes, customDarkThemes, lightThemes, darkThemes]);

  // Filter by search
  const filteredThemes = useMemo(() => {
    if (!searchQuery.trim()) return themesForActiveTab;
    const q = searchQuery.toLowerCase();
    return themesForActiveTab.filter((t) => t.label.toLowerCase().includes(q));
  }, [themesForActiveTab, searchQuery]);

  // Current effective theme IDs
  const effectiveLightThemeId = settings.lightThemeId;
  const effectiveDarkThemeId = settings.darkThemeId;

  // Find theme objects
  const currentLightTheme = { ...getTheme(effectiveLightThemeId, customThemes), appearance: "light" as const };
  const currentDarkTheme = { ...getTheme(effectiveDarkThemeId, customThemes), appearance: "dark" as const };
  const effectiveDark = settings.colorMode === "dark" ||
    (settings.colorMode === "system" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const activeThemeId = effectiveDark ? effectiveDarkThemeId : effectiveLightThemeId;

  // Handlers
  const handleColorModeChange = useCallback((mode: string) => {
    if (mode === "system" || mode === "light" || mode === "dark") {
      onSetColorMode(mode);
      if (mode !== "system") setActiveTab(mode);
    }
  }, [onSetColorMode]);

  const handleThemeSelect = useCallback((themeId: string) => {
    onUpdateCustomThemeOverride(undefined);
    if (activeTab === "light") {
      onSetLightThemeId(themeId);
    } else {
      onSetDarkThemeId(themeId);
    }
    if (settings.colorMode !== "system") onSetColorMode(activeTab);
  }, [onUpdateCustomThemeOverride, onSetLightThemeId, onSetDarkThemeId, onSetColorMode, settings.colorMode, activeTab]);

  const handleDeleteTheme = useCallback((e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    onRemoveCustomTheme(id);
    if (settings.lightThemeId === id) onSetLightThemeId("light-blue");
    if (settings.darkThemeId === id) onSetDarkThemeId("dark-blue");
    if (settings.lightThemeId === id || settings.darkThemeId === id) {
      onUpdateCustomThemeOverride(undefined);
    }
  }, [onRemoveCustomTheme, onSetLightThemeId, onSetDarkThemeId, onUpdateCustomThemeOverride, settings.lightThemeId, settings.darkThemeId]);

  const handleSaveCustomTheme = useCallback((theme: CustomTheme) => {
    onAddCustomTheme(theme);
    onUpdateUi(theme.id);
    onUpdateCustomThemeOverride(undefined);
    setShowAdvancedEditor(false);
  }, [onAddCustomTheme, onUpdateUi, onUpdateCustomThemeOverride]);

  // Color mode cards
  const colorModeOptions = [
    {
      value: "system" as const,
      icon: faAdjust,
      label: t("settings.theme.colorMode.system.label"),
      description: t("settings.theme.colorMode.system.description"),
      preview: (
        <ColorModePreview
          lightTheme={currentLightTheme}
          darkTheme={currentDarkTheme}
          size="md"
          selected={settings.colorMode === "system"}
        />
      ),
    },
    {
      value: "light" as const,
      icon: faSun,
      label: t("settings.theme.colorMode.light.label"),
      description: t("settings.theme.colorMode.light.description"),
      preview: (
        <ThemePreview
          theme={currentLightTheme}
          size="md"
          selected={settings.colorMode === "light"}
        />
      ),
    },
    {
      value: "dark" as const,
      icon: faMoon,
      label: t("settings.theme.colorMode.dark.label"),
      description: t("settings.theme.colorMode.dark.description"),
      preview: (
        <ThemePreview
          theme={currentDarkTheme}
          size="md"
          selected={settings.colorMode === "dark"}
        />
      ),
    },
  ];

  return (
    <Stack gap="xl" maw={880}>
      {/* Color Mode Section */}
      <Section title={t("settings.theme.colorMode.title")} description={t("settings.theme.colorMode.description")}>
        <RadioGroup value={settings.colorMode} onChange={handleColorModeChange} className="color-mode-group">
          <Group gap="md" wrap="wrap">
            {colorModeOptions.map((option) => (
              <ColorModeCard
                key={option.value}
                option={option}
                selected={settings.colorMode === option.value}
                onClick={() => handleColorModeChange(option.value)}
              />
            ))}
          </Group>
        </RadioGroup>
      </Section>

      {/* Themes Section */}
      <Section
        title={t("settings.theme.themes.title")}
        description={t("settings.theme.themes.description")}
        action={
          <Tooltip label={t("settings.theme.themes.customizeTooltip")}>
            <ActionIcon
              variant="subtle"
              color="var(--mantine-primary-color-filled)"
              onClick={() => setShowAdvancedEditor(true)}
              aria-label={t("settings.theme.themes.customizeTooltip")}
            >
              <FontAwesomeIcon icon={faPaintbrush} style={{ width: 16 }} />
            </ActionIcon>
          </Tooltip>
        }
      >
        {/* Tab bar */}
        <Group gap="xs" mb="md" justify="space-between">
          <Group gap="xs">
            <TabButton
              active={activeTab === "light"}
              onClick={() => setActiveTab("light")}
              icon={faSun}
              label={t("settings.theme.themes.lightTab")}
              count={lightThemes.length + customLightThemes.length}
            />
            <TabButton
              active={activeTab === "dark"}
              onClick={() => setActiveTab("dark")}
              icon={faMoon}
              label={t("settings.theme.themes.darkTab")}
              count={darkThemes.length + customDarkThemes.length}
            />
          </Group>

          {/* Search */}
          <Box style={{ maxWidth: 280, flexShrink: 0 }}>
            <TextInput
              placeholder={t("settings.theme.themes.searchPlaceholder")}
              leftSection={<FontAwesomeIcon icon={faSearch} style={{ width: 14, opacity: 0.5 }} />}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.currentTarget.value)}
              size="sm"
              variant="unstyled"
              styles={{ input: { paddingLeft: 36 } }}
            />
          </Box>
        </Group>

        {/* Theme grid */}
        <ScrollArea type="auto" style={{ maxHeight: 480 }}>
          {filteredThemes.length === 0 ? (
            <Box p="xl" ta="center">
              <Text c="dimmed">{t("settings.theme.themes.noResults")}</Text>
            </Box>
          ) : (
            <Group gap="md" wrap="wrap" style={{ paddingBottom: "var(--mantine-spacing-md)" }}>
              {filteredThemes.map((theme) => (
                <ThemeCard
                  key={theme.id}
                  theme={theme as CompiledTheme & { isCustom?: boolean }}
                  isCustom={theme.isCustom}
                  selected={
                    (activeTab === "light" && effectiveLightThemeId === theme.id) ||
                    (activeTab === "dark" && effectiveDarkThemeId === theme.id)
                  }
                  onClick={() => handleThemeSelect(theme.id)}
                  onDelete={theme.isCustom ? (e) => handleDeleteTheme(e, theme.id) : undefined}
                />
              ))}
            </Group>
          )}
        </ScrollArea>
      </Section>

      {/* Advanced Theme Editor Drawer */}
      {showAdvancedEditor && (
        <AdvancedThemeEditor
          settings={{ ...settings, uiTheme: activeThemeId }}
          onUpdateOverride={onUpdateCustomThemeOverride}
          onSaveTheme={handleSaveCustomTheme}
          onUpdateUi={onUpdateUi}
        />
      )}
    </Stack>
  );
};

// --- Sub-components ---

interface SectionProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ title, description, children, action }) => (
  <Stack gap="xs">
    <Group justify="space-between" align="center" wrap="wrap" gap="sm">
      <Stack gap={2}>
        <Title order={4}>{title}</Title>
        {description && <Text size="sm" c="dimmed">{description}</Text>}
      </Stack>
      {action}
    </Group>
    <Divider my="xs" />
    {children}
  </Stack>
);

interface ColorModeCardProps {
  option: {
    value: "system" | "light" | "dark";
    icon: any;
    label: string;
    description: string;
    preview: React.ReactNode;
  };
  selected: boolean;
  onClick: () => void;
}

const ColorModeCard: React.FC<ColorModeCardProps> = ({ option, selected, onClick }) => (
  <Box
    onClick={onClick}
    style={{
      flex: "0 0 200px",
      maxWidth: "100%",
      border: selected ? "2px solid var(--app-accent-color)" : "1px solid var(--app-border)",
      borderRadius: "var(--mantine-radius-md)",
      padding: "var(--mantine-spacing-md)",
      cursor: "pointer",
      transition: "border-color 150ms ease, box-shadow 150ms ease",
      boxShadow: selected ? "0 0 0 2px var(--app-accent-color-dimmed)" : "none",
      backgroundColor: "var(--app-surface)",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: "var(--mantine-spacing-sm)",
    }}
    role="radio"
    aria-checked={selected}
    tabIndex={0}
    onKeyDown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onClick();
      }
    }}
  >
    <Box style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "var(--mantine-spacing-xs)" }}>
      <FontAwesomeIcon icon={option.icon} style={{ width: 20, color: selected ? "var(--app-accent-color)" : "var(--mantine-primary-color-filled)" }} />
      <Text fw={500}>{option.label}{selected ? " ✓" : ""}</Text>
    </Box>
    <Box style={{ width: "100%" }}>{option.preview}</Box>
    <Text size="xs" c="dimmed" ta="center">{option.description}</Text>
  </Box>
);

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  icon: any;
  label: string;
  count: number;
}

const TabButton: React.FC<TabButtonProps> = ({ active, onClick, icon, label, count }) => (
  <ActionIcon
    variant={active ? "filled" : "subtle"}
    color={active ? "var(--mantine-primary-color-filled)" : "gray"}
    onClick={onClick}
    radius="md"
    style={{ gap: "var(--mantine-spacing-xs)", padding: "0 var(--mantine-spacing-md)", minWidth: 120 }}
  >
    <FontAwesomeIcon icon={icon} style={{ width: 14 }} />
    <Text size="sm" fw={500}>{label}</Text>
    <Badge size="xs" variant={active ? "filled" : "light"} color={active ? "var(--mantine-primary-color-filled)" : "gray"}>
      {count}
    </Badge>
  </ActionIcon>
);

interface ThemeCardProps {
  theme: CompiledTheme & { isCustom?: boolean };
  isCustom: boolean;
  selected: boolean;
  onClick: () => void;
  onDelete?: (e: React.MouseEvent) => void;
}

const ThemeCard: React.FC<ThemeCardProps> = ({ theme, isCustom, selected, onClick, onDelete }) => (
  <Tooltip label={isCustom ? `${theme.label} (Custom)` : theme.label} position="top">
    <Box
      style={{
        flex: "0 0 160px",
        maxWidth: "100%",
        border: selected ? "2px solid var(--app-accent-color)" : "1px solid var(--app-border)",
        borderRadius: "var(--mantine-radius-md)",
        overflow: "hidden",
        cursor: "pointer",
        transition: "border-color 150ms ease, box-shadow 150ms ease",
        boxShadow: selected ? "0 0 0 2px var(--app-accent-color-dimmed)" : "none",
        backgroundColor: "var(--app-surface)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Box
        component="button"
        type="button"
        aria-pressed={selected}
        onClick={onClick}
        style={{ border: 0, padding: 0, background: "transparent", color: "inherit", cursor: "pointer", textAlign: "left" }}
      >
      <ThemePreview theme={theme} size="md" showLabel={false} selected={selected} />
      <Box
        style={{
          padding: "var(--mantine-spacing-sm) var(--mantine-spacing-md)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid var(--app-border)",
          backgroundColor: "var(--app-surface-raised)",
        }}
      >
        <Text size="sm" fw={500} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {theme.label}
        </Text>
      </Box>
      </Box>
        {isCustom && onDelete && (
          <ActionIcon
            size="xs"
            variant="subtle"
            color="var(--app-danger)"
            onClick={onDelete}
            aria-label="Delete custom theme"
          >
            <FontAwesomeIcon icon={faTrash} style={{ width: 10 }} />
          </ActionIcon>
        )}
    </Box>
  </Tooltip>
);
