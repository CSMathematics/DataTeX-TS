import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Container,
  Text,
  SimpleGrid,
  Card,
  Group,
  ThemeIcon,
  UnstyledButton,
  Stack,
  Divider,
  ScrollArea,
  Box,
  Badge,
  Button,
  Kbd,
  useComputedColorScheme,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faFileCirclePlus,
  faWandMagicSparkles,
  faChevronRight,
  faClock,
  faExternalLinkAlt,
  faDatabase,
  faFolderOpen,
  faFolderPlus,
  faLayerGroup,
  faBookOpen,
  faBoxOpen,
  faTags,
  faSearch,
  faCog,
} from "@fortawesome/free-solid-svg-icons";

import { useSettingsStore } from "../../stores/settingsStore";
import classes from "./StartPage.module.css";

/** How many recent projects the start page lists before it gets noisy. */
const MAX_RECENT_PROJECTS = 5;

/**
 * Open an external page in a new tab.
 *
 * `noopener,noreferrer` keeps the opened site from reaching back into the
 * app window through `window.opener`; the Tauri build has no reason to give
 * a documentation page that handle.
 */
const openExternal = (url: string) => {
  window.open(url, "_blank", "noopener,noreferrer");
};

const DOCUMENTATION_URL = "https://www.latex-project.org/help/documentation/";

const QUICK_LINKS: { titleKey: string; url: string }[] = [
  {
    titleKey: "startPage.latexCheatsheet",
    url: "https://wch.github.io/latexsheet/latexsheet.pdf",
  },
  { titleKey: "startPage.ctanSearch", url: "https://ctan.org/" },
  {
    titleKey: "startPage.detexify",
    url: "https://detexify.kirelabs.org/classify.html",
  },
  { titleKey: "startPage.tikzExamples", url: "https://texample.net/tikz/examples/" },
];

export type StartPageTool =
  | "preambles"
  | "bibliography"
  | "packages"
  | "tags"
  | "settings"
  | "search";

const MORE_TOOLS: {
  tool: StartPageTool;
  icon: IconDefinition;
  labelKey: string;
  defaultLabel: string;
}[] = [
  {
    tool: "preambles",
    icon: faWandMagicSparkles,
    labelKey: "startPage.preambles",
    defaultLabel: "Preambles",
  },
  {
    tool: "bibliography",
    icon: faBookOpen,
    labelKey: "sidebar.bibliography",
    defaultLabel: "Bibliography",
  },
  {
    tool: "packages",
    icon: faBoxOpen,
    labelKey: "sidebar.packages",
    defaultLabel: "Packages",
  },
  {
    tool: "tags",
    icon: faTags,
    labelKey: "sidebar.tags",
    defaultLabel: "Tags",
  },
  {
    tool: "settings",
    icon: faCog,
    labelKey: "sidebar.settings",
    defaultLabel: "Settings",
  },
  {
    tool: "search",
    icon: faSearch,
    labelKey: "sidebar.search",
    defaultLabel: "Search",
  },
];

interface ActionCardProps {
  icon: IconDefinition;
  color: string;
  title: string;
  description: string;
  shortcut?: string;
  onClick?: () => void;
}

// Defined at module scope on purpose: components declared inside the render
// body get a new identity on every render, which remounts their subtree.
const ActionCard: React.FC<ActionCardProps> = ({
  icon,
  color,
  title,
  description,
  shortcut,
  onClick,
}) => {
  const disabled = !onClick;

  return (
    <UnstyledButton
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-disabled={disabled}
      aria-keyshortcuts={shortcut || undefined}
      className={
        disabled
          ? `${classes.actionCard} ${classes.actionCardDisabled}`
          : `${classes.actionCard} ${classes.actionCardActive}`
      }
      style={{ width: "100%", height: "100%" }}
    >
      <Card
        shadow="sm"
        padding="lg"
        radius="md"
        withBorder
        bg="var(--mantine-color-default)"
        style={{ height: "100%" }}
      >
        <Group align="flex-start" wrap="nowrap">
          <ThemeIcon size={40} radius="md" variant="light" color={color}>
            <FontAwesomeIcon
              icon={icon}
              aria-hidden="true"
              style={{ width: 24, height: 24 }}
            />
          </ThemeIcon>
          <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
              <Text size="md" fw={700}>
                {title}
              </Text>
              {shortcut && (
                <Kbd size="xs" style={{ flexShrink: 0 }}>
                  {shortcut}
                </Kbd>
              )}
            </Group>
            <Text size="xs" c="dimmed">
              {description}
            </Text>
          </Stack>
        </Group>
      </Card>
    </UnstyledButton>
  );
};

interface MoreToolsItemProps {
  icon: IconDefinition;
  title: string;
  onClick: () => void;
  external?: boolean;
}

const MoreToolsItem: React.FC<MoreToolsItemProps> = ({
  icon,
  title,
  onClick,
  external = false,
}) => (
  <UnstyledButton
    type="button"
    onClick={onClick}
    className={classes.quickLink}
    style={{ width: "100%" }}
  >
    <Group justify="space-between" px="sm" py="xs" style={{ borderRadius: 8 }}>
      <Group gap="xs" wrap="nowrap">
        <ThemeIcon variant="transparent" size="sm" color="var(--app-text-muted)">
          <FontAwesomeIcon
            icon={external ? faExternalLinkAlt : icon}
            aria-hidden="true"
            style={{ width: 14, height: 14 }}
          />
        </ThemeIcon>
        <Text size="sm" c="dimmed">
          {title}
        </Text>
      </Group>
      <FontAwesomeIcon
        icon={faChevronRight}
        aria-hidden="true"
        style={{
          width: 14,
          height: 14,
          color: "var(--mantine-color-dimmed)",
        }}
      />
    </Group>
  </UnstyledButton>
);

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <Text
    fw={700}
    c="dimmed"
    size="sm"
    tt="uppercase"
    className={classes.sectionTitle}
    style={{ letterSpacing: 1 }}
  >
    {children}
  </Text>
);

interface StartPageProps {
  onCreateEmpty: () => void;
  onOpenPreambleLibrary: () => void;
  recentProjects?: string[];
  onOpenRecent?: (path: string) => void;
  onOpenDatabase: () => void;
  onCreateDatabase?: () => void;
  onOpenFolderAsDatabase?: () => void;
  onOpenTemplateModal: (templateId?: string) => void;
  onOpenFile?: () => void;
  onOpenTool?: (tool: StartPageTool) => void;
}

export const StartPage: React.FC<StartPageProps> = ({
  onCreateEmpty,
  onOpenPreambleLibrary,
  recentProjects = [],
  onOpenRecent,
  onOpenDatabase,
  onCreateDatabase,
  onOpenFolderAsDatabase,
  onOpenTemplateModal,
  onOpenFile,
  onOpenTool,
}) => {
  const { t } = useTranslation();
  const shortcuts = useSettingsStore((state) => state.settings.shortcuts);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  // `getInitialValueInEffect: false` (the default) reads the scheme during the
  // first render, so the logo does not flash the wrong opacity on light themes.
  const colorScheme = useComputedColorScheme("dark");

  const visibleRecentProjects = recentProjects.slice(0, MAX_RECENT_PROJECTS);

  return (
    <ScrollArea
      h="100%"
      bg="var(--app-bg)"
      className="start-page"
      aria-label={t("startPage.title", { defaultValue: "Start page" })}
    >
      <Container size="xl" py={50}>
        <Stack gap={32}>
          {/* Hero Section */}
          <Box
            style={{
              padding: "40px",
              borderRadius: "16px",
              display: "flex",
              justifyContent: "center",
            }}
          >
            <Stack gap="md" align="center">
              <img
                src="/DatatexLogo.svg"
                alt="DataTex"
                className={classes.logoContainer}
                style={{
                  display: "block",
                  width: "100%",
                  height: 200,
                  objectFit: "contain",
                  opacity: colorScheme === "dark" ? 0.4 : 0.8,
                  filter: colorScheme === "dark" ? "none" : "invert(1)",
                  transition: "filter 0.3s ease, opacity 0.3s ease",
                }}
                onClick={onOpenPreambleLibrary}
              />
              <Group justify="center" gap="sm">
                <UnstyledButton
                  type="button"
                  onClick={() => openExternal(DOCUMENTATION_URL)}
                >
                  <Badge
                    variant="gradient"
                    gradient={{ from: "blue", to: "cyan" }}
                    size="lg"
                    style={{ cursor: "pointer" }}
                  >
                    {t("startPage.documentation")}
                  </Badge>
                </UnstyledButton>
              </Group>
            </Stack>
          </Box>

          <Box className={classes.splitLayout}>
            {/* Primary actions: keep this focused on the most frequent tasks. */}
            <Stack gap="lg">
              <SectionTitle>{t("startPage.getStarted")}</SectionTitle>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <ActionCard
                  icon={faFileCirclePlus}
                  color="var(--app-text-muted)"
                  title={t("startPage.emptyFile")}
                  description={t("startPage.emptyFileDesc")}
                  onClick={onCreateEmpty}
                />
                <ActionCard
                  icon={faLayerGroup}
                  color="indigo"
                  title={t("startPage.templates")}
                  description={t("startPage.templatesDesc")}
                  shortcut={shortcuts["file.newTemplate"]}
                  onClick={() => onOpenTemplateModal()}
                />
                <ActionCard
                  icon={faFolderOpen}
                  color="var(--app-accent-color)"
                  title={t("startPage.openExisting")}
                  description={t("startPage.openExistingDesc")}
                  onClick={onOpenFile}
                />
                <ActionCard
                  icon={faDatabase}
                  color="cyan"
                  title={t("startPage.browseDatabase")}
                  description={t("startPage.browseDatabaseDesc")}
                  onClick={onOpenDatabase}
                />
                <ActionCard
                  icon={faFolderPlus}
                  color="teal"
                  title={t("startPage.newDatabase")}
                  description={t("startPage.newDatabaseDesc")}
                  shortcut={shortcuts["start.newDatabase"]}
                  onClick={onCreateDatabase}
                />
                <ActionCard
                  icon={faFolderOpen}
                  color="blue"
                  title={t("startPage.openFolderAsDatabase")}
                  description={t("startPage.openFolderAsDatabaseDesc")}
                  shortcut={shortcuts["start.openFolderAsDatabase"]}
                  onClick={onOpenFolderAsDatabase}
                />
              </SimpleGrid>
            </Stack>

            <Stack gap="lg">
              <SectionTitle>{t("startPage.recentProjects")}</SectionTitle>

              {visibleRecentProjects.length > 0 ? (
                <Card withBorder bg="var(--mantine-color-default)" p={0}>
                  <Stack gap={0}>
                    {visibleRecentProjects.map((path, idx) => (
                      <UnstyledButton
                        key={path}
                        type="button"
                        onClick={() => onOpenRecent?.(path)}
                        p="md"
                        className={classes.recentProjectItem}
                        style={{
                          borderBottom:
                            idx < visibleRecentProjects.length - 1
                              ? "1px solid var(--mantine-color-default-border)"
                              : "none",
                        }}
                      >
                        <Group wrap="nowrap">
                          <ThemeIcon color="var(--app-warning)" variant="light" size="lg">
                            <FontAwesomeIcon
                              icon={faClock}
                              aria-hidden="true"
                              style={{ width: 18, height: 18 }}
                            />
                          </ThemeIcon>
                          <Box style={{ flex: 1, minWidth: 0 }}>
                            <Text size="sm" fw={500} truncate>
                              {path.split(/[/\\]/).pop()}
                            </Text>
                            <Text size="xs" c="dimmed" truncate>
                              {path}
                            </Text>
                          </Box>
                          <FontAwesomeIcon
                            icon={faChevronRight}
                            aria-hidden="true"
                            style={{
                              width: 16,
                              height: 16,
                              color: "var(--mantine-color-dimmed)",
                            }}
                          />
                        </Group>
                      </UnstyledButton>
                    ))}
                  </Stack>
                </Card>
              ) : (
                <Text c="dimmed" fs="italic" size="sm">
                  {t("startPage.noRecentProjects")}
                </Text>
              )}
            </Stack>
          </Box>

          {/* Everything else stays behind one compact disclosure. */}
          <Stack gap="sm" align="flex-start">
            <Button
              type="button"
              variant="subtle"
              color="var(--app-text-muted)"
              size="sm"
              leftSection={
                <FontAwesomeIcon
                  icon={faChevronRight}
                  aria-hidden="true"
                  style={{
                    width: 12,
                    height: 12,
                    transform: moreToolsOpen ? "rotate(90deg)" : "none",
                    transition: "transform 0.15s ease",
                  }}
                />
              }
              onClick={() => setMoreToolsOpen((open) => !open)}
              aria-expanded={moreToolsOpen}
              aria-controls="start-page-more-tools"
            >
              {t("startPage.moreTools", { defaultValue: "More tools" })}
            </Button>

            {moreToolsOpen && (
              <Card
                id="start-page-more-tools"
                withBorder
                bg="var(--mantine-color-default)"
                padding="sm"
                style={{ width: "100%" }}
              >
                <Stack gap="xs">
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={4}>
                    {MORE_TOOLS.map(({ tool, icon, labelKey, defaultLabel }) => (
                      <MoreToolsItem
                        key={tool}
                        icon={icon}
                        title={t(labelKey, { defaultValue: defaultLabel })}
                        onClick={() => onOpenTool?.(tool)}
                      />
                    ))}
                  </SimpleGrid>

                  <Divider my="xs" />

                  <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                    {t("startPage.quickResources")}
                  </Text>
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={4}>
                    {QUICK_LINKS.map(({ titleKey, url }) => (
                      <MoreToolsItem
                        key={url}
                        icon={faExternalLinkAlt}
                        title={t(titleKey)}
                        onClick={() => openExternal(url)}
                        external
                      />
                    ))}
                  </SimpleGrid>
                </Stack>
              </Card>
            )}
          </Stack>
        </Stack>
      </Container>
    </ScrollArea>
  );
};
