import React, { useState } from "react";
import {
  Group,
  Text,
  Button,
  Menu,
  Box,
  ActionIcon,
  Tooltip,
  Modal,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faSave,
  faFolderOpen,
  faFileCirclePlus,
  faTableList,
  faColumns,
  faImage,
  faFileCode,
  faDatabase,
  faFolderPlus,
  faBookOpen,
  faBoxOpen,
  faTags,
  faWrench,
  faFileExport,
  faBook,
  faKeyboard,
  faCircleInfo,
} from "@fortawesome/free-solid-svg-icons";
import {
  IconLayoutSidebarRightCollapseFilled,
  IconLayoutSidebarRightExpandFilled,
  IconDatabase,
  IconLayoutSidebarFilled,
  IconMinus,
  IconSquare,
  IconX,
} from "@tabler/icons-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IconSparkles2 } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { DataTeXLogo } from "../icons/DataTeXLogo";
import { PRIMARY_COMPILE_ENGINES } from "../../utils/compileEngines";
import classes from "./Header.module.css";

export type HeaderWorkspacePaneId = "source" | "pdf" | "solution" | "solutionPdf";

type HeaderMenuId =
  | "file"
  | "edit"
  | "insert"
  | "view"
  | "database"
  | "workspaces"
  | "tools"
  | "build"
  | "help";

export interface HeaderWorkspaceLayoutMenu {
  mode: "editor" | "solution";
  presets: { id: string; active: boolean }[];
  panes: { id: HeaderWorkspacePaneId; visible: boolean }[];
  onApplyPreset: (id: string) => void;
  onReset: () => void;
  onTogglePane: (pane: HeaderWorkspacePaneId) => void;
}

const PACKAGE_STUDIO_BUILDERS = [
  { id: "geometry", label: "Geometry" },
  { id: "code-highlighting", label: "Code Highlighting" },
  { id: "xcolor", label: "Xcolor Palette" },
  { id: "fancyhdr", label: "Fancyhdr" },
  { id: "enumitem", label: "Enumitem Lists" },
  { id: "graphicx", label: "Graphicx Figures" },
  { id: "tables", label: "Table Workbench" },
  { id: "math", label: "AMS Math Tools" },
  { id: "siunitx", label: "Siunitx Units" },
] as const;

interface HeaderProps {
  creatorActive?: boolean;
  onOpenCreator?: () => void;
  creatorReady?: boolean;
  onNewFile: () => void;
  onNewFromTemplate?: () => void;
  onSaveFile?: () => void;
  onOpenFile?: () => void;
  onOpenFolder?: () => void;
  // Database panel props
  showDatabasePanel?: boolean;
  onToggleDatabasePanel?: () => void;
  databasePanelPosition?: "bottom" | "left";
  onToggleDatabasePosition?: () => void;

  // Left sidebar (Outline) props
  showLeftSidebar?: boolean;
  onToggleLeftSidebar?: () => void;

  // Right sidebar (ResourceInspector) props
  showRightSidebar?: boolean;
  onToggleRightSidebar?: () => void;
  // New props
  onUndo?: () => void;
  onRedo?: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  onFind?: () => void;
  onToggleWordCount?: () => void;
  spellCheckEnabled?: boolean;
  onToggleSpellCheck?: () => void;
  activeSidebarSection?: string;
  onOpenSidebarSection?: (section: "search" | "git" | "history" | "outline") => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onOpenWizard?: (wizard: string) => void;
  onOpenSettings?: () => void;
  onOpenDatabase?: () => void;
  onCreateDatabase?: () => void;
  onAddCollection?: () => void;
  onRefreshDatabase?: () => void;
  onCompile?: () => void;
  onStopCompile?: () => void;
  compileEngine?: string;
  onSelectCompileEngine?: (engine: string) => void;
  onOpenBuildLog?: () => void;
  onOpenPreambleLibrary?: () => void;
  onOpenBibliography?: () => void;
  onOpenPackageStudio?: (builderId?: string) => void;
  onOpenTagStudio?: () => void;
  canSolve?: boolean;
  solving?: boolean;
  onToggleSolution?: () => void;
  workspaceLayout?: HeaderWorkspaceLayoutMenu;
  shortcuts?: Record<string, string>;
  onOpenShortcuts?: () => void;
  onInsertImage?: () => void;
  onToggleAI?: () => void;
  onExportDtex?: () => void;
  onExportToTex?: () => void;
  onBatchExport?: () => void;
  // New Menu Actions
  onSaveAs?: () => void;
  onCloseFile?: () => void;
  onSelectAll?: () => void;
  onReplace?: () => void;
  onGoToLine?: () => void;
  onToggleComment?: () => void;
  onResetZoom?: () => void;
  recentProjects?: string[];
  onOpenRecent?: (path: string) => void;
}

export const HeaderContent: React.FC<HeaderProps> = ({
  creatorActive, onOpenCreator, creatorReady,
  onNewFile,
  onNewFromTemplate,
  onSaveFile,
  onOpenFile,
  onOpenFolder,
  // Database panel props
  showDatabasePanel,
  onToggleDatabasePanel,
  databasePanelPosition,
  onToggleDatabasePosition,

  // Left sidebar (Outline) props
  showLeftSidebar,
  onToggleLeftSidebar,

  // Right sidebar (ResourceInspector) props
  showRightSidebar,
  onToggleRightSidebar,
  // New props
  onUndo,
  onRedo,
  onCut,
  onCopy,
  onPaste,
  onFind,
  onToggleWordCount,
  spellCheckEnabled,
  onToggleSpellCheck,
  activeSidebarSection,
  onOpenSidebarSection,
  onZoomIn,
  onZoomOut,
  onOpenWizard,
  onOpenSettings,
  onOpenDatabase,
  onCreateDatabase,
  onAddCollection,
  onRefreshDatabase,
  onCompile,
  onStopCompile,
  compileEngine,
  onSelectCompileEngine,
  onOpenBuildLog,
  onOpenPreambleLibrary,
  onOpenBibliography,
  onOpenPackageStudio,
  onOpenTagStudio,
  canSolve = false,
  solving = false,
  onToggleSolution,
  workspaceLayout,
  shortcuts,
  onOpenShortcuts,
  onInsertImage,
  onToggleAI,
  onExportDtex,
  onExportToTex,
  onBatchExport,
  onSaveAs,
  onCloseFile,
  onSelectAll,
  onReplace,
  onGoToLine,
  onToggleComment,
  onResetZoom,
  recentProjects = [],
  onOpenRecent,
}) => {
  const { t } = useTranslation();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<HeaderMenuId | null>(null);

  const menuControlProps = (id: HeaderMenuId) => ({
    opened: openMenu === id,
    onChange: (opened: boolean) => {
      setOpenMenu((current) => {
        if (opened) return id;
        return current === id ? null : current;
      });
    },
  });

  const menuHoverProps = (id: HeaderMenuId) => ({
    onMouseEnter: () => {
      setOpenMenu((current) => (current && current !== id ? id : current));
    },
  });

  const shortcutFor = (action: string, fallback: string) =>
    shortcuts?.[action] || fallback;

  const renderShortcut = (label: string) => (
    <Text size="xs" c="dimmed">
      {label}
    </Text>
  );

  const renderToggleRight = (active: boolean, shortcut?: string) => (
    <Group gap={6} wrap="nowrap">
      {shortcut && (
        <Text size="xs" c="dimmed">
          {shortcut}
        </Text>
      )}
      <Text size="xs" aria-hidden={!active}>
        {active ? "✓" : ""}
      </Text>
    </Group>
  );

  const handleOpenDocumentation = () => {
    window.open(
      "https://www.latex-project.org/help/documentation/",
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleExit = () => {
    try {
      void getCurrentWindow().close();
    } catch (error) {
      console.error("Failed to close window:", error);
    }
  };

  return (
    <>
    <Group
      h="100%"
      px="md"
      justify="space-between"
      style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}
      data-tauri-drag-region
    >
      <Group data-tauri-drag-region>
        <Group gap={0} mr="lg" style={{ userSelect: "none" }}>
          <DataTeXLogo size={24} color="var(--mantine-primary-color-filled)" />
        </Group>
        {creatorActive ? <Text size="sm" fw={600} data-tauri-drag-region>{t("menu.file.documentCreator", { defaultValue: "Document Creator" })}</Text> :
        <Group gap={0} visibleFrom="sm">
          {/* FILE MENU */}
          <Menu {...menuControlProps("file")} shadow="md" width={220}>
            <Menu.Target>
              <Button
                data-file-menu
                {...menuHoverProps("file")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.file.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCirclePlus}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onNewFile}
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+N
                  </Text>
                }
              >
                {t("menu.file.newFile")}
              </Menu.Item>
              {onOpenCreator && <Menu.Item disabled={!creatorReady} onClick={onOpenCreator}
                leftSection={<FontAwesomeIcon icon={faFileCode} style={{ width: 14, height: 14 }} />}>
                {t("menu.file.documentCreator", { defaultValue: "Document Creator" })}
              </Menu.Item>}
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCirclePlus}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onNewFromTemplate}
                rightSection={renderShortcut(shortcutFor("file.newTemplate", "Ctrl+Shift+N"))}
              >
                {t("menu.file.newFromTemplate")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFolderOpen}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onOpenFile}
                rightSection={renderShortcut("Ctrl+Shift+O")}
              >
                {t("menu.file.openFile")}
              </Menu.Item>
              {onOpenFolder && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faFolderOpen}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={onOpenFolder}
                  rightSection={renderShortcut("Ctrl+O")}
                >
                  {t("menu.file.openFolder", { defaultValue: "Open Folder..." })}
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faSave}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onSaveFile}
                rightSection={renderShortcut(shortcutFor("file.save", "Ctrl+S"))}
              >
                {t("menu.file.save")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faSave}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onSaveAs}
                disabled={!onSaveAs}
                rightSection={renderShortcut("Ctrl+Shift+S")}
              >
                {t("menu.file.saveAs")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconX style={{ width: 14, height: 14 }} />}
                onClick={onCloseFile}
                rightSection={renderShortcut(shortcutFor("file.closeTab", "Ctrl+W"))}
              >
                {t("menu.file.closeFile")}
              </Menu.Item>
              <Menu.Divider />
              {recentProjects && recentProjects.length > 0 && (
                <Menu.Sub withinPortal>
                  <Menu.Sub.Target>
                    <Menu.Sub.Item
                      leftSection={
                        <FontAwesomeIcon
                          icon={faFolderOpen}
                          style={{ width: 14, height: 14 }}
                        />
                      }
                    >
                      {t("menu.file.openRecent")}
                    </Menu.Sub.Item>
                  </Menu.Sub.Target>
                  <Menu.Sub.Dropdown className={classes.dropdown}>
                    {recentProjects.map((path) => (
                      <Menu.Item
                        key={path}
                        onClick={() => onOpenRecent && onOpenRecent(path)}
                      >
                        {path.split(/[/\\]/).pop()}
                      </Menu.Item>
                    ))}
                  </Menu.Sub.Dropdown>
                </Menu.Sub>
              )}
              <Menu.Divider />
              <Menu.Sub withinPortal>
                <Menu.Sub.Target>
                  <Menu.Sub.Item
                    leftSection={
                      <FontAwesomeIcon
                        icon={faFileExport}
                        style={{ width: 14, height: 14 }}
                      />
                    }
                  >
                    {t("menu.file.export", { defaultValue: "Export" })}
                  </Menu.Sub.Item>
                </Menu.Sub.Target>
                <Menu.Sub.Dropdown className={classes.dropdown}>
                  <Menu.Item
                    leftSection={
                      <FontAwesomeIcon
                        icon={faFileCirclePlus}
                        style={{ width: 14, height: 14 }}
                      />
                    }
                    onClick={onExportDtex}
                    disabled={!onExportDtex}
                  >
                    {t("menu.file.exportDtex", { defaultValue: "Export to .dtex" })}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={
                      <FontAwesomeIcon
                        icon={faFileCode}
                        style={{ width: 14, height: 14 }}
                      />
                    }
                    onClick={onExportToTex}
                    disabled={!onExportToTex}
                  >
                    {t("menu.file.exportTex", { defaultValue: "Export to .tex" })}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={
                      <FontAwesomeIcon
                        icon={faDatabase}
                        style={{ width: 14, height: 14 }}
                      />
                    }
                    onClick={onBatchExport}
                    disabled={!onBatchExport}
                  >
                    {t("menu.file.batchExportDtex", { defaultValue: "Batch Export to .dtex" })}
                  </Menu.Item>
                </Menu.Sub.Dropdown>
              </Menu.Sub>
              <Menu.Divider />
              <Menu.Item
                color="var(--app-danger)"
                onClick={handleExit}
              >
                {t("menu.file.exit")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* EDIT MENU */}
          <Menu {...menuControlProps("edit")} shadow="md" width={200}>
            <Menu.Target>
              <Button
                {...menuHoverProps("edit")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.edit.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                onClick={onUndo}
                rightSection={<Text size="xs">Ctrl+Z</Text>}
              >
                {t("menu.edit.undo")}
              </Menu.Item>
              <Menu.Item
                onClick={onRedo}
                rightSection={<Text size="xs">Ctrl+Y</Text>}
              >
                {t("menu.edit.redo")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                onClick={onCut}
                rightSection={<Text size="xs">Ctrl+X</Text>}
              >
                {t("menu.edit.cut")}
              </Menu.Item>
              <Menu.Item
                onClick={onCopy}
                rightSection={<Text size="xs">Ctrl+C</Text>}
              >
                {t("menu.edit.copy")}
              </Menu.Item>
              <Menu.Item
                onClick={onPaste}
                rightSection={<Text size="xs">Ctrl+V</Text>}
              >
                {t("menu.edit.paste")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                onClick={onSelectAll}
                rightSection={<Text size="xs">Ctrl+A</Text>}
              >
                {t("menu.edit.selectAll")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                onClick={onFind}
                rightSection={renderShortcut(shortcutFor("editor.find", "Ctrl+F"))}
              >
                {t("menu.edit.find")}
              </Menu.Item>
              <Menu.Item
                onClick={onReplace}
                rightSection={renderShortcut(shortcutFor("editor.replace", "Ctrl+H"))}
              >
                {t("menu.edit.replace")}
              </Menu.Item>
              <Menu.Item
                onClick={onGoToLine}
                rightSection={<Text size="xs">Ctrl+G</Text>}
              >
                {t("menu.edit.goToLine")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                onClick={onToggleComment}
                rightSection={<Text size="xs">Ctrl+/</Text>}
              >
                {t("menu.edit.toggleComment")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* INSERT MENU */}
          <Menu {...menuControlProps("insert")} shadow="md" width={200}>
            <Menu.Target>
              <Button
                {...menuHoverProps("insert")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.insert.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faImage}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onInsertImage}
              >
                {t("menu.insert.image")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* VIEW MENU */}
          <Menu {...menuControlProps("view")} shadow="md" width={200}>
            <Menu.Target>
              <Button
                {...menuHoverProps("view")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.view.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faTableList}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onToggleDatabasePanel}
                rightSection={
                  <Text size="xs">{showDatabasePanel ? "✓" : ""}</Text>
                }
              >
                {t("menu.view.databasePanel")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faColumns}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onToggleRightSidebar}
                rightSection={
                  <Text size="xs">{showRightSidebar ? "✓" : ""}</Text>
                }
              >
                {t("menu.view.rightSidebar")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconLayoutSidebarFilled size={14} />}
                onClick={onToggleLeftSidebar}
                rightSection={
                  <Text size="xs">{showLeftSidebar ? "✓" : ""}</Text>
                }
              >
                {t("menu.view.leftSidebar")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconSparkles2 size={14} />}
                onClick={onToggleAI}
                rightSection={<Text size="xs">AI</Text>}
              >
                {t("menu.view.aiAssistant")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                onClick={() => onOpenSidebarSection?.("search")}
                rightSection={
                  <Text size="xs">
                    {activeSidebarSection === "search" && showLeftSidebar
                      ? "✓"
                      : ""}
                  </Text>
                }
              >
                {t("menu.view.searchPanel")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenSidebarSection?.("git")}
                rightSection={
                  <Text size="xs">
                    {activeSidebarSection === "git" && showLeftSidebar
                      ? "✓"
                      : ""}
                  </Text>
                }
              >
                {t("menu.view.sourceControl")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenSidebarSection?.("history")}
                rightSection={
                  <Text size="xs">
                    {activeSidebarSection === "history" && showLeftSidebar
                      ? "✓"
                      : ""}
                  </Text>
                }
              >
                {t("menu.view.history")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenSidebarSection?.("outline")}
                rightSection={
                  <Text size="xs">
                    {activeSidebarSection === "outline" && showLeftSidebar
                      ? "✓"
                      : ""}
                  </Text>
                }
              >
                {t("menu.view.outline")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item onClick={onToggleWordCount}>
                {t("menu.view.wordCount")}
              </Menu.Item>
              <Menu.Item
                onClick={onToggleSpellCheck}
                rightSection={
                  <Text size="xs">{spellCheckEnabled ? "✓" : ""}</Text>
                }
              >
                {t("menu.view.spellCheck")}
              </Menu.Item>
              {workspaceLayout && (
                <>
                  <Menu.Divider />
                  <Menu.Sub withinPortal>
                    <Menu.Sub.Target>
                      <Menu.Sub.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faColumns}
                            style={{ width: 14, height: 14 }}
                          />
                        }
                      >
                        {t("menu.view.workspaceLayout", {
                          defaultValue: "Workspace Layout",
                        })}
                      </Menu.Sub.Item>
                    </Menu.Sub.Target>
                    <Menu.Sub.Dropdown className={classes.dropdown}>
                      {workspaceLayout.presets.map((preset) => (
                        <Menu.Item
                          key={preset.id}
                          onClick={() => workspaceLayout.onApplyPreset(preset.id)}
                          rightSection={
                            <Text size="xs">{preset.active ? "✓" : ""}</Text>
                          }
                        >
                          {t(`workspace.presets.${preset.id}`, {
                            defaultValue: preset.id,
                          })}
                        </Menu.Item>
                      ))}
                      <Menu.Divider />
                      <Menu.Item onClick={workspaceLayout.onReset}>
                        {t("menu.view.resetLayout", {
                          defaultValue: "Reset Layout",
                        })}
                      </Menu.Item>
                      <Menu.Divider />
                      {workspaceLayout.panes.map((pane) => (
                        <Menu.Item
                          key={pane.id}
                          onClick={() => workspaceLayout.onTogglePane(pane.id)}
                          rightSection={
                            <Text size="xs">{pane.visible ? "✓" : ""}</Text>
                          }
                        >
                          {t(
                            `workspace.${
                              workspaceLayout.mode === "solution"
                                ? "pair"
                                : "single"
                            }.${pane.id}`,
                            { defaultValue: pane.id },
                          )}
                        </Menu.Item>
                      ))}
                    </Menu.Sub.Dropdown>
                  </Menu.Sub>
                </>
              )}
              <Menu.Divider />
              <Menu.Item
                onClick={onZoomIn}
                rightSection={<Text size="xs">Ctrl++</Text>}
              >
                {t("menu.view.zoomIn")}
              </Menu.Item>
              <Menu.Item
                onClick={onZoomOut}
                rightSection={<Text size="xs">Ctrl+-</Text>}
              >
                {t("menu.view.zoomOut")}
              </Menu.Item>
              <Menu.Item
                onClick={onResetZoom}
                rightSection={<Text size="xs">Ctrl+0</Text>}
              >
                {t("menu.view.resetZoom")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* DATABASE MENU */}
          <Menu {...menuControlProps("database")} shadow="md" width={260}>
            <Menu.Target>
              <Button
                {...menuHoverProps("database")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.database.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              {onCreateDatabase && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faFolderPlus}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={onCreateDatabase}
                  rightSection={renderShortcut(
                    shortcutFor("start.newDatabase", "Ctrl+Alt+N"),
                  )}
                >
                  {t("menu.database.newDatabase", {
                    defaultValue: "New Database...",
                  })}
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFolderOpen}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onOpenDatabase}
                rightSection={renderShortcut(
                  shortcutFor("start.openFolderAsDatabase", "Ctrl+Alt+O"),
                )}
              >
                {t("menu.database.open")}
              </Menu.Item>
              <Menu.Item onClick={onAddCollection}>
                {t("menu.database.addFolder", {
                  defaultValue: "Add Folder to Workspace...",
                })}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item onClick={onRefreshDatabase}>
                {t("menu.database.refresh")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* WORKSPACES MENU */}
          <Menu {...menuControlProps("workspaces")} shadow="md" width={250}>
            <Menu.Target>
              <Button
                data-workspaces-menu
                {...menuHoverProps("workspaces")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.workspaces.label", { defaultValue: "Workspaces" })}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCode}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onToggleSolution}
                disabled={!canSolve || !onToggleSolution}
                rightSection={renderToggleRight(
                  solving,
                  shortcutFor("editor.toggleSolution", "Ctrl+Alt+S"),
                )}
              >
                {t("menu.workspaces.solutionMode", {
                  defaultValue: "Solution Mode",
                })}
              </Menu.Item>
              <Menu.Divider />
              {onOpenBibliography && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faBookOpen}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={onOpenBibliography}
                >
                  {t("menu.workspaces.bibliography", {
                    defaultValue: "Bibliography",
                  })}
                </Menu.Item>
              )}
              {onOpenPackageStudio && (
                <Menu.Sub withinPortal>
                  <Menu.Sub.Target>
                    <Menu.Sub.Item
                      leftSection={
                        <FontAwesomeIcon
                          icon={faBoxOpen}
                          style={{ width: 14, height: 14 }}
                        />
                      }
                    >
                      {t("menu.workspaces.packageStudio", {
                        defaultValue: "Package Studio",
                      })}
                    </Menu.Sub.Item>
                  </Menu.Sub.Target>
                  <Menu.Sub.Dropdown className={classes.dropdown}>
                    <Menu.Item onClick={() => onOpenPackageStudio()}>
                      {t("menu.workspaces.openPackageStudio", {
                        defaultValue: "Open Package Studio",
                      })}
                    </Menu.Item>
                    <Menu.Divider />
                    {PACKAGE_STUDIO_BUILDERS.map((builder) => (
                      <Menu.Item
                        key={builder.id}
                        onClick={() => onOpenPackageStudio(builder.id)}
                      >
                        {t(`menu.workspaces.builders.${builder.id}`, {
                          defaultValue: builder.label,
                        })}
                      </Menu.Item>
                    ))}
                  </Menu.Sub.Dropdown>
                </Menu.Sub>
              )}
              {onOpenPackageStudio && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faImage}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={() => onOpenPackageStudio("graphics-studio")}
                >
                  {t("menu.workspaces.graphicsStudio", {
                    defaultValue: "Graphics Studio",
                  })}
                </Menu.Item>
              )}
              {onOpenTagStudio && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faTags}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={onOpenTagStudio}
                >
                  {t("menu.workspaces.tagStudio", {
                    defaultValue: "Tag Studio",
                  })}
                </Menu.Item>
              )}
              {onOpenPreambleLibrary && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faFileCode}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  onClick={onOpenPreambleLibrary}
                >
                  {t("menu.workspaces.preambles", {
                    defaultValue: "Preambles",
                  })}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>

          {/* TOOLS MENU */}
          <Menu {...menuControlProps("tools")} shadow="md" width={200}>
            <Menu.Target>
              <Button
                {...menuHoverProps("tools")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.tools.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              {onOpenWizard && (
                <Menu.Sub withinPortal>
                  <Menu.Sub.Target>
                    <Menu.Sub.Item
                      leftSection={
                        <FontAwesomeIcon
                          icon={faWrench}
                          style={{ width: 14, height: 14 }}
                        />
                      }
                    >
                      {t("menu.tools.wizards")}
                    </Menu.Sub.Item>
                  </Menu.Sub.Target>
                  <Menu.Sub.Dropdown className={classes.dropdown}>
                    <Menu.Item onClick={() => onOpenWizard("table")}>
                      {t("menu.tools.tableWizard")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenWizard("tikz")}>
                      {t("menu.tools.tikzWizard")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenWizard("fancyhdr")}>
                      {t("menu.tools.fancyhdrWizard")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenWizard("pstricks")}>
                      {t("menu.tools.pstricksWizard")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenWizard("graphicx")}>
                      {t("menu.tools.graphicxWizard")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenWizard("math")}>
                      {t("menu.tools.mathWizard")}
                    </Menu.Item>
                  </Menu.Sub.Dropdown>
                </Menu.Sub>
              )}
              <Menu.Divider />
              <Menu.Item
                onClick={onOpenSettings}
                rightSection={renderShortcut(
                  shortcutFor("view.openSettings", "Ctrl+,"),
                )}
              >
                {t("menu.tools.settings")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* BUILD MENU */}
          <Menu {...menuControlProps("build")} shadow="md" width={200}>
            <Menu.Target>
              <Button
                {...menuHoverProps("build")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.build.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                onClick={onCompile}
                rightSection={renderShortcut(
                  shortcutFor("compilation.build", "F5"),
                )}
              >
                {t("menu.build.compile")}
              </Menu.Item>
              <Menu.Item onClick={onStopCompile}>
                {t("menu.build.stop")}
              </Menu.Item>
              {(onOpenBuildLog || (compileEngine && onSelectCompileEngine)) && (
                <Menu.Divider />
              )}
              {onOpenBuildLog && (
                <Menu.Item onClick={onOpenBuildLog}>
                  {t("menu.build.showLog", {
                    defaultValue: "Show Build Log",
                  })}
                </Menu.Item>
              )}
              {compileEngine && onSelectCompileEngine && (
                <Menu.Sub withinPortal>
                  <Menu.Sub.Target>
                    <Menu.Sub.Item>
                      {t("menu.build.engine", {
                        defaultValue: "Compiler Engine",
                      })}
                    </Menu.Sub.Item>
                  </Menu.Sub.Target>
                  <Menu.Sub.Dropdown className={classes.dropdown}>
                    {PRIMARY_COMPILE_ENGINES.filter(
                      (engine) => !solving || engine.id !== "pythontex",
                    ).map((engine) => (
                      <Menu.Item
                        key={engine.id}
                        onClick={() => onSelectCompileEngine(engine.id)}
                        rightSection={
                          <Text size="xs">
                            {compileEngine === engine.id ? "✓" : ""}
                          </Text>
                        }
                      >
                        {t(engine.labelKey)}
                      </Menu.Item>
                    ))}
                  </Menu.Sub.Dropdown>
                </Menu.Sub>
              )}
            </Menu.Dropdown>
          </Menu>

          {/* HELP MENU */}
          <Menu {...menuControlProps("help")} shadow="md" width={220}>
            <Menu.Target>
              <Button
                {...menuHoverProps("help")}
                variant="subtle"
                color="var(--app-text-muted)"
                size="compact-xs"
                radius="sm"
                fw={400}
                style={{ fontSize: 12 }}
              >
                {t("menu.help.label")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faCircleInfo}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={() => setAboutOpen(true)}
              >
                {t("menu.help.about")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faBook}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={handleOpenDocumentation}
              >
                {t("menu.help.documentation", {
                  defaultValue: "Documentation",
                })}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faKeyboard}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onOpenShortcuts}
                disabled={!onOpenShortcuts}
              >
                {t("menu.help.shortcuts", {
                  defaultValue: "Keyboard Shortcuts",
                })}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>}
      </Group>
      {!creatorActive && <Box
        style={{
          position: "absolute",
          left: "50%",
          width: "10%",
        }}
      >
        <Text size="sm" c="dimmed" fw={700}>
          DataTeX
        </Text>
      </Box>}
      <Group gap={3}>
        {!creatorActive && <>
        {/* Left Sidebar (Outline) Toggle */}
        {onToggleLeftSidebar && (
          <Tooltip
            label={
              showLeftSidebar
                ? t("header.hideOutline")
                : t("header.showOutline")
            }
          >
            <ActionIcon
              variant="subtle"
              size="sm"
              color={showLeftSidebar ? "blue" : "gray.5"}
              onClick={onToggleLeftSidebar}
              data-perf-target="left-sidebar-toggle"
            >
              <IconLayoutSidebarFilled size={18} />
            </ActionIcon>
          </Tooltip>
        )}

        {/* Database Table Toggle */}
        {onToggleDatabasePanel && (
          <Tooltip
            label={
              showDatabasePanel
                ? t("header.hideDatabase")
                : t("header.showDatabase")
            }
          >
            <ActionIcon
              variant="subtle"
              size="sm"
              color={showDatabasePanel ? "blue" : "gray.5"}
              onClick={onToggleDatabasePanel}
              data-perf-target="database-panel-toggle"
            >
              <IconDatabase size={18} />
            </ActionIcon>
          </Tooltip>
        )}

        {/* Database Panel Position Toggle */}
        {showDatabasePanel && onToggleDatabasePosition && (
          <Tooltip
            label={
              databasePanelPosition === "bottom"
                ? t("header.moveDatabaseLeft")
                : t("header.moveDatabaseBottom")
            }
          >
            <ActionIcon
              variant="subtle"
              size="sm"
              color="var(--app-text-muted)"
              onClick={onToggleDatabasePosition}
            >
              <FontAwesomeIcon
                icon={
                  databasePanelPosition === "bottom" ? faColumns : faTableList
                }
                style={{ width: 16, height: 16 }}
              />
            </ActionIcon>
          </Tooltip>
        )}

        {/* Right Sidebar (ResourceInspector) Toggle */}
        {onToggleRightSidebar && (
          <Tooltip
            label={
              showRightSidebar
                ? t("header.hideRightPanel")
                : t("header.showRightPanel")
            }
          >
            <ActionIcon
              variant="subtle"
              size="sm"
              color={showRightSidebar ? "blue" : "gray.5"}
              onClick={onToggleRightSidebar}
              {...({
                "data-perf-target": "inspector-toggle",
              } as Record<string, string>)}
            >
              {showRightSidebar ? (
                <IconLayoutSidebarRightCollapseFilled size={18} />
              ) : (
                <IconLayoutSidebarRightExpandFilled size={18} />
              )}
            </ActionIcon>
          </Tooltip>
        )}

        {/* AI Assistant Toggle */}
        {onToggleAI && (
          <Tooltip label={t("header.aiAssistant")}>
            <ActionIcon
              variant="subtle"
              size="24"
              color="var(--app-accent-color)" // Distinct color for AI
              onClick={onToggleAI}
            >
              <IconSparkles2 stroke={1.5} />
            </ActionIcon>
          </Tooltip>
        )}

        </>}
        {/* Window Controls */}
        <Group gap={0} ml="xs" mr="-xs" style={{ userSelect: "none" }}>
          <ActionIcon
            variant="subtle"
            color="var(--app-text-muted)"
            size="md"
            onClick={() => getCurrentWindow().minimize()}
          >
            <IconMinus size={18} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="var(--app-text-muted)"
            size="md"
            onClick={() => getCurrentWindow().toggleMaximize()}
          >
            <IconSquare size={18} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="var(--app-text-muted)"
            aria-label={t("common.close", { defaultValue: "Close" })}
            onClick={() => getCurrentWindow().close()}
            size="md"
            className={classes.closeButton}
            vars={() => ({
              root: {
                "--ai-hover": "var(--app-danger)",
                "--ai-hover-color": "var(--mantine-color-white)",
              },
            })}
          >
            <IconX size={18} />
          </ActionIcon>
        </Group>
      </Group>
    </Group>
    <Modal
      opened={aboutOpen}
      onClose={() => setAboutOpen(false)}
      title={t("menu.help.about")}
      centered
    >
      <Text fw={600} size="sm">
        DataTeX
      </Text>
      <Text size="sm" c="dimmed" mt="xs">
        {t("menu.help.aboutDescription", {
          defaultValue:
            "A modern LaTeX editor with a local database, package studios, solutions and AI assistance.",
        })}
      </Text>
    </Modal>
    </>
  );
};
