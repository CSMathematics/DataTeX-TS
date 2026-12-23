import React from "react";
import {
  Group,
  Text,
  Button,
  Menu,
  Box,
  ActionIcon,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faSave,
  faFolderOpen,
  faFileCirclePlus,
  faFilePdf,
  faTableList,
  faColumns,
  faImage,
  faFileCode,
  faDatabase,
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
import classes from "./Header.module.css";

interface HeaderProps {
  onNewFile: () => void;
  onNewFromTemplate?: () => void;
  onSaveFile?: () => void;
  onOpenFile?: () => void;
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
  onAddCollection?: () => void;
  onRefreshDatabase?: () => void;
  onCompile?: () => void;
  onStopCompile?: () => void;
  onOpenPreambleLibrary?: () => void;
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
  onNewFile,
  onNewFromTemplate,
  onSaveFile,
  onOpenFile,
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
  onAddCollection,
  onRefreshDatabase,
  onCompile,
  onStopCompile,
  onOpenPreambleLibrary,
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

  return (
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
        <Group gap={0} visibleFrom="sm">
          {/* FILE MENU */}
          <Menu shadow="md" width={220}>
            <Menu.Target>
              <Button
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
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCirclePlus}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onNewFromTemplate}
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+Shift+N
                  </Text>
                }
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
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+Shift+O
                  </Text>
                }
              >
                {t("menu.file.openFile")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFolderOpen}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onOpenDatabase}
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+O
                  </Text>
                }
              >
                {t("menu.file.open")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faSave}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onSaveFile}
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+S
                  </Text>
                }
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
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+Shift+S
                  </Text>
                }
              >
                {t("menu.file.saveAs")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconX style={{ width: 14, height: 14 }} />}
                onClick={onCloseFile}
                rightSection={
                  <Text size="xs" c="dimmed">
                    Ctrl+W
                  </Text>
                }
              >
                {t("menu.file.closeFile")}
              </Menu.Item>
              <Menu.Divider />
              {/* Open Recent Submenu */}
              {recentProjects && recentProjects.length > 0 && (
                <Menu.Item
                  leftSection={
                    <FontAwesomeIcon
                      icon={faFolderOpen}
                      style={{ width: 14, height: 14 }}
                    />
                  }
                  // rightSection={<IconChevronRight size={12} />} // Mantine Menu doesn't support nested hover well without trigger
                >
                  <Menu trigger="hover" position="right-start">
                    <Menu.Target>
                      <Group justify="space-between" w="100%">
                        <Text size="sm">{t("menu.file.openRecent")}</Text>
                        <FontAwesomeIcon
                          icon={faFolderOpen} // Placeholder for right arrow if needed, but Group helps
                          style={{ width: 10, height: 10, opacity: 0 }}
                        />
                      </Group>
                    </Menu.Target>
                    <Menu.Dropdown className={classes.dropdown}>
                      {recentProjects.map((path) => (
                        <Menu.Item
                          key={path}
                          onClick={() => onOpenRecent && onOpenRecent(path)}
                        >
                          {path.split(/[/\\]/).pop()}
                        </Menu.Item>
                      ))}
                    </Menu.Dropdown>
                  </Menu>
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFilePdf}
                    style={{ width: 14, height: 14 }}
                  />
                }
              >
                {t("menu.file.exportPdf")}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCirclePlus}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onExportDtex}
              >
                Export to .dtex
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faFileCode}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onExportToTex}
              >
                Export to .tex
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faDatabase}
                    style={{ width: 14, height: 14 }}
                  />
                }
                onClick={onBatchExport}
              >
                Batch Export to .dtex
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="var(--app-danger)">{t("menu.file.exit")}</Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* EDIT MENU */}
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
                rightSection={<Text size="xs">Ctrl+F</Text>}
              >
                {t("menu.edit.find")}
              </Menu.Item>
              <Menu.Item
                onClick={onReplace}
                rightSection={<Text size="xs">Ctrl+H</Text>}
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
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
          <Menu shadow="md" width={220}>
            <Menu.Target>
              <Button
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
              <Menu.Item onClick={onOpenDatabase}>
                {t("menu.database.open")}
              </Menu.Item>
              <Menu.Item onClick={onAddCollection}>
                {t("menu.database.addCollection")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item onClick={onRefreshDatabase}>
                {t("menu.database.refresh")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* TOOLS MENU */}
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
              <Menu.Label>{t("menu.tools.wizards")}</Menu.Label>
              <Menu.Item onClick={() => onOpenWizard && onOpenWizard("table")}>
                {t("menu.tools.tableWizard")}
              </Menu.Item>
              <Menu.Item onClick={() => onOpenWizard && onOpenWizard("tikz")}>
                {t("menu.tools.tikzWizard")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenWizard && onOpenWizard("fancyhdr")}
              >
                {t("menu.tools.fancyhdrWizard")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenWizard && onOpenWizard("pstricks")}
              >
                {t("menu.tools.pstricksWizard")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenWizard && onOpenWizard("graphicx")}
              >
                {t("menu.tools.graphicxWizard")}
              </Menu.Item>
              <Menu.Item
                onClick={() => onOpenWizard && onOpenWizard("math")}
              >
                {t("menu.tools.mathWizard")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item onClick={onOpenPreambleLibrary}>
                {t("menu.tools.preambles", { defaultValue: "Preambles" })}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item onClick={onOpenSettings}>
                {t("menu.tools.settings")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* BUILD MENU */}
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
                rightSection={<Text size="xs">F5</Text>}
              >
                {t("menu.build.compile")}
              </Menu.Item>
              <Menu.Item onClick={onStopCompile}>
                {t("menu.build.stop")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          {/* HELP MENU */}
          <Menu shadow="md" width={200}>
            <Menu.Target>
              <Button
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
              <Menu.Item>{t("menu.help.about")}</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
      <Box
        style={{
          position: "absolute",
          left: "50%",
          width: "10%",
        }}
      >
        <Text size="sm" c="dimmed" fw={700}>
          DataTeX
        </Text>
      </Box>
      <Group gap={3}>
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
              <IconLayoutSidebarFilled size={16} />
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
              <IconDatabase size={16} />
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
                style={{ width: 14, height: 14 }}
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
                <IconLayoutSidebarRightCollapseFilled size={16} />
              ) : (
                <IconLayoutSidebarRightExpandFilled size={16} />
              )}
            </ActionIcon>
          </Tooltip>
        )}

        {/* AI Assistant Toggle */}
        {onToggleAI && (
          <Tooltip label={t("header.aiAssistant")}>
            <ActionIcon
              variant="subtle"
              size="sm"
              color="var(--app-accent-color)" // Distinct color for AI
              onClick={onToggleAI}
            >
              <IconSparkles2 stroke={1.5} />
            </ActionIcon>
          </Tooltip>
        )}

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
  );
};
