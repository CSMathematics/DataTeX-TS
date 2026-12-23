import React from "react";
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
  faFileSignature,
  faFolderOpen,
  faFolderPlus,
  faLayerGroup,
} from "@fortawesome/free-solid-svg-icons";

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

interface ActionCardProps {
  icon: IconDefinition;
  color: string;
  title: string;
  description: string;
  onClick?: () => void;
}

// Defined at module scope on purpose: components declared inside the render
// body get a new identity on every render, which remounts their subtree.
const ActionCard: React.FC<ActionCardProps> = ({
  icon,
  color,
  title,
  description,
  onClick,
}) => {
  const disabled = !onClick;

  return (
    <UnstyledButton
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-disabled={disabled}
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
            <Text size="md" fw={700}>
              {title}
            </Text>
            <Text size="xs" c="dimmed">
              {description}
            </Text>
          </Stack>
        </Group>
      </Card>
    </UnstyledButton>
  );
};

interface QuickLinkProps {
  title: string;
  url: string;
}

const QuickLink: React.FC<QuickLinkProps> = ({ title, url }) => (
  <UnstyledButton
    type="button"
    onClick={() => openExternal(url)}
    className={classes.quickLink}
    style={{ width: "100%" }}
  >
    <Group justify="space-between" px="sm" py="xs" style={{ borderRadius: 8 }}>
      <Group gap="xs" wrap="nowrap">
        <ThemeIcon variant="transparent" size="sm" color="var(--app-text-muted)">
          <FontAwesomeIcon
            icon={faExternalLinkAlt}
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
  /**
   * Optional until the exam generator ships: when omitted the card renders
   * disabled instead of looking clickable and doing nothing.
   */
  onOpenExamGenerator?: () => void;
  onOpenTemplateModal: (templateId?: string) => void;
  onOpenFile?: () => void;
}

export const StartPage: React.FC<StartPageProps> = ({
  onCreateEmpty,
  onOpenPreambleLibrary,
  recentProjects = [],
  onOpenRecent,
  onOpenDatabase,
  onCreateDatabase,
  onOpenExamGenerator,
  onOpenTemplateModal,
  onOpenFile,
}) => {
  const { t } = useTranslation();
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
        <Stack gap={40}>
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

          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xl">
            {/* Main Actions - Takes up 2 columns on medium screens */}
            <Stack gap="lg" style={{ gridColumn: "span 2" }}>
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
                  icon={faWandMagicSparkles}
                  color="violet"
                  title={t("startPage.preambles", {
                    defaultValue: "Preambles",
                  })}
                  description={t("startPage.preamblesDesc", {
                    defaultValue:
                      "Browse and edit every preamble, including built-in templates.",
                  })}
                  onClick={onOpenPreambleLibrary}
                />
              </SimpleGrid>

              <SectionTitle>{t("startPage.databaseTools")}</SectionTitle>
              <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="md">
                <ActionCard
                  icon={faFileSignature}
                  color="var(--app-success)"
                  title={t("startPage.examGenerator")}
                  description={
                    onOpenExamGenerator
                      ? t("startPage.examGeneratorDesc")
                      : t("startPage.comingSoon", {
                          defaultValue: "Coming soon.",
                        })
                  }
                  onClick={onOpenExamGenerator}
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
                  onClick={onCreateDatabase}
                />
              </SimpleGrid>

              <Divider
                label={t("startPage.recentProjects")}
                labelPosition="left"
                my="xs"
              />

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

            {/* Sidebar Column - Quick Links */}
            <Stack gap="lg">
              <SectionTitle>{t("startPage.quickResources")}</SectionTitle>
              <Card withBorder bg="var(--mantine-color-default)" padding="sm">
                <Stack gap={4}>
                  {QUICK_LINKS.map(({ titleKey, url }) => (
                    <QuickLink key={url} title={t(titleKey)} url={url} />
                  ))}
                </Stack>
              </Card>

            </Stack>
          </SimpleGrid>
        </Stack>
      </Container>
    </ScrollArea>
  );
};
