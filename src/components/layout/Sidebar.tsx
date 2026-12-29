import React, { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Stack,
  ActionIcon,
  Tooltip,
  Text,
  Group,
  ScrollArea,
  Box,
  UnstyledButton,
  Button,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faSearch,
  faCodeBranch,
  faCog,
  faDatabase,
  faBookOpen,
  faBoxOpen,
  faList,
  faClock,
  faFileCode,
  faTags,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import { useDatabaseStore } from "../../stores/databaseStore";
import { PackageStudioSidebarPanel } from "../packages/PackageStudioEntries";
import { ResizerHandle } from "../ui/ResizerHandle";

const DatabaseSidebar = React.lazy(() =>
  import("../database/DatabaseSidebar").then((module) => ({
    default: module.DatabaseSidebar,
  })),
);
const SearchPanel = React.lazy(() =>
  import("../search/SearchPanel").then((module) => ({
    default: module.SearchPanel,
  })),
);
const GitPanel = React.lazy(() =>
  import("../git/GitPanel").then((module) => ({ default: module.GitPanel })),
);
const HistoryPanel = React.lazy(() =>
  import("../history/HistoryPanel").then((module) => ({
    default: module.HistoryPanel,
  })),
);
const BibliographySidebarPanel = React.lazy(() =>
  import("../bibliography/BibliographySidebarPanel").then((module) => ({
    default: module.BibliographySidebarPanel,
  })),
);
const PreambleSidebarPanel = React.lazy(() =>
  import("../preambles/PreambleSidebarPanel").then((module) => ({
    default: module.PreambleSidebarPanel,
  })),
);
const TagSidebarPanel = React.lazy(() =>
  import("../tags/TagSidebarPanel").then((module) => ({
    default: module.TagSidebarPanel,
  })),
);

export type SidebarSection =
  | "search"
  | "git"
  | "history"
  | "database"
  | "bibliography"
  | "packages"
  | "preambles"
  | "tags"
  | "settings"
  | "outline";

export type ViewType =
  | "editor"
  | "wizard-table"
  | "wizard-tabularray"
  | "wizard-tikz"
  | "wizard-fancyhdr"
  | "wizard-pstricks"
  | "wizard-graphicx"
  | "wizard-math"
  | "preambles"
  | "tag-studio"
  | "settings"
  | "database"
  | "bibliography-workspace"
  | "package-studio"
  | "ai-assistant";

export interface FileSystemNode {
  id: string;
  name: string;
  type: "file" | "folder";
  path: string;
  children?: FileSystemNode[];
}

export type { AppTab } from "../../stores/useTabsStore";

interface SidebarProps {
  width: number | string;
  isOpen: boolean;
  onResizeStart: (e: React.PointerEvent<HTMLElement>) => void;
  activeSection: SidebarSection;
  onToggleSection: (s: SidebarSection) => void;
  onNavigate: (view: ViewType, tagId?: string) => void;

  // Project-file operations belong to the Explorer tree. They were also listed
  // here for the Database tree, which never called them.
  onOpenFileNode: (node: FileSystemNode) => void;
  onOpenFileAtLine?: (path: string, lineNumber: number) => void;

  activePackageStudioBuilderId?: string | null;
  onOpenPackageStudioBuilder?: (builderId?: string) => void;
  onOpenPreambleLibrary?: (preambleId?: string) => void;
  onCreateDatabase?: () => void;

  outlineSource?: string;
  onScrollToLine?: (line: number) => void;

  projectPath?: string;
  activeFilePath?: string;
  /**
   * Path of the active document, or `null` when the active tab is not an
   * editor document. Unlike `activeFilePath` this never carries a synthetic
   * id (wizard/settings/startpage tabs), so it is safe for file history.
   */
  activeDocumentPath?: string | null;
  activeFileContent?: string;
  /** Incremented after a history restore so the panel recomputes its diff. */
  historyRevision?: number;
  solutionHistory?: import("../history/HistoryPanel").SolutionHistory;
  onRestoreContent?: (content: string) => void;
  onExportDtex?: (resourceId?: string) => void;
  onExportToTex?: (resourceId?: string) => void;
}

export { getFileIcon } from "../shared/tree";

interface OutlineNode {
  id: string;
  title: string;
  level: number;
  lineNumber: number;
  children: OutlineNode[];
}

const NOOP = () => {};

const getSidebarResizeRange = (handle: HTMLElement) => {
  const panel = handle.previousElementSibling as HTMLElement | null;
  const sidebar = handle.parentElement;
  const center = sidebar?.nextElementSibling as HTMLElement | null;
  if (!panel || !sidebar?.parentElement) return null;

  const value = panel.getBoundingClientRect().width;
  const centerWidth = center?.getBoundingClientRect().width ?? 300;
  return {
    value,
    min: Math.min(150, value),
    max: Math.max(value, Math.min(600, Math.max(150, value + centerWidth - 250))),
  };
};

const resizeSidebarFromKeyboard = (
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End",
  shiftKey: boolean,
  handle: HTMLElement,
) => {
  const range = getSidebarResizeRange(handle);
  if (!range) return;

  const step = shiftKey ? 50 : 10;
  const nextValue =
    key === "Home"
      ? range.min
      : key === "End"
        ? range.max
        : key === "ArrowLeft"
          ? Math.max(range.min, range.value - step)
          : key === "ArrowRight"
            ? Math.min(range.max, range.value + step)
            : range.value;
  document.documentElement.style.setProperty("--sidebar-width", `${nextValue}px`);
  return nextValue;
};

const OutlineView = React.memo<{
  content: string;
  onNavigate: (line: number) => void;
}>(({ content, onNavigate }) => {
  const { t } = useTranslation();
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setOutline([]);
    setStatus("loading");

    const fetchOutline = async () => {
      try {
        // The Rust outline command returns preformatted display titles.
        const result = await invoke<OutlineNode[]>("get_outline", { content });
        if (isMounted) {
          setOutline(result);
          setStatus("ready");
        }
      } catch (err) {
        console.error("Failed to parse outline:", err);
        if (isMounted) setStatus("error");
      }
    };

    const timeoutId = setTimeout(fetchOutline, 300);

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
    };
  }, [content, requestVersion]);

  if (status === "loading") {
    return (
      <Box p="md" role="status" aria-live="polite">
        <Text size="sm" c="dimmed">
          {t("sidebar.outlineLoading", { defaultValue: "Loading outline..." })}
        </Text>
      </Box>
    );
  }

  if (status === "error") {
    return (
      <Stack gap="xs" p="md" role="alert">
        <Text size="sm">
          {t("sidebar.outlineError", {
            defaultValue: "Could not load the outline. Try again.",
          })}
        </Text>
        <Button
          type="button"
          variant="subtle"
          size="xs"
          onClick={() => setRequestVersion((version) => version + 1)}
        >
          {t("sidebar.retry", { defaultValue: "Retry" })}
        </Button>
      </Stack>
    );
  }

  if (outline.length === 0) {
    return (
      <Box p="md">
        <Text size="sm" c="dimmed">
          {t("sidebar.noStructure")}
        </Text>
      </Box>
    );
  }

  return (
    <ScrollArea h="100%">
      <Stack gap={2} p="xs">
        {outline.map((node) => (
          <Tooltip key={node.id} label={node.title} position="right">
            <UnstyledButton
              type="button"
              className="sidebar-outline-item"
              aria-label={node.title}
              onClick={() => onNavigate(node.lineNumber)}
              style={
                {
                  "--outline-depth": Math.max(0, node.level - 1),
                } as React.CSSProperties
              }
            >
              <Text size="sm" truncate>
                {node.title}
              </Text>
            </UnstyledButton>
          </Tooltip>
        ))}
      </Stack>
    </ScrollArea>
  );
});

const GitPanelWithDbFallback = React.memo<{
  projectPath?: string;
  onOpenFile: (path: string) => void;
}>(({ projectPath, onOpenFile }) => {
  // Select only the resolved fallback path string so unrelated collection
  // metadata updates do not re-render GitPanel.
  const fallbackPath = useDatabaseStore((state) => {
    if (projectPath) return null;
    for (const colName of state.loadedCollections) {
      const collection = state.collections.find((c) => c.name === colName);
      if (collection?.path) {
        return collection.path;
      }
    }
    return null;
  });

  const effectivePath = projectPath || fallbackPath;

  return <GitPanel projectPath={effectivePath} onOpenFile={onOpenFile} />;
});

interface ActivityItemConfig {
  section: SidebarSection;
  labelKey: string;
  defaultLabel?: string;
  icon: IconDefinition;
  perfTarget?: string;
}

const PRIMARY_ACTIVITY_ITEMS: ActivityItemConfig[] = [
  {
    section: "database",
    labelKey: "sidebar.database",
    icon: faDatabase,
    perfTarget: "database-nav",
  },
  {
    section: "bibliography",
    labelKey: "sidebar.bibliography",
    defaultLabel: "Bibliography",
    icon: faBookOpen,
  },
  {
    section: "packages",
    labelKey: "sidebar.packages",
    defaultLabel: "Packages",
    icon: faBoxOpen,
  },
  {
    section: "outline",
    labelKey: "sidebar.structure",
    icon: faList,
    perfTarget: "outline-nav",
  },
  {
    section: "preambles",
    labelKey: "sidebar.preambles",
    defaultLabel: "Preambles",
    icon: faFileCode,
  },
  {
    section: "tags",
    labelKey: "sidebar.tags",
    defaultLabel: "Tags",
    icon: faTags,
  },
  {
    section: "search",
    labelKey: "sidebar.search",
    icon: faSearch,
  },
  {
    section: "git",
    labelKey: "sidebar.git",
    icon: faCodeBranch,
  },
  {
    section: "history",
    labelKey: "sidebar.history",
    icon: faClock,
  },
];

const SETTINGS_ACTIVITY_ITEM: ActivityItemConfig = {
  section: "settings",
  labelKey: "sidebar.settings",
  icon: faCog,
};

interface ActivityBarButtonProps {
  label: string;
  icon: IconDefinition;
  active: boolean;
  perfTarget?: string;
  onClick: () => void;
}

const ActivityBarButton = React.memo<ActivityBarButtonProps>(
  ({ label, icon, active, perfTarget, onClick }) => (
    <Tooltip label={label} position="right">
      <ActionIcon
        type="button"
        size={32}
        radius="sm"
        variant={active ? "light" : "subtle"}
        color={active ? "blue" : "gray"}
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        {...(perfTarget ? { "data-perf-target": perfTarget } : {})}
      >
        <FontAwesomeIcon
          icon={icon}
          aria-hidden="true"
          style={{ width: 16, height: 16 }}
        />
      </ActionIcon>
    </Tooltip>
  ),
);

export const Sidebar = React.memo<SidebarProps>(
  ({
    width,
    isOpen,
    onResizeStart,
    activeSection,
    onToggleSection,
    onNavigate,
    onOpenFileNode,
    onOpenFileAtLine,
    activePackageStudioBuilderId,
    onOpenPackageStudioBuilder,
    onOpenPreambleLibrary,
    onCreateDatabase,
    outlineSource,
    onScrollToLine,
    projectPath,
    activeFilePath,
    activeDocumentPath,
    activeFileContent,
    historyRevision,
    solutionHistory,
    onRestoreContent,
    onExportDtex,
    onExportToTex,
  }) => {
    const { t } = useTranslation();

    // The performance harness measured a database panel mount time of about
    // 270 ms. Keep the panel mounted after its first visit, but hide it while
    // another section is active. Start with false so the first render can
    // paint before the effect mounts the panel. This keeps the mount work
    // from delaying the first contentful paint.
    const [databasePanelMounted, setDatabasePanelMounted] = useState(false);
    useEffect(() => {
      if (activeSection === "database") setDatabasePanelMounted(true);
    }, [activeSection]);

    const handleGitOpenFile = useCallback(
      (path: string) => {
        const node: FileSystemNode = {
          id: path,
          name: path.split(/[/\\]/).pop() || path,
          type: "file",
          path,
          children: [],
        };
        onOpenFileNode(node);
      },
      [onOpenFileNode],
    );

    const resolvedSectionTitle = t(`sidebar.${activeSection}`, {
      defaultValue: activeSection,
    });

    // Only editor documents have local history. Passing an id from a start
    // page, wizard or settings tab would query history for a non-file.
    const historyFilePath = activeDocumentPath ?? null;

    return (
      <Group
        gap={0}
        h="100%"
        align="stretch"
        style={{ flexShrink: 0, zIndex: 10 }}
      >
        <Stack
          component="nav"
          aria-label={t("sidebar.navigation", { defaultValue: "Sidebar" })}
          w={48}
          h="100%"
          gap={0}
          justify="space-between"
          py="sm"
          style={{
            backgroundColor: "var(--app-sidebar-bg)",
            borderRight: "1px solid var(--mantine-color-default-border)",
            zIndex: 20,
          }}
        >
          <Stack gap={8} align="center">
            {PRIMARY_ACTIVITY_ITEMS.map((item) => (
              <ActivityBarButton
                key={item.section}
                label={
                  item.defaultLabel
                    ? t(item.labelKey, { defaultValue: item.defaultLabel })
                    : t(item.labelKey)
                }
                icon={item.icon}
                active={activeSection === item.section && isOpen}
                perfTarget={item.perfTarget}
                onClick={() => onToggleSection(item.section)}
              />
            ))}
          </Stack>
          <Stack gap={4} align="center">
            <ActivityBarButton
              label={t(SETTINGS_ACTIVITY_ITEM.labelKey)}
              icon={SETTINGS_ACTIVITY_ITEM.icon}
              active={activeSection === SETTINGS_ACTIVITY_ITEM.section && isOpen}
              onClick={() => onToggleSection(SETTINGS_ACTIVITY_ITEM.section)}
            />
          </Stack>
        </Stack>

        <Box
          id="sidebar-content-panel"
          className="sidebar-content-panel"
          data-open={isOpen ? "true" : "false"}
          aria-hidden={!isOpen}
          inert={!isOpen}
          h="100%"
          style={
            {
              "--sidebar-panel-width":
                typeof width === "number" ? `${width}px` : width,
              display: "flex",
              flexDirection: "column",
              position: "relative",
              overflow: "hidden",
              backgroundColor: "var(--app-sidebar-bg)",
              minWidth: 0,
              flexShrink: 0,
              opacity: isOpen ? 1 : 0,
              whiteSpace: "nowrap",
              contain: "layout paint",
            } as React.CSSProperties
          }
        >
          <Box className="sidebar-content-panel__content">
            {isOpen && (
              <React.Suspense
                fallback={
                  <Box p="md" role="status" aria-live="polite">
                    <Text size="sm" c="dimmed">
                      {t("sidebar.loadingPanel", {
                        defaultValue: "Loading the panel...",
                      })}
                    </Text>
                  </Box>
                }
              >
                <Group
                  h={36}
                  px="sm"
                  justify="space-between"
                  style={{
                    backgroundColor: "var(--app-header-bg)",
                    borderBottom:
                      "1px solid var(--mantine-color-default-border)",
                    flexShrink: 0,
                  }}
                >
                  <Text size="xs" fw={600} truncate>
                    {resolvedSectionTitle}
                  </Text>
                </Group>

                <ScrollArea
                  style={{
                    flex: 1,
                    // The database and Git panels manage their own scrolling.
                    // Hide this outer scroll area while either panel is active.
                    display:
                      activeSection === "database" || activeSection === "git"
                        ? "none"
                        : "flex",
                  }}
                >
                  {activeSection === "outline" && (
                    <OutlineView
                      content={outlineSource || ""}
                      onNavigate={onScrollToLine || NOOP}
                    />
                  )}

                  {activeSection === "bibliography" && (
                    <BibliographySidebarPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={activeFileContent}
                      onOpenWorkspace={() =>
                        onNavigate("bibliography-workspace")
                      }
                    />
                  )}

                  {activeSection === "packages" && (
                    <PackageStudioSidebarPanel
                      activeBuilderId={activePackageStudioBuilderId}
                      onOpenWorkspace={(builderId) => {
                        if (onOpenPackageStudioBuilder) {
                          onOpenPackageStudioBuilder(builderId);
                        } else {
                          onNavigate("package-studio");
                        }
                      }}
                    />
                  )}

                  {activeSection === "search" && (
                    <SearchPanel
                      onOpenFile={(path, lineNumber) => {
                        if (onOpenFileAtLine) {
                          onOpenFileAtLine(path, lineNumber);
                        } else {
                          const node: FileSystemNode = {
                            id: path,
                            name: path.split(/[/\\]/).pop() || path,
                            type: "file",
                            path,
                            children: [],
                          };
                          onOpenFileNode(node);
                        }
                      }}
                    />
                  )}

                  {activeSection === "history" && (
                    <HistoryPanel
                      solution={solutionHistory}
                      activeFilePath={historyFilePath}
                      currentContent={activeFileContent ?? ""}
                      revision={historyRevision}
                      onRestoreContent={onRestoreContent}
                    />
                  )}

                  {activeSection === "tags" && (
                    <TagSidebarPanel
                      onOpenStudio={(tagId) => onNavigate("tag-studio", tagId)}
                      onFilterTag={() => onNavigate("database")}
                    />
                  )}

                  {activeSection === "preambles" && (
                    <PreambleSidebarPanel
                      onOpenLibrary={(preambleId) => {
                        if (onOpenPreambleLibrary) {
                          onOpenPreambleLibrary(preambleId);
                        } else {
                          onNavigate("preambles");
                        }
                      }}
                    />
                  )}
                </ScrollArea>

                {activeSection === "git" && (
                  <Box className="sidebar-panel-slot">
                    <GitPanelWithDbFallback
                      projectPath={projectPath}
                      onOpenFile={handleGitOpenFile}
                    />
                  </Box>
                )}
              </React.Suspense>
            )}

            {/* Mount the database panel on its first visit. Keep it outside the
                `isOpen` condition so reopening the sidebar does not mount it again. */}
            {databasePanelMounted && (
              <Box
                className="sidebar-panel-slot"
                style={{
                  display:
                    isOpen && activeSection === "database" ? "flex" : "none",
                }}
              >
                <React.Suspense fallback={null}>
                  <DatabaseSidebar
                    onOpenFileNode={onOpenFileNode}
                    onNavigate={(view) => onNavigate(view as ViewType)}
                    onExportDtex={onExportDtex}
                    onExportToTex={onExportToTex}
                    onCreateDatabase={onCreateDatabase}
                  />
                </React.Suspense>
              </Box>
            )}
          </Box>
        </Box>

        {isOpen && (
          <ResizerHandle
            onPointerDown={onResizeStart}
            orientation="vertical"
            label={t("sidebar.resize", { defaultValue: "Resize sidebar" })}
            controls="sidebar-content-panel"
            getKeyboardRange={getSidebarResizeRange}
            onKeyboardResize={resizeSidebarFromKeyboard}
          />
        )}
      </Group>
    );
  },
);
