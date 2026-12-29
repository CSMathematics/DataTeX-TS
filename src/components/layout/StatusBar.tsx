import React from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Group, Menu, Text, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCalculator,
  faChevronDown,
  faCircleExclamation,
  faCircleNotch,
  faCodeBranch,
  faDatabase,
  faEllipsis,
  faLayerGroup,
  faSpellCheck,
  faStopwatch,
  faTerminal,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { useWorkspaceGitStatus } from "../../hooks/useWorkspaceGitStatus";
import { useCursorStore } from "../../stores/cursorStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useIndexingStatus } from "../../stores/indexingStatus";
import { useSpellcheckStatus } from "../../stores/spellcheckStatus";
import { useStoicheiaHostStatus } from "../../stores/stoicheiaHostStatus";
import { useIsTexFile, useTabsStore } from "../../stores/useTabsStore";
import {
  getCompileEngineLabelKey,
  PRIMARY_COMPILE_ENGINES,
} from "../../utils/compileEngines";
import {
  getLanguageDisplayName,
  isLatexLanguage,
} from "../../utils/editorLanguage";
import {
  copyStoicheiaRuntimePerformanceReport,
  getMissingStoicheiaRuntimePerformanceMetrics,
  isStoicheiaRuntimeCaptureEnabled,
} from "../../utils/stoicheiaRuntimePerformance";
import classes from "./StatusBar.module.css";
import { StatusButton, StatusItem } from "./StatusBarPrimitives";

export interface StatusBarProps {
  onWordCount?: () => void;
  wordCountLoading?: boolean;
  spellCheckEnabled?: boolean;
  onToggleSpellCheck?: () => void;
  onOpenDatabase?: () => void;
  onOpenLog?: () => void;
  onGoToLine?: () => void;
  onOpenGit?: () => void;
  workspacePath?: string | null;
  compileEngine?: string;
  onSelectCompileEngine?: (engine: string) => void;
  isCompiling?: boolean;
  compileErrors?: number;
  compileWarnings?: number;
  stoicheiaActive?: boolean;
}

const humanizeTool = (tool: string) => {
  if (tool === "cursor") return "Select";
  if (tool === "pan") return "Pan";
  if (tool === "add_point_polar") return "Polar Point";
  return tool
    .replace(/^add_/, "")
    .replace(/^get_/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
};

const formatMs = (value?: number) => {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return value < 10 ? `${value.toFixed(1)}ms` : `${Math.round(value)}ms`;
};

export const StatusBar: React.FC<StatusBarProps> = React.memo(
  ({
    onWordCount,
    wordCountLoading = false,
    spellCheckEnabled = false,
    onToggleSpellCheck,
    onOpenDatabase,
    onOpenLog,
    onGoToLine,
    onOpenGit,
    workspacePath,
    compileEngine,
    onSelectCompileEngine,
    isCompiling = false,
    compileErrors = 0,
    compileWarnings = 0,
    stoicheiaActive = false,
  }) => {
    const { t } = useTranslation();
    const compact = useMediaQuery("(max-width: 900px)") ?? false;
    // Subscribe to cursor store - select primitives to avoid infinite loop
    const lineNumber = useCursorStore((state) => state.lineNumber);
    const column = useCursorStore((state) => state.column);
    const activeTab = useTabsStore((state) =>
      state.tabs.find((tab) => tab.id === state.activeTabId),
    );
    const isTexFile = useIsTexFile();
    const dbStatus = useDatabaseStore((state) => state.connectionStatus);
    const dbPath = useDatabaseStore((state) => state.dbPath);
    const lastConnectionError = useDatabaseStore(
      (state) => state.lastConnectionError,
    );
    const spellcheckStatus = useSpellcheckStatus();
    const indexingStatus = useIndexingStatus();
    const gitStatus = useWorkspaceGitStatus(workspacePath);
    const stoicheiaStatus = useStoicheiaHostStatus();
    const runtimeCaptureEnabled = React.useMemo(
      () => isStoicheiaRuntimeCaptureEnabled(),
      [],
    );
    const [runtimeCaptureMessage, setRuntimeCaptureMessage] = React.useState<
      string | null
    >(null);

    const activeTabId = activeTab?.id;
    const isEditorTab = activeTab?.type === "editor";
    const isLatexTab =
      isEditorTab &&
      Boolean(activeTab && isLatexLanguage(activeTab.language)) &&
      isTexFile;
    const languageName = isEditorTab
      ? getLanguageDisplayName(activeTab?.language)
      : null;
    const engineLabelKey = compileEngine
      ? getCompileEngineLabelKey(compileEngine)
      : undefined;
    const engineLabel = engineLabelKey
      ? t(engineLabelKey)
      : compileEngine ?? "";

    // Cursor position belongs to the active editor tab; clear it when the
    // active tab changes so non-editor tabs never show a stale Ln/Col. Skip
    // the initial mount so an already-positioned editor keeps its cursor.
    const previousTabIdRef = React.useRef(activeTabId);
    React.useEffect(() => {
      if (previousTabIdRef.current === activeTabId) return;
      previousTabIdRef.current = activeTabId;
      useCursorStore.getState().resetCursor();
    }, [activeTabId]);

    const metrics = stoicheiaStatus.performanceMetrics;
    const performanceTitle = metrics
      ? [
          `${t("statusBar.performance.parseRoundTrip")}: ${formatMs(metrics.parseRoundTripMs)}`,
          `${t("statusBar.performance.rustParse")}: ${formatMs(metrics.parseMs)}`,
          `${t("statusBar.performance.rustGeometry")}: ${formatMs(metrics.geometryMs)}`,
          `${t("statusBar.performance.rustViewport")}: ${formatMs(metrics.viewportMs)}`,
          `${t("statusBar.performance.tsViewport")}: ${formatMs(metrics.viewportBuildMs)}`,
          `${t("statusBar.performance.renderer")}: ${formatMs(metrics.rendererMs)}`,
          `${t("statusBar.performance.compileRoundTrip")}: ${formatMs(metrics.compileRoundTripMs)}`,
        ].join("\n")
      : undefined;
    const stoicheiaState = stoicheiaStatus.hasCompileError
      ? t("statusBar.compileError")
      : stoicheiaStatus.isCompiling
        ? t("statusBar.compiling")
        : t("statusBar.ready");

    const dbLabel =
      dbStatus === "connected"
        ? t("statusBar.connected")
        : dbStatus === "connecting"
          ? t("statusBar.connecting")
          : t("statusBar.disconnected");
    const dbTooltip = [
      t("statusBar.dbTooltip"),
      dbPath ? t("statusBar.dbPath", { path: dbPath }) : null,
      dbStatus === "disconnected" && lastConnectionError
        ? t("statusBar.dbError", { message: lastConnectionError })
        : null,
      onOpenDatabase ? t("statusBar.openDatabase") : null,
    ]
      .filter(Boolean)
      .join("\n");

    const databaseContent = (
      <>
        <FontAwesomeIcon
          icon={faDatabase}
          aria-hidden
          style={{
            width: 10,
            height: 10,
            color:
              dbStatus === "disconnected"
                ? "var(--app-danger)"
                : "var(--app-status-bar-text)",
          }}
        />
        <Text size="xs" inherit>
          {compact ? dbLabel : `${t("statusBar.dbPrefix")} ${dbLabel}`}
        </Text>
      </>
    );

    const databaseStatus = (
      <Tooltip
        label={
          <Text size="xs" style={{ whiteSpace: "pre-line" }}>
            {dbTooltip}
          </Text>
        }
        multiline
        maw={420}
      >
        {onOpenDatabase ? (
          <StatusButton
            onClick={onOpenDatabase}
            aria-label={`${t("statusBar.dbPrefix")} ${dbLabel}. ${t("statusBar.openDatabase")}`}
          >
            {databaseContent}
          </StatusButton>
        ) : (
          <StatusItem>{databaseContent}</StatusItem>
        )}
      </Tooltip>
    );

    const wordCountButton =
      onWordCount && isLatexTab && !compact ? (
        <Tooltip
          label={
            wordCountLoading
              ? t("statusBar.wordCountLoading")
              : t("statusBar.wordCount")
          }
        >
          <ActionIcon
            size="xs"
            variant="transparent"
            onClick={onWordCount}
            disabled={wordCountLoading}
            aria-busy={wordCountLoading}
            aria-label={t("statusBar.wordCount")}
            style={{ color: "var(--app-status-bar-text)" }}
          >
            <FontAwesomeIcon
              icon={faCalculator}
              style={{ width: 12, height: 12 }}
            />
          </ActionIcon>
        </Tooltip>
      ) : null;

    const spellStatusLabel = spellCheckEnabled
      ? spellcheckStatus.isChecking
        ? t("statusBar.spellChecking")
        : spellcheckStatus.issueCount > 0
          ? t("statusBar.spellIssues", { count: spellcheckStatus.issueCount })
          : t("statusBar.spellNoIssues")
      : t("statusBar.spellCheckOff");
    const spellTooltip = `${t("statusBar.spellCheck")}: ${spellStatusLabel}`;
    const spellCheckButton =
      !stoicheiaActive && isEditorTab && onToggleSpellCheck ? (
        <Tooltip label={spellTooltip}>
          <StatusButton
            onClick={onToggleSpellCheck}
            aria-label={spellTooltip}
            aria-pressed={spellCheckEnabled}
            style={{
              color:
                spellCheckEnabled && spellcheckStatus.issueCount > 0
                  ? "var(--app-warning)"
                  : "inherit",
              opacity: spellCheckEnabled ? 1 : 0.75,
            }}
          >
            <FontAwesomeIcon
              icon={faSpellCheck}
              aria-hidden
              style={{ width: 12, height: 12 }}
            />
            {spellCheckEnabled && !compact ? (
              <Text size="xs" inherit>
                {spellcheckStatus.isChecking
                  ? "…"
                  : spellcheckStatus.issueCount > 0
                    ? spellcheckStatus.issueCount
                    : "✓"}
              </Text>
            ) : null}
          </StatusButton>
        </Tooltip>
      ) : null;

    const renderCompileIssue = (
      kind: "error" | "warning",
      count: number,
    ) => {
      const isError = kind === "error";
      const label = isError
        ? t("statusBar.errorCount", { count })
        : t("statusBar.warningCount", { count });
      const content = (
        <>
          <FontAwesomeIcon
            icon={isError ? faCircleExclamation : faTriangleExclamation}
            aria-hidden
            style={{
              width: 11,
              height: 11,
              color: isError ? "var(--app-danger)" : "var(--app-warning)",
            }}
          />
          <Text size="xs" inherit>
            {label}
          </Text>
        </>
      );
      return onOpenLog ? (
        <Tooltip label={t("statusBar.openLog")}>
          <StatusButton
            onClick={onOpenLog}
            aria-label={`${label}. ${t("statusBar.openLog")}`}
          >
            {content}
          </StatusButton>
        </Tooltip>
      ) : (
        <StatusItem>{content}</StatusItem>
      );
    };

    const compileStatus =
      !stoicheiaActive && isEditorTab ? (
        <Group gap="sm" wrap="nowrap" className={classes.zone}>
          {isCompiling ? (
            <StatusItem>
              <FontAwesomeIcon
                icon={faCircleNotch}
                spin
                aria-hidden
                style={{ width: 11, height: 11 }}
              />
              <Text size="xs" inherit>
                {t("statusBar.compiling")}
              </Text>
            </StatusItem>
          ) : (
            <>
              {compileErrors > 0 &&
                renderCompileIssue("error", compileErrors)}
              {compileWarnings > 0 &&
                renderCompileIssue("warning", compileWarnings)}
            </>
          )}
        </Group>
      ) : null;

    const saveStatus =
      !stoicheiaActive && isEditorTab && activeTab ? (
        activeTab.savingStatus === "saving" ? (
          <Text size="xs" inherit c="dimmed">
            {t("statusBar.saving")}
          </Text>
        ) : activeTab.savingStatus === "error" ? (
          <Text size="xs" inherit style={{ color: "var(--app-danger)" }}>
            {t("statusBar.saveError")}
          </Text>
        ) : activeTab.isDirty || activeTab.metadataDirty ? (
          <span
            className={classes.item}
            style={{ color: "var(--app-warning)" }}
            title={t("statusBar.unsavedChanges")}
            aria-label={t("statusBar.unsavedChanges")}
          >
            ●
          </span>
        ) : activeTab.savingStatus === "saved" ? (
          <Text size="xs" inherit c="dimmed">
            {t("statusBar.saved")}
          </Text>
        ) : null
      ) : null;

    const positionLabel = `${t("statusBar.ln")} ${lineNumber}, ${t("statusBar.col")} ${column}`;
    const positionStatus =
      isEditorTab ? (
        onGoToLine && !compact ? (
          <Tooltip label={t("statusBar.goToLine")}>
            <StatusButton
              onClick={onGoToLine}
              aria-label={`${positionLabel}. ${t("statusBar.goToLine")}`}
            >
              <Text size="xs" inherit style={{ flexShrink: 0 }}>
                {positionLabel}
              </Text>
            </StatusButton>
          </Tooltip>
        ) : (
          <Text size="xs" inherit style={{ flexShrink: 0 }}>
            {positionLabel}
          </Text>
        )
      ) : null;

    const engineControl =
      isLatexTab &&
      compileEngine &&
      onSelectCompileEngine &&
      !compact ? (
        <Menu shadow="md" width={190} position="top-end" withinPortal>
          <Menu.Target>
            <StatusButton
              aria-label={`${t("editorActionBar.selectEngineAria")}: ${engineLabel}`}
              aria-haspopup="menu"
              title={t("editorActionBar.selectEngineAria")}
            >
              <Text size="xs" inherit>
                {engineLabel}
              </Text>
              <FontAwesomeIcon
                icon={faChevronDown}
                className={classes.chevron}
                aria-hidden
              />
            </StatusButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>{t("editorActionBar.selectEngineLabel")}</Menu.Label>
            {PRIMARY_COMPILE_ENGINES.map((engine) => (
              <Menu.Item
                key={engine.id}
                onClick={() => onSelectCompileEngine(engine.id)}
                fw={compileEngine === engine.id ? 700 : undefined}
                rightSection={
                  compileEngine === engine.id ? (
                    <span aria-hidden>✓</span>
                  ) : undefined
                }
              >
                {t(engine.labelKey)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      ) : null;

    const hasOverflowActions = Boolean(
      (onGoToLine && isEditorTab) ||
        (onWordCount && isLatexTab) ||
        (onSelectCompileEngine && compileEngine && isLatexTab),
    );

    const gitBranchLabel = gitStatus?.branch ?? "HEAD";
    const gitTooltip = gitStatus
      ? `${t("statusBar.gitBranch", { branch: gitBranchLabel })}\n${
          gitStatus.isDirty
            ? t("statusBar.gitDirty")
            : t("statusBar.gitClean")
        }`
      : "";
    const gitContent = (
      <>
        <FontAwesomeIcon
          icon={faCodeBranch}
          aria-hidden
          style={{ width: 11, height: 11 }}
        />
        {!compact && (
          <Text size="xs" inherit style={{ maxWidth: 140 }} truncate>
            {gitBranchLabel}
          </Text>
        )}
        {gitStatus?.isDirty ? (
          <span style={{ color: "var(--app-warning)" }} aria-hidden>
            ●
          </span>
        ) : null}
      </>
    );
    const gitIndicator = gitStatus ? (
      <Tooltip
        label={
          <Text size="xs" style={{ whiteSpace: "pre-line" }}>
            {gitTooltip}
          </Text>
        }
      >
        {onOpenGit ? (
          <StatusButton
            onClick={onOpenGit}
            aria-label={`${gitTooltip}. ${t("statusBar.openGit")}`}
          >
            {gitContent}
          </StatusButton>
        ) : (
          <StatusItem>{gitContent}</StatusItem>
        )}
      </Tooltip>
    ) : null;

    const indexingLabel =
      indexingStatus.total > 0
        ? t("statusBar.indexing", {
            current: indexingStatus.progress,
            total: indexingStatus.total,
          })
        : t("statusBar.indexingStarting");
    const indexingIndicator = indexingStatus.isIndexing ? (
      <Tooltip label={t("statusBar.indexingTitle")}>
        <StatusItem>
          <FontAwesomeIcon
            icon={faLayerGroup}
            aria-hidden
            style={{ width: 11, height: 11 }}
          />
          {!compact && (
            <Text size="xs" inherit>
              {indexingLabel}
            </Text>
          )}
        </StatusItem>
      </Tooltip>
    ) : null;

    const overflowMenu =
      compact && hasOverflowActions ? (
        <Menu shadow="md" width={210} position="top-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              size="xs"
              variant="transparent"
              aria-label={t("statusBar.moreActions")}
              aria-haspopup="menu"
              style={{ color: "var(--app-status-bar-text)" }}
            >
              <FontAwesomeIcon
                icon={faEllipsis}
                style={{ width: 12, height: 12 }}
              />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {onGoToLine && isEditorTab && (
              <Menu.Item onClick={onGoToLine}>
                {t("statusBar.goToLine")}
              </Menu.Item>
            )}
            {onWordCount && isLatexTab && (
              <Menu.Item onClick={onWordCount} disabled={wordCountLoading}>
                {wordCountLoading
                  ? t("statusBar.wordCountLoading")
                  : t("statusBar.wordCount")}
              </Menu.Item>
            )}
            {onSelectCompileEngine && compileEngine && isLatexTab && (
              <>
                <Menu.Divider />
                <Menu.Label>{t("editorActionBar.selectEngineLabel")}</Menu.Label>
                {PRIMARY_COMPILE_ENGINES.map((engine) => (
                  <Menu.Item
                    key={engine.id}
                    onClick={() => onSelectCompileEngine(engine.id)}
                    fw={compileEngine === engine.id ? 700 : undefined}
                    rightSection={
                      compileEngine === engine.id ? (
                        <span aria-hidden>✓</span>
                      ) : undefined
                    }
                  >
                    {t(engine.labelKey)}
                  </Menu.Item>
                ))}
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      ) : null;

    return (
      <Group
        h={24}
        px="xs"
        justify="space-between"
        wrap="nowrap"
        className={classes.bar}
      >
        <Group
          gap="sm"
          wrap="nowrap"
          role="status"
          aria-live="polite"
          className={classes.zone}
        >
          <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
            <FontAwesomeIcon
              icon={faTerminal}
              aria-hidden
              style={{ width: 12, height: 12 }}
            />
            <Text size="xs" inherit>
              {stoicheiaActive
                ? `Stoicheia · ${stoicheiaState}`
                : t("statusBar.ready")}
            </Text>
          </Group>
          {!stoicheiaActive && isEditorTab && activeTab ? (
            <Group gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
              <Text
                size="xs"
                inherit
                truncate
                className={classes.title}
                title={activeTab.id}
              >
                {activeTab.title}
              </Text>
              {saveStatus}
            </Group>
          ) : null}
          {compileStatus}
        </Group>

        <Group
          gap="lg"
          wrap="nowrap"
          style={{ minWidth: 0, flexShrink: 1 }}
        >
          {stoicheiaActive ? (
            <>
              <Text
                size="xs"
                inherit
                title={t("statusBar.activeTool")}
              >
                {humanizeTool(stoicheiaStatus.activeTool)}
              </Text>
              <Text size="xs" inherit>
                {t("statusBar.objects", {
                  count: stoicheiaStatus.parsedNodeCount,
                })}
              </Text>
              <Text size="xs" inherit>
                {Math.round(stoicheiaStatus.zoomLevel * 100)}%
              </Text>
              <Text size="xs" inherit>
                {stoicheiaStatus.previewMode === "latex"
                  ? t("statusBar.latexPreview")
                  : t("statusBar.instantPreview")}
              </Text>
              {metrics && !compact && (
                <Text size="xs" inherit title={performanceTitle}>
                  P {formatMs(metrics.parseRoundTripMs)} · G{" "}
                  {formatMs(metrics.geometryMs)} · R{" "}
                  {formatMs(metrics.rendererMs)}
                </Text>
              )}
              <Text size="xs" inherit>
                {stoicheiaStatus.snapToGrid
                  ? t("statusBar.snapOn")
                  : t("statusBar.snapOff")}
              </Text>
              {!compact && (
                <Text size="xs" inherit>
                  tkz-euclide
                </Text>
              )}
              {runtimeCaptureEnabled && (
                <Tooltip
                  label={
                    runtimeCaptureMessage ??
                    t("statusBar.performance.reportReady")
                  }
                >
                  <ActionIcon
                    size="xs"
                    variant="transparent"
                    style={{ color: "var(--app-status-bar-text)" }}
                    aria-label={t("statusBar.performance.reportAction")}
                    onClick={() => {
                      const missing =
                        getMissingStoicheiaRuntimePerformanceMetrics();
                      if (missing.length > 0) {
                        setRuntimeCaptureMessage(
                          t("statusBar.performance.reportMissing", {
                            metrics: missing.join(", "),
                          }),
                        );
                        return;
                      }
                      void copyStoicheiaRuntimePerformanceReport()
                        .then((copied) =>
                          setRuntimeCaptureMessage(
                            copied
                              ? t("statusBar.performance.reportCopied")
                              : t("statusBar.performance.reportFailed"),
                          ),
                        )
                        .catch(() =>
                          setRuntimeCaptureMessage(
                            t("statusBar.performance.reportFailed"),
                          ),
                        );
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faStopwatch}
                      style={{ width: 12, height: 12 }}
                    />
                  </ActionIcon>
                </Tooltip>
              )}
            </>
          ) : (
            <>
              {spellCheckButton}
              {wordCountButton}
              {positionStatus}
              {isEditorTab && languageName && !compact && (
                <Text size="xs" inherit style={{ flexShrink: 0 }}>
                  {languageName}
                </Text>
              )}
              {engineControl}
              {overflowMenu}
            </>
          )}
          {gitIndicator}
          {indexingIndicator}
          <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
            {databaseStatus}
          </Group>
        </Group>
      </Group>
    );
  },
);
