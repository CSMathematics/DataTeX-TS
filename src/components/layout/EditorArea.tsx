import React, { useMemo, useCallback } from "react";
import {
  Stack,
  ScrollArea,
  Group,
  Box,
  Text,
  ActionIcon,
  Tooltip,
  Menu,
} from "@mantine/core";
import type { OnMount } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import { useDroppable } from "@dnd-kit/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFileCode,
  faBookOpen,
  faCog,
  faImage,
  faFile,
  faTimes,
  faCode,
  faHome,
  faChevronRight,
  faFilePdf,
  faArrowRight,
  faCopy,
  faSave,
  faUndo,
  faRedo,
  faSearch,
  faCut,
  faPaste,
  faDatabase,
  faFileCirclePlus,
  faFolderOpen,
  faAngleLeft,
  faAngleRight,
  faChevronDown,
} from "@fortawesome/free-solid-svg-icons";
import {
  IconLayoutBottombarCollapseFilled,
  IconLayoutSidebarLeftCollapseFilled,
  IconMathFunction,
} from "@tabler/icons-react";
import { writeText, readText } from "@tauri-apps/plugin-clipboard-manager";
import { AppTab } from "./Sidebar";
import { StartPage } from "./StartPage";
import type { StartPageTool } from "./StartPage";
import { EditorToolbar } from "./EditorToolbar";
import { WorkspacePane } from "../workspace/WorkspacePane";
import { SolutionEditor, SOLUTION_SCHEME, type SolutionSession } from "../workspace/SolutionEditor";
import type { SolutionDetails, SolutionLibrary } from "../workspace/useSolutionLibrary";
import { DocumentActions } from "./DocumentActions";
import { LeftMathToolbar } from "./LeftMathToolbar";
import { SymbolPanel } from "./SymbolPanel";
import type { SymbolCategory } from "../wizards/preamble/SymbolDB";
import { EditorSettings } from "../../hooks/useSettings";
import { LogPanel } from "../ui/LogPanel";
import { LogEntry } from "../../utils/logParser";
import { TexlabLspClient } from "../../services/lspClient";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { getMonacoKeyBinding } from "../../utils/ShortcutUtils";
import { fileIconColor, fileIconColorKind } from "../../utils/fileIconColors";
import { loadLocalMonaco } from "../../services/monacoLoader";
import {
  markPerf,
  notifyEditorMounted,
  notifyMonacoReady,
  perfEditorOptionOverrides,
} from "../../services/perfMarks";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { attachCitationDiagnostics } from "../../services/citationDiagnostics";
import {
  checkLatexSpelling,
  isSpellcheckableDocument,
  LATEX_SPELLCHECK_MARKER_OWNER,
} from "../../services/latexSpellcheck";
import {
  publishSpellcheckStatus,
  resetSpellcheckStatus,
} from "../../stores/spellcheckStatus";

/**
 * Model used while no editor tab is active. The editor is created once, before
 * any file is open, so it needs a throwaway model to start from.
 */
const EDITOR_HOST_PLACEHOLDER_PATH = "inmemory://datatex/editor-host.tex";

/**
 * Perf A/B seam, same pattern as `perfEditorOptionOverrides`: probe builds can
 * ask for the cold-mount path (`VITE_PERF_EDITOR_HOST=0`) so one session can
 * compare the persistent host against the previous behaviour. Normal builds
 * always use the host.
 */
export const EDITOR_HOST_ENABLED = (() => {
  const env = import.meta.env as Record<string, string | undefined>;
  return !(env.VITE_PERF_PROBE === "1" && env.VITE_PERF_EDITOR_HOST === "0");
})();

const MonacoEditor = React.lazy(() =>
  loadLocalMonaco().then(({ reactMonaco }) => {
    markPerf("editor:module-ready");
    return {
      default: reactMonaco.default,
    };
  }),
);

const handleMonacoBeforeMount = (
  monaco: Parameters<typeof configureLatexMonaco>[0],
) => {
  markPerf("editor:configure:start");
  configureLatexMonaco(monaco);
  markPerf("editor:configure:end");
  notifyMonacoReady(monaco);
  markPerf("editor:create:start");
};
const TableDataView = React.lazy(() =>
  import("../database/TableDataView").then((module) => ({
    default: module.TableDataView,
  })),
);
const GitFileViewer = React.lazy(() =>
  import("../git/GitFileViewer").then((module) => ({
    default: module.GitFileViewer,
  })),
);
const AIReviewTab = React.lazy(() =>
  Promise.all([import("../ai/AIReviewTab"), loadLocalMonaco()]).then(
    ([module]) => ({
      default: module.AIReviewTab,
    }),
  ),
);

interface EditorAreaProps {
  /** Omit for the normal inline editor; null parks it in a custom layout. */
  editorTarget?: HTMLElement | null;
  solutionTarget?: HTMLElement | null;
  onSolutionSession?: (session: SolutionSession | null) => void;
  onSolutionSave?: (details?: SolutionDetails) => void;
  solutions?: SolutionLibrary;
  onSolutionDirty?: (value: boolean) => void;
  compilingSolution?: boolean;
  activeDraft?: SolutionSession | null;
  sourceLocked?: boolean;
  layoutSelector?: React.ReactNode;
  workspace?: React.ReactNode;
  files: AppTab[];
  activeFileId: string;
  onFileSelect: (id: string) => void;
  onFileClose: (id: string, e?: React.MouseEvent) => void;
  onCloseFiles?: (ids: string[]) => void;
  onContentChange: (id: string, content: string) => void;
  onMount: OnMount;
  showPdf: boolean;
  onTogglePdf: () => void;
  isTexFile: boolean;
  onCompile?: (engine?: string) => void;
  compileEngine?: string;
  onSelectCompileEngine?: (engine: string) => void;
  isCompiling?: boolean;
  onStopCompile?: () => void;
  onSave?: () => void;

  // Start Page Props
  onCreateEmpty: () => void;
  onOpenPreambleLibrary?: () => void;

  recentProjects?: string[];
  onOpenRecent?: (path: string) => void;
  onOpenDatabase?: () => void;
  onCreateDatabase?: () => void;
  onOpenFolderAsDatabase?: () => void;
  onOpenTool?: (tool: StartPageTool) => void;
  editorSettings?: EditorSettings;

  // Log Panel Props
  logEntries?: LogEntry[];
  showLogPanel?: boolean;
  onCloseLogPanel?: () => void;
  onJumpToLine?: (line: number, file?: string | null) => void;

  /**
   * Inserts text at the editor selection. The symbols panel lives here, next
   * to the document it edits, so it takes the same callback as the other
   * insert surfaces instead of reaching for a Monaco instance ref.
   */
  onInsertText?: (code: string) => void;

  // New Props
  onCursorChange?: (line: number, column: number) => void;
  onSyncTexForward?: (line: number, column: number) => void;
  spellCheckEnabled?: boolean;
  onOpenFileFromTable?: (path: string) => void;
  onOpenTemplateModal?: (templateId?: string) => void;
  onOpenFile?: (path: string) => void;
  onOpenFileDialog?: () => void;
  lspClient?: TexlabLspClient | null;
  shortcuts?: Record<string, string>;
}

const getFileIcon = (name: string, type: string) => {
  if (type === "start-page")
    return (
      <FontAwesomeIcon
        icon={faHome}
        style={{ width: 14, height: 14, color: "var(--app-accent-color)" }}
      />
    );
  const kind = fileIconColorKind(name);
  const ext = name.split(".").pop()?.toLowerCase();
  let icon = faFile;
  let size = 14;
  switch (ext) {
    case "tex":
      icon = faFileCode;
      break;
    case "dtex":
      icon = faDatabase;
      break;
    case "bib":
      icon = faBookOpen;
      break;
    case "sty":
      icon = faCog;
      break;
    case "pdf":
      icon = faFilePdf;
      size = 22;
      break;
    case "png":
    case "jpg":
      icon = faImage;
      break;
    default:
      if (kind === "package") icon = faCog;
      break;
  }
  return (
    <FontAwesomeIcon
      icon={icon}
      style={{ width: size, height: size, color: fileIconColor(kind) }}
    />
  );
};

const TabItem = React.memo(
  ({
    file,
    activeFileId,
    onSelect,
    onClose,
    onCloseOthers,
    onCloseRight,
    onCopyPath,
  }: {
    file: AppTab;
    activeFileId: string;
    onSelect: (id: string) => void;
    onClose: (id: string, e?: React.MouseEvent) => void;
    onCloseOthers: (id: string) => void;
    onCloseRight: (id: string) => void;
    onCopyPath: (id: string) => void;
  }) => {
    const [menuOpened, setMenuOpened] = React.useState(false);

    const handleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      onSelect(file.id); // Select on right click too
      setMenuOpened(true);
    };

    return (
      <Menu
        shadow="md"
        width={200}
        opened={menuOpened}
        onChange={setMenuOpened}
      >
        <Menu.Target>
          <Box
            onContextMenu={handleContextMenu}
            onClick={() => onSelect(file.id)}
            py={6}
            px={12}
            bg={
              file.id === activeFileId
                ? "var(--mantine-color-default)"
                : "transparent"
            }
            style={{
              borderTop:
                file.id === activeFileId
                  ? "2px solid var(--app-accent-color)"
                  : "2px solid transparent",
              borderRight: "1px solid var(--mantine-color-default-border)",
              borderTopRightRadius: 1,
              borderTopLeftRadius: 1,
              cursor: "pointer",
              minWidth: 120,
            }}
          >
            {/* Hidden Menu Target Overlay for positioning */}
            <Box
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                pointerEvents: "none",
              }}
            />

            <Group gap={8} wrap="nowrap">
              {getFileIcon(file.title, file.type)}
              <Text
                size="xs"
                c={
                  file.id === activeFileId
                    ? "var(--mantine-color-default-text)"
                    : "dimmed"
                }
              >
                {file.title}
                {file.savingStatus === "saving" && (
                  <span
                    style={{
                      fontSize: "10px",
                      marginLeft: 4,
                      color: "var(--mantine-color-dimmed)",
                      fontStyle: "italic",
                    }}
                  >
                    Saving...
                  </span>
                )}
                {file.isDirty ? (
                  " ●"
                ) : file.metadataDirty && file.savingStatus !== "saving" ? (
                  <span style={{ color: "var(--app-warning)" }}> ●</span>
                ) : (
                  ""
                )}
              </Text>
              <ActionIcon
                size="xs"
                variant="transparent"
                color="var(--mantine-color-default-text)"
                className="close-tab"
                onClick={(e) => onClose(file.id, e)}
                style={{ opacity: file.id === activeFileId ? 1 : 0.5 }}
              >
                <FontAwesomeIcon
                  icon={faTimes}
                  style={{ width: 12, height: 12 }}
                />
              </ActionIcon>
            </Group>
          </Box>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={
              <FontAwesomeIcon
                icon={faTimes}
                style={{ width: 14, height: 14 }}
              />
            }
            onClick={() => onCloseOthers(file.id)}
          >
            Close Others
          </Menu.Item>
          <Menu.Item
            leftSection={
              <FontAwesomeIcon
                icon={faArrowRight}
                style={{ width: 14, height: 14 }}
              />
            }
            onClick={() => onCloseRight(file.id)}
          >
            Close to the Right
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            leftSection={
              <FontAwesomeIcon
                icon={faCopy}
                style={{ width: 14, height: 14 }}
              />
            }
            onClick={() => onCopyPath(file.id)}
          >
            Copy Path
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    );
  },
);

export const EditorArea = React.memo<EditorAreaProps>(
  ({
    editorTarget,
    solutionTarget,
    onSolutionSession,
    onSolutionSave,
    solutions,
    onSolutionDirty,
    compilingSolution,
    activeDraft,
    sourceLocked = false,
    layoutSelector,
    workspace,
    files,
    activeFileId,
    onFileSelect,
    onFileClose,
    onCloseFiles,
    onContentChange,
    onMount,
    onTogglePdf,
    showPdf,
    isTexFile,
    onCompile,
    compileEngine,
    onSelectCompileEngine,
    isCompiling,
    onStopCompile,
    onSave,
    onCreateEmpty,
    onOpenPreambleLibrary,
    recentProjects = [],
    onOpenRecent,
    onOpenDatabase,
    onCreateDatabase,
    onOpenFolderAsDatabase,
    onOpenTool,
    onOpenTemplateModal,
    editorSettings,
    logEntries,
    showLogPanel,
    onCloseLogPanel,
    onJumpToLine,
    onCursorChange,
    onSyncTexForward,
    spellCheckEnabled = false,
    onOpenFileFromTable,
    onOpenFile,
    onOpenFileDialog,
    lspClient,
    shortcuts,
    onInsertText,
  }) => {
    const { t } = useTranslation();
    const activeFile = files.find((f) => f.id === activeFileId);
    const [sourceEditor, setSourceEditor] = React.useState<any>(null);
    const editorInstance = activeDraft?.editor ?? sourceEditor;
    const editorBehavior = useSettingsStore(
      (state) => state.settings.editorBehavior,
    );
    const accessibility = useSettingsStore(
      (state) => state.settings.accessibility,
    );

    // --- Persistent editor host -------------------------------------------
    // Monaco pays `editor.create` once per mount, so it now lives for the whole
    // session: it is parked offscreen (real size, `visibility:hidden` — not
    // `display:none`, which measures 0x0) and its DOM node is moved into the
    // editor slot when a file is open. Opening a file then costs setModel +
    // layout instead of a fresh create. Mounted after the first paint so
    // startup does not pay for it.
    const isEditorTab = activeFile?.type === "editor";
    const toolsVisible = editorTarget !== null || Boolean(solutionTarget);
    const [editorHostReady, setEditorHostReady] = React.useState(false);
    const [inlineSlot, setInlineSlot] = React.useState<HTMLDivElement | null>(null);
    const editorSlot = isEditorTab
      ? editorTarget === undefined ? inlineSlot : editorTarget
      : null;
    // Derived during render (a ref, not state) so the first file open swaps the
    // model in the same commit; a state update would add a whole render first.
    const editorHostPathRef = React.useRef<string>(
      EDITOR_HOST_PLACEHOLDER_PATH,
    );
    if (activeFile?.type === "editor") editorHostPathRef.current = activeFile.id;
    const editorHostPath = editorHostPathRef.current;
    // `undefined` while another tab type is active: the wrapper treats it as
    // "no update", so leaving the editor never rewrites the parked model.
    const editorHostValue =
      activeFile?.type === "editor" ? activeFile.content : undefined;

    React.useEffect(() => {
      const idleWindow = window as Window & {
        requestIdleCallback?: (
          callback: () => void,
          options?: { timeout: number },
        ) => number;
      };
      let cancelled = false;
      const enable = () => {
        if (!cancelled) setEditorHostReady(true);
      };
      if (idleWindow.requestIdleCallback) {
        idleWindow.requestIdleCallback(enable, { timeout: 1200 });
      } else {
        window.setTimeout(enable, 300);
      }
      return () => {
        cancelled = true;
      };
    }, []);

    React.useLayoutEffect(() => {
      if (editorHostReady && EDITOR_HOST_ENABLED) {
        markPerf("editor:host:attach", { active: Boolean(editorSlot) });
      }
    }, [editorSlot, editorHostReady]);

    React.useEffect(() => {
      if (!editorHostReady || !isEditorTab || !activeFile?.id) return;
      markPerf("editor:open:selected", { id: activeFile.id });
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() =>
          markPerf("editor:open:painted", { id: activeFile.id }),
        );
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }, [activeFile?.id, editorHostReady, isEditorTab]);

    React.useEffect(() => {
      if (!activeFile?.id) return;
      markPerf("editor:file-selected", { id: activeFile.id });
    }, [activeFile?.id]);

    // Toolbar visibility states
    const [showLeftMathToolbar, setShowLeftMathToolbar] = React.useState(true);
    const [showTopEditorToolbar, setShowTopEditorToolbar] =
      React.useState(true);
    // The palette starts closed: it takes horizontal room from the document.
    // The category is remembered across open/close cycles.
    const [showSymbolPanel, setShowSymbolPanel] = React.useState(false);
    const [symbolCategory, setSymbolCategory] =
      React.useState<SymbolCategory>("greek");

    const [localEngine, setLocalEngine] = React.useState("pdflatex");
    const selectedEngine = compileEngine ?? localEngine;

    // --- Memoized Handlers for Performance ---
    const handleSelectEngine = useCallback(
      (engine: string) => {
        if (onSelectCompileEngine) onSelectCompileEngine(engine);
        else setLocalEngine(engine);
      },
      [onSelectCompileEngine],
    );
    const handleToggleTopToolbar = useCallback(
      () => setShowTopEditorToolbar((prev) => !prev),
      [],
    );
    const handleToggleMathToolbar = useCallback(
      () => setShowLeftMathToolbar((prev) => !prev),
      [],
    );
    const handleToggleSymbolPanel = useCallback(
      () => setShowSymbolPanel((prev) => !prev),
      [],
    );
    const handleCloseSymbolPanel = useCallback(
      () => setShowSymbolPanel(false),
      [],
    );
    const handleSelectSymbolCategory = useCallback(
      (category: SymbolCategory) => setSymbolCategory(category),
      [],
    );
    const handleInsertSymbol = useCallback(
      (code: string) => onInsertText?.(code),
      [onInsertText],
    );
    const onSaveRef = React.useRef(onSave);
    onSaveRef.current = onSave;
    const handleSaveClick = useCallback(async () => {
      if (activeDraft) return activeDraft.save();
      const { formatOnSave } = useSettingsStore.getState().settings.editorBehavior;
      if (formatOnSave && editorInstance && !sourceLocked) {
        try {
          const action = editorInstance.getAction?.("editor.action.formatDocument");
          if (action?.isSupported?.()) await action.run();
        } catch {
          // Formatting is best-effort; the save still runs.
        }
      }
      onSaveRef.current?.();
    }, [editorInstance, activeDraft, sourceLocked]);

    // Collection Status
    const allResources = useDatabaseStore((state) => state.allLoadedResources);
    const collections = useDatabaseStore((state) => state.collections);
    const deleteResource = useDatabaseStore((state) => state.deleteResource);
    const moveResource = useDatabaseStore((state) => state.moveResource);
    const importFile = useDatabaseStore((state) => state.importFile);

    const currentResource = useMemo(
      () => allResources.find((r) => r.path === activeFileId),
      [allResources, activeFileId],
    );

    // Monaco listeners are registered once on mount, so keep the latest
    // callback in a ref. A captured closure would keep using the tab that was
    // open when the editor first mounted (for example `start-page`).
    const onSyncTexForwardRef = React.useRef(onSyncTexForward);
    onSyncTexForwardRef.current = onSyncTexForward;

    const handleEditorMount: OnMount = (editor, monaco) => {
      setSourceEditor(editor);

      // Listen for cursor changes
      editor.onDidChangeCursorPosition((e) => {
        if (onCursorChange) {
          onCursorChange(e.position.lineNumber, e.position.column);
        }
      });

      // Handle SyncTeX Forward Search (Ctrl + Click)
      editor.onMouseDown((e: any) => {
        if (e.event.ctrlKey && e.target.position) {
          const { lineNumber, column } = e.target.position;

          // Add visual feedback - use more visible inline style
          const decoration = editor.deltaDecorations(
            [],
            [
              {
                range: new monaco.Range(
                  lineNumber,
                  1,
                  lineNumber,
                  Number.MAX_VALUE,
                ),
                options: {
                  isWholeLine: true,
                  inlineClassName: "synctex-highlight-line",
                  linesDecorationsClassName: "synctex-glyph",
                  className: "synctex-highlight-line",
                },
              },
            ],
          );

          // Remove decoration after animation
          setTimeout(() => {
            editor.deltaDecorations(decoration, []);
          }, 1200);

          onSyncTexForwardRef.current?.(lineNumber, column);
        }
      });

      if (onMount) onMount(editor, monaco);
    };

    // Store monaco instance reference for LSP
    const [monacoInstance, setMonacoInstance] = React.useState<
      typeof Monaco | null
    >(null);

    // Settings parks both editors. Rebind Save without rebuilding either model.
    const saveShortcut = shortcuts?.["file.save"] || "Ctrl+S";
    React.useEffect(() => {
      if (!sourceEditor || !monacoInstance) return;
      const saveBinding = getMonacoKeyBinding(saveShortcut, monacoInstance);
      if (!saveBinding) return;
      const registration = sourceEditor.addAction({
        id: "datatex.saveSource",
        label: t("menu.file.save"),
        keybindings: [saveBinding],
        run: async () => {
          const { formatOnSave } = useSettingsStore.getState().settings.editorBehavior;
          if (formatOnSave && !sourceEditor.getOption(monacoInstance.editor.EditorOption.readOnly)) {
            try {
              const action = sourceEditor.getAction?.("editor.action.formatDocument");
              if (action?.isSupported?.()) await action.run();
            } catch {
              // Formatting is best-effort; the save still runs.
            }
          }
          onSaveRef.current?.();
        },
      });
      return () => registration.dispose();
    }, [sourceEditor, monacoInstance, saveShortcut, t]);

    // Wrap handleEditorMount to capture monaco
    const wrappedEditorMount: OnMount = (editor, monaco) => {
      markPerf("editor:create:end");
      if (EDITOR_HOST_ENABLED) markPerf("editor:host:create:end");
      notifyEditorMounted(editor);
      setMonacoInstance(monaco);
      handleEditorMount(editor, monaco);
    };

    React.useEffect(() => {
      if (!sourceEditor || !monacoInstance) return;
      const disposable = attachCitationDiagnostics(sourceEditor, monacoInstance);
      return () => disposable.dispose();
    }, [sourceEditor, monacoInstance]);

    // LaTeX-aware spelling diagnostics. Markers are owned per model so parked
    // editor tabs keep their results, and disabled spellcheck clears all of
    // them instead of leaving stale squiggles behind.
    React.useEffect(() => {
      if (!sourceEditor || !monacoInstance) return undefined;
      const owner = LATEX_SPELLCHECK_MARKER_OWNER;
      const clearModelMarkers = (model: Monaco.editor.ITextModel | null) => {
        if (model) monacoInstance.editor.setModelMarkers(model, owner, []);
      };
      const clearAllMarkers = () => {
        for (const model of monacoInstance.editor.getModels()) {
          monacoInstance.editor.setModelMarkers(model, owner, []);
        }
      };
      if (!spellCheckEnabled) {
        clearAllMarkers();
        resetSpellcheckStatus();
        return undefined;
      }

      let disposed = false;
      let timer: number | undefined;
      let runId = 0;

      const runSpellcheck = async () => {
        const model = sourceEditor.getModel();
        if (!model || disposed) return;
        const languageId = model.getLanguageId?.();
        if (languageId && languageId !== "my-latex" && languageId !== "latex") {
          clearModelMarkers(model);
          publishSpellcheckStatus({ isChecking: false, issueCount: 0 });
          return;
        }
        const source = model.getValue();
        if (!isSpellcheckableDocument(source)) {
          clearModelMarkers(model);
          publishSpellcheckStatus({ isChecking: false, issueCount: 0 });
          return;
        }
        const currentRunId = ++runId;
        const versionId = model.getVersionId();
        publishSpellcheckStatus({ isChecking: true });
        try {
          const issues = await checkLatexSpelling(source);
          if (disposed || currentRunId !== runId) return;
          const currentModel = sourceEditor.getModel();
          if (currentModel !== model) return;
          if (model.getVersionId() !== versionId) {
            schedule(0);
            return;
          }
          const markers = issues.map((issue) => {
            const start = model.getPositionAt(issue.start);
            const end = model.getPositionAt(issue.end);
            const suggestionText =
              issue.suggestions.length > 0
                ? t("statusBar.spellMarkerSuggestions", {
                    suggestions: issue.suggestions.join(", "),
                  })
                : t("statusBar.spellMarkerNoSuggestions");
            return {
              severity: monacoInstance.MarkerSeverity.Warning,
              message: `${t("statusBar.spellMarkerMessage", { word: issue.word })}\n${suggestionText}`,
              source: "DataTeX spell check",
              startLineNumber: start.lineNumber,
              startColumn: start.column,
              endLineNumber: end.lineNumber,
              endColumn: end.column,
            };
          });
          monacoInstance.editor.setModelMarkers(model, owner, markers);
          publishSpellcheckStatus({
            isChecking: false,
            issueCount: issues.length,
          });
        } catch (error) {
          if (disposed) return;
          console.warn("[DataTeX] Spell check failed:", error);
          clearModelMarkers(model);
          publishSpellcheckStatus({ isChecking: false, issueCount: 0 });
        }
      };

      const schedule = (delay = 350) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          void runSpellcheck();
        }, delay);
      };

      const modelDisposable = sourceEditor.onDidChangeModel?.(() => {
        const model = sourceEditor.getModel();
        clearModelMarkers(model);
        publishSpellcheckStatus({ isChecking: false, issueCount: 0 });
        schedule(0);
      });
      const contentDisposable = sourceEditor.onDidChangeModelContent?.(() =>
        schedule(),
      );
      schedule(250);

      return () => {
        disposed = true;
        window.clearTimeout(timer);
        modelDisposable?.dispose?.();
        contentDisposable?.dispose?.();
        clearAllMarkers();
        resetSpellcheckStatus();
      };
    }, [sourceEditor, monacoInstance, spellCheckEnabled, t]);

    const handleEditorHostBeforeMount: typeof handleMonacoBeforeMount = (
      monaco,
    ) => {
      if (EDITOR_HOST_ENABLED) markPerf("editor:host:create:start");
      handleMonacoBeforeMount(monaco);
    };

    const handleEditorHostChange = (value: string | undefined) => {
      if (activeFile?.type !== "editor" || sourceLocked) return;
      onContentChange(activeFile.id, value || "");
    };

    // One model per opened file. A host that never unmounts would keep them all
    // (the wrapper only disposes on unmount), so drop everything except the
    // current one, the placeholder and the models of open tabs.
    React.useEffect(() => {
      if (!monacoInstance || !isEditorTab) return;
      const models = monacoInstance.editor.getModels();
      if (models.length <= 3) return;
      const keep = new Set([
        editorHostPath,
        EDITOR_HOST_PLACEHOLDER_PATH,
        ...files.map((file) => file.id),
      ].map((path) => monacoInstance.Uri.parse(path).toString()));
      for (const model of models.slice(0, models.length - 3)) {
        if (model.uri.scheme !== SOLUTION_SCHEME && !model.isAttachedToEditor() &&
          !keep.has(model.uri.toString())) model.dispose();
      }
      markPerf("editor:models:count", {
        count: monacoInstance.editor.getModels().length,
      });
    }, [monacoInstance, editorHostPath, isEditorTab, files]);

    // --- LSP Integration Effect ---
    // This runs when lspClient becomes ready or editorInstance changes
    React.useEffect(() => {
      if (!sourceEditor || !monacoInstance || !lspClient) {
        return;
      }

      // Track if providers are already registered to avoid duplicates
      const disposables: Monaco.IDisposable[] = [];

      // Notify LSP that document is open
      const model = sourceEditor.getModel();
      const currentUri = model?.uri?.toString();
      if (currentUri && model && lspClient.isReady()) {
        lspClient.didOpen(currentUri, "latex", model.getValue());
      }

      // Register Completion Provider
      disposables.push(
        monacoInstance.languages.registerCompletionItemProvider("my-latex", {
          triggerCharacters: ["\\", "{", ",", "["],
          provideCompletionItems: async (
            model: Monaco.editor.ITextModel,
            position: Monaco.Position,
          ) => {
            if (!lspClient.isReady()) return { suggestions: [] };

            const uri = model.uri.toString();
            try {
              const items = await lspClient.completion(
                uri,
                position.lineNumber,
                position.column - 1,
              );

              return {
                suggestions: items.map((item) => ({
                  label: item.label,
                  kind:
                    (item.kind as number) ||
                    monacoInstance.languages.CompletionItemKind.Text,
                  detail: item.detail,
                  documentation:
                    typeof item.documentation === "string"
                      ? item.documentation
                      : item.documentation?.value,
                  insertText: item.insertText || item.label,
                  insertTextRules:
                    item.insertTextFormat === 2
                      ? monacoInstance.languages.CompletionItemInsertTextRule
                          .InsertAsSnippet
                      : undefined,
                  sortText: item.sortText,
                  filterText: item.filterText,
                  range: undefined as any,
                })),
              };
            } catch (e) {
              console.warn("LSP completion error:", e);
              return { suggestions: [] };
            }
          },
        }),
      );

      // Register Hover Provider
      disposables.push(
        monacoInstance.languages.registerHoverProvider("my-latex", {
          provideHover: async (
            model: Monaco.editor.ITextModel,
            position: Monaco.Position,
          ) => {
            if (!lspClient.isReady()) return null;

            const uri = model.uri.toString();
            try {
              const hover = await lspClient.hover(
                uri,
                position.lineNumber,
                position.column - 1,
              );

              if (!hover) return null;

              let contents: string;
              if (typeof hover.contents === "string") {
                contents = hover.contents;
              } else if (Array.isArray(hover.contents)) {
                contents = hover.contents.map((c) => c.value).join("\n\n");
              } else {
                contents = hover.contents.value;
              }

              return {
                contents: [{ value: contents }],
              };
            } catch (e) {
              console.warn("LSP hover error:", e);
              return null;
            }
          },
        }),
      );

      // Register Definition Provider
      disposables.push(
        monacoInstance.languages.registerDefinitionProvider("my-latex", {
          provideDefinition: async (
            model: Monaco.editor.ITextModel,
            position: Monaco.Position,
          ) => {
            if (!lspClient.isReady()) return null;

            const uri = model.uri.toString();
            try {
              const location = await lspClient.definition(
                uri,
                position.lineNumber,
                position.column - 1,
              );

              if (!location) return null;

              return {
                uri: monacoInstance.Uri.parse(location.uri),
                range: new monacoInstance.Range(
                  location.range.start.line + 1,
                  location.range.start.character + 1,
                  location.range.end.line + 1,
                  location.range.end.character + 1,
                ),
              };
            } catch (e) {
              console.warn("LSP definition error:", e);
              return null;
            }
          },
        }),
      );

      // Listen for content changes and notify LSP
      // Listen for content changes and notify LSP
      const changeDisposable = sourceEditor.onDidChangeModelContent(
        (e: Monaco.editor.IModelContentChangedEvent) => {
          if (!lspClient.isReady()) return;
          const currentModel = sourceEditor.getModel();
          if (currentModel) {
            lspClient.didChange(currentModel.uri.toString(), e.changes);
          }
        },
      );
      disposables.push(changeDisposable);

      // Cleanup on unmount or dependency change
      return () => {
        disposables.forEach((d) => d.dispose());
      };
    }, [sourceEditor, monacoInstance, lspClient]);

    // Update editor options when settings change
    React.useEffect(() => {
      if (sourceEditor && editorSettings) {
        sourceEditor.updateOptions({
          fontSize: editorSettings.fontSize,
          fontFamily: editorSettings.fontFamily,
          wordWrap: editorSettings.wordWrap,
          minimap: { enabled: editorSettings.minimap, scale: 2 },
          lineNumbers: editorSettings.lineNumbers,
          tabSize: editorBehavior.tabSize,
          insertSpaces: editorBehavior.insertSpaces,
          autoClosingBrackets: editorBehavior.autoCloseBrackets
            ? "always"
            : "never",
          quickSuggestions: editorBehavior.quickSuggestions,
          suggestOnTriggerCharacters: editorBehavior.suggestOnTrigger,
          scrollBeyondLastLine: editorBehavior.scrollBeyondLastLine,
          cursorStyle: editorBehavior.cursorStyle,
          cursorBlinking: editorBehavior.cursorBlinking,
          fontLigatures: accessibility.fontLigatures,
          letterSpacing: accessibility.letterSpacing,
          lineHeight: Math.round(
            editorSettings.fontSize * (accessibility.lineHeight || 1.5),
          ),
          renderWhitespace: accessibility.renderWhitespace,
          smoothScrolling: accessibility.smoothScrolling,
        });
        // Theme is set globally in App.tsx via monaco.editor.setTheme
      }
    }, [sourceEditor, editorSettings, editorBehavior, accessibility]);

    // Monaco renders text on a canvas and its hidden textarea is not a
    // reliable browser spellcheck target. The previous spellcheck toggle only
    // set an attribute on that textarea without visible results, so it was
    // removed until a real LaTeX-aware checker is available.

    const handleCloseOthers = useCallback(
      (currentId: string) => {
        const idsToClose = files
          .filter((f) => f.id !== currentId && f.type !== "start-page")
          .map((f) => f.id);

        if (onCloseFiles && idsToClose.length > 0) {
          onCloseFiles(idsToClose);
        } else {
          // Fallback if onCloseFiles is not provided, though race condition exists
          idsToClose.forEach((id) => onFileClose(id));
        }
      },
      [files, onCloseFiles, onFileClose],
    );

    const handleCloseRight = useCallback(
      (currentId: string) => {
        const index = files.findIndex((f) => f.id === currentId);
        if (index !== -1) {
          const idsToClose = files
            .slice(index + 1)
            .filter((f) => f.type !== "start-page")
            .map((f) => f.id);

          if (onCloseFiles && idsToClose.length > 0) {
            onCloseFiles(idsToClose);
          } else {
            idsToClose.forEach((id) => onFileClose(id));
          }
        }
      },
      [files, onCloseFiles, onFileClose],
    );

    const handleCopyPath = useCallback((path: string) => {
      navigator.clipboard.writeText(path);
    }, []);

    // DnD Drop Zone for Editor
    const { setNodeRef, isOver } = useDroppable({
      id: "editor-zone",
    });

    const editorOptions = useMemo(
      () => ({
        minimap: { enabled: editorSettings?.minimap ?? true, scale: 2 },
        fontSize: editorSettings?.fontSize ?? 14,
        fontFamily: editorSettings?.fontFamily ?? "Consolas, monospace",
        scrollBeyondLastLine: editorBehavior.scrollBeyondLastLine,
        automaticLayout: true,
        wordWrap: editorSettings?.wordWrap ?? "on",
        lineNumbers: editorSettings?.lineNumbers ?? "on",
        tabSize: editorBehavior.tabSize,
        insertSpaces: editorBehavior.insertSpaces,
        autoClosingBrackets: editorBehavior.autoCloseBrackets
          ? ("always" as const)
          : ("never" as const),
        quickSuggestions: editorBehavior.quickSuggestions,
        suggestOnTriggerCharacters: editorBehavior.suggestOnTrigger,
        cursorStyle: editorBehavior.cursorStyle,
        cursorBlinking: editorBehavior.cursorBlinking,
        fontLigatures: accessibility.fontLigatures,
        letterSpacing: accessibility.letterSpacing,
        lineHeight: Math.round(
          (editorSettings?.fontSize ?? 14) * (accessibility.lineHeight || 1.5),
        ),
        renderWhitespace: accessibility.renderWhitespace,
        smoothScrolling: accessibility.smoothScrolling,
        matchBrackets: "always" as const,
        bracketPairColorization: {
          enabled: true,
          independentColorPoolPerBracketType: true,
        },
        guides: {
          bracketPairs: true,
          bracketPairsHorizontal: "active" as const,
          highlightActiveBracketPair: true,
        },
        // Empty in normal builds; the perf harness can pick a variant at build
        // time to attribute `editor.create` cost to individual options.
        ...perfEditorOptionOverrides(),
      }),
      [editorSettings, editorBehavior, accessibility],
    );

    const paired = Boolean(activeFile?.solutionMode);
    const sourceOptions = useMemo(() => ({
      ...editorOptions,
      readOnly: sourceLocked,
      readOnlyMessage: { value: t("solution.locked") },
      ariaLabel: paired ? t("workspace.pair.source") : t("workspace.single.source"),
    }), [editorOptions, sourceLocked, paired, t]);

    // Shared by the persistent host (park) and the A/B cold path (slot).
    // The React wrapper calls setValue for read-only value updates, wiping undo.
    // Seed new locked models without replacing existing ones on tab switches.
    const editorView = (
      <MonacoEditor
        path={editorHostPath}
        height="100%"
        defaultLanguage="my-latex"
        beforeMount={handleEditorHostBeforeMount}
        theme={editorSettings?.theme ?? "data-tex-dark"}
        defaultValue={sourceLocked ? editorHostValue : undefined}
        value={sourceLocked ? undefined : editorHostValue}
        onMount={wrappedEditorMount}
        onChange={handleEditorHostChange}
        options={sourceOptions}
      />
    );

    const handleCompileClick = () => {
      if (onCompile) {
        onCompile(selectedEngine);
      }
    };

    // Importing a file that already lives in the target collection is a refused
    // action, not a crash: say so instead of closing the menu silently.
    const showCollectionActionError = useCallback(
      (titleKey: string, error: unknown) => {
        notifications.show({
          title: t(titleKey),
          message: t("database.importFailed", {
            message:
              error instanceof Error ? error.message : String(error),
          }),
          color: "orange",
        });
      },
      [t],
    );

    const handleAddToCollection = useCallback(
      async (collectionName: string) => {
        try {
          await importFile(activeFileId, collectionName);
          notifications.show({
            title: t("documentActions.importSuccess"),
            message: t("documentActions.importSuccessMessage", {
              collection: collectionName,
            }),
            color: "green",
          });
        } catch (error) {
          showCollectionActionError("documentActions.importBlocked", error);
        }
      },
      [importFile, activeFileId, showCollectionActionError, t],
    );

    const handleCopyToCollection = useCallback(
      async (collectionName: string) => {
        try {
          await importFile(activeFileId, collectionName);
          notifications.show({
            title: t("documentActions.copySuccess"),
            message: t("documentActions.copySuccessMessage", {
              collection: collectionName,
            }),
            color: "green",
          });
        } catch (error) {
          showCollectionActionError("documentActions.importBlocked", error);
        }
      },
      [importFile, activeFileId, showCollectionActionError, t],
    );

    const handleMoveToCollection = useCallback(
      async (collectionName: string) => {
        if (!currentResource) return;
        try {
          await moveResource(currentResource.id, collectionName);
          notifications.show({
            title: t("documentActions.moveSuccess"),
            message: t("documentActions.moveSuccessMessage", {
              collection: collectionName,
            }),
            color: "green",
          });
        } catch (error) {
          notifications.show({
            title: t("documentActions.moveFailed"),
            message: error instanceof Error ? error.message : String(error),
            color: "orange",
          });
        }
      },
      [moveResource, currentResource, t],
    );

    const handleCopy = async () => {
      if (!editorInstance) return;
      const selection = editorInstance.getSelection();
      const model = editorInstance.getModel();

      if (selection && model && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        if (text) {
          try {
            await writeText(text);
          } catch (error) {
            console.error("Failed to copy to clipboard:", error);
          }
        }
      }
    };

    const handleCut = async () => {
      if (!editorInstance) return;
      const selection = editorInstance.getSelection();
      const model = editorInstance.getModel();

      if (selection && model && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        if (text) {
          try {
            await writeText(text);
            editorInstance.executeEdits("toolbar", [
              {
                range: selection,
                text: "",
                forceMoveMarkers: true,
              },
            ]);
          } catch (error) {
            console.error("Failed to cut to clipboard:", error);
          }
        }
      }
    };

    const handlePaste = async () => {
      if (!editorInstance) return;
      const model = editorInstance.getModel();
      if (!model) return;

      try {
        const text = await readText();
        if (text) {
          const selection = editorInstance.getSelection();
          if (selection) {
            editorInstance.executeEdits("toolbar", [
              {
                range: selection,
                text: text,
                forceMoveMarkers: true,
              },
            ]);
            // Move cursor to end of pasted text
            const lines = text.split("\n");
            const lastLine = lines[lines.length - 1];
            const newPosition = {
              lineNumber: selection.startLineNumber + lines.length - 1,
              column:
                lines.length === 1
                  ? selection.startColumn + lastLine.length
                  : lastLine.length + 1,
            };
            editorInstance.setPosition(newPosition);
          }
        }
      } catch (e) {
        console.error("Failed to read from clipboard:", e);
      }
    };

    const handleUndo = () => {
      editorInstance?.focus();
      editorInstance?.trigger("toolbar", "undo");
    };
    const handleRedo = () => {
      editorInstance?.focus();
      editorInstance?.trigger("toolbar", "redo");
    };
    const handleFind = () => {
      editorInstance?.focus();
      editorInstance?.trigger("toolbar", "actions.find");
    };

    const handleInsertImage = useCallback(async () => {
      if (!editorInstance) return;
      try {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selectedPath = await open({
          multiple: false,
          title: "Select Image",
          filters: [
            {
              name: "Images",
              extensions: ["png", "jpg", "jpeg", "gif", "pdf", "eps", "svg"],
            },
          ],
        });

        if (selectedPath && typeof selectedPath === "string") {
          const imageCode = `\\begin{figure}[h]
    \\centering
    \\includegraphics[width=0.8\\textwidth]{${selectedPath}}
    \\caption{Caption here}
    \\label{fig:label}
\\end{figure}`;

          const selection = editorInstance.getSelection();
          if (selection) {
            editorInstance.executeEdits("toolbar", [
              {
                range: selection,
                text: imageCode,
                forceMoveMarkers: true,
              },
            ]);
          }
          editorInstance.focus();
        }
      } catch (e) {
        console.error("Failed to open image dialog:", e);
      }
    }, [editorInstance]);

    const handleOpenFile = useCallback(async () => {
      try {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selectedPath = await open({
          multiple: false,
          title: "Open File",
          filters: [
            {
              name: "TeX Files",
              extensions: ["tex", "sty", "cls", "bib", "dtx", "ins"],
            },
            {
              name: "All Files",
              extensions: ["*"],
            },
          ],
        });

        if (selectedPath && typeof selectedPath === "string" && onOpenFile) {
          onOpenFile(selectedPath);
        }
      } catch (e) {
        console.error("Failed to open file dialog:", e);
      }
    }, [onOpenFile]);

    // --- Tab Navigation Logic ---
    const scrollRef = React.useRef<HTMLDivElement>(null);

    const handleSelectPrevious = () => {
      const currentIndex = files.findIndex((f) => f.id === activeFileId);
      if (currentIndex > 0) {
        onFileSelect(files[currentIndex - 1].id);
        // Ensure the new active tab is visible
        // Scroll logic could be added here if needed, but for now we just select
      }
    };

    const handleSelectNext = () => {
      const currentIndex = files.findIndex((f) => f.id === activeFileId);
      if (currentIndex < files.length - 1) {
        onFileSelect(files[currentIndex + 1].id);
      }
    };

    // Auto-scroll to active tab when it changes
    React.useEffect(() => {
      if (activeFileId && scrollRef.current) {
        // Check if we need to scroll to show the active tab
        // This requires refs to individual tabs which we don't haven't easily accessible here
        // For now, simpler approach is fine or we can rely on manual scrolling
      }
    }, [activeFileId]);

    return (
      <Stack gap={0} h="100%" w="100%" style={{ overflow: "hidden" }}>
        {/* Tabs Bar */}
        <Box
          bg="var(--mantine-color-default)"
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
            display: "flex",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          {/* Previous Tab */}
          <ActionIcon
            variant="subtle"
            color="var(--app-text-muted)"
            size="sm"
            radius={0}
            style={{
              borderRight: "1px solid var(--mantine-color-default-border)",
            }}
            onClick={handleSelectPrevious}
            disabled={files.findIndex((f) => f.id === activeFileId) <= 0}
          >
            <FontAwesomeIcon
              icon={faAngleLeft}
              style={{ width: 14, height: 14 }}
            />
          </ActionIcon>

          <ScrollArea
            viewportRef={scrollRef}
            type="hover"
            scrollbarSize={6}
            style={{ flex: 1, whiteSpace: "nowrap" }}
            styles={{ viewport: { overflowX: "scroll", overflowY: "hidden" } }}
          >
            <Group
              gap={1}
              pt={4}
              px={4}
              wrap="nowrap"
              style={{ minWidth: "max-content" }}
            >
              {files.map((file) => (
                <Box key={file.id} style={{ flexShrink: 0 }}>
                  <TabItem
                    file={file}
                    activeFileId={activeFileId}
                    onSelect={onFileSelect}
                    onClose={onFileClose}
                    onCloseOthers={handleCloseOthers}
                    onCloseRight={handleCloseRight}
                    onCopyPath={handleCopyPath}
                  />
                </Box>
              ))}
            </Group>
          </ScrollArea>

          {/* Next Tab */}
          <ActionIcon
            variant="subtle"
            color="var(--app-text-muted)"
            size="sm"
            radius={0}
            style={{
              borderLeft: "1px solid var(--mantine-color-default-border)",
            }}
            onClick={handleSelectNext}
            disabled={
              files.findIndex((f) => f.id === activeFileId) >= files.length - 1
            }
          >
            <FontAwesomeIcon
              icon={faAngleRight}
              style={{ width: 14, height: 14 }}
            />
          </ActionIcon>

          {/* Tab Dropdown */}
          <Menu shadow="md" width={250} position="bottom-end">
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="sm"
                radius={0}
                style={{
                  borderLeft: "1px solid var(--mantine-color-default-border)",
                }}
              >
                <FontAwesomeIcon
                  icon={faChevronDown}
                  style={{ width: 12, height: 12 }}
                />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Open Tabs</Menu.Label>
              <ScrollArea.Autosize mah={300}>
                {files.map((f) => (
                  <Menu.Item
                    key={f.id}
                    leftSection={getFileIcon(f.title, f.type)}
                    onClick={() => onFileSelect(f.id)}
                    bg={
                      f.id === activeFileId
                        ? "var(--mantine-color-default-hover)"
                        : undefined
                    }
                  >
                    <Text size="xs" truncate>
                      {f.title}
                    </Text>
                  </Menu.Item>
                ))}
              </ScrollArea.Autosize>
            </Menu.Dropdown>
          </Menu>
        </Box>

                  {/* Document bar: permanent home for document-level actions */}
          {activeFile?.type !== "start-page" && (
            <Stack gap={0} style={{ flexShrink: 0, minWidth: 0 }}>
              <Group
                h={36}
                px="md"
                bg="var(--mantine-color-body)"
                justify="space-between"
                wrap="nowrap"
                gap={8}
                style={{
                  borderBottom: "1px solid var(--mantine-color-default-border)",
                  minWidth: 0,
                }}
              >
                <Group
                  gap={4}
                  wrap="nowrap"
                  style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden" }}
                >
                  {currentResource?.collection && (
                    <>
                      <FontAwesomeIcon
                        icon={faDatabase}
                        style={{
                          width: 11,
                          height: 11,
                          color: "var(--mantine-color-dimmed)",
                        }}
                      />
                      <Text size="xs" c="dimmed" truncate>
                        {currentResource.collection}
                      </Text>
                      <FontAwesomeIcon
                        icon={faChevronRight}
                        style={{ width: 12, height: 12, color: "gray" }}
                      />
                    </>
                  )}
                  {activeFile && (
                    <Text size="xs" c="var(--app-text)" truncate>
                      {activeFile.title}
                    </Text>
                  )}
                </Group>

                {layoutSelector}
                {activeFile?.type === "editor" && isTexFile && (
                  <DocumentActions
                    solution={compilingSolution}
                    isTexFile={isTexFile}
                    isCompiling={isCompiling}
                    selectedEngine={selectedEngine}
                    onCompile={handleCompileClick}
                    onStopCompile={onStopCompile}
                    onSelectEngine={handleSelectEngine}
                    collection={currentResource?.collection}
                    collections={collections}
                    onAddToCollection={handleAddToCollection}
                    onRemoveFromCollection={() =>
                      deleteResource(currentResource!.id)
                    }
                    onMoveToCollection={handleMoveToCollection}
                    onCopyToCollection={handleCopyToCollection}
                    showPdf={showPdf}
                    onTogglePdf={onTogglePdf}
                  />
                )}
              </Group>

              {/* Text tools only: clipboard, search, insert and view toggles */}
              {activeFile?.type === "editor" && isTexFile && toolsVisible && (
                  <Group
                    role="group"
                    aria-label={t("editorActionBar.toolbarLabel")}
                    h={32}
                    px="md"
                    bg="var(--mantine-color-body)"
                    gap={4}
                    wrap="nowrap"
                    style={{
                      borderBottom:
                        "1px solid var(--mantine-color-default-border)",
                      minWidth: 0,
                      overflowX: "auto",
                      overflowY: "hidden",
                      flexShrink: 0,
                    }}
                  >
                {/* New File Split Button */}
                <Menu shadow="md" width={180}>
                  <Menu.Target>
                    <Tooltip label={t("menu.file.newFile")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        aria-label={t("menu.file.newFile")}
                        aria-haspopup="menu"
                      >
                        <FontAwesomeIcon
                          icon={faFileCirclePlus}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                  </Menu.Target>
                  <Menu.Dropdown bg="var(--mantine-color-default)">
                    <Menu.Item onClick={onCreateEmpty}>
                      {t("database.actions.emptyFile")}
                    </Menu.Item>
                    <Menu.Item onClick={() => onOpenTemplateModal?.()}>
                      {t("database.actions.fromTemplate")}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>

                {/* Open File Button */}
                <Tooltip label={t("menu.file.openFile")}>
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={handleOpenFile}
                    aria-label={t("menu.file.openFile")}
                  >
                    <FontAwesomeIcon
                      icon={faFolderOpen}
                      style={{ width: 14, height: 14 }}
                    />
                  </ActionIcon>
                </Tooltip>

                <Box bg="var(--mantine-color-dimmed)" h="16px" w="1px" />

                {/* Editor Toolbars Toggles */}
                {activeFile?.type === "editor" && isTexFile && (
                  <>
                    <Tooltip label={t("editorActionBar.saveTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleSaveClick}
                        aria-label={t("editorActionBar.saveAria")}
                      >
                        <FontAwesomeIcon
                          icon={faSave}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Box
                      bg="var(--mantine-color-dimmed)"
                      h="16px"
                      w="1px"
                    ></Box>
                    <Tooltip label={t("editorActionBar.copyTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleCopy}
                        aria-label={t("editorActionBar.copyAria")}
                      >
                        <FontAwesomeIcon
                          icon={faCopy}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("editorActionBar.cutTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleCut}
                        aria-label={t("editorActionBar.cutAria")}
                      >
                        <FontAwesomeIcon
                          icon={faCut}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("editorActionBar.pasteTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handlePaste}
                        aria-label={t("editorActionBar.pasteAria")}
                      >
                        <FontAwesomeIcon
                          icon={faPaste}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("editorActionBar.undoTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleUndo}
                        aria-label={t("editorActionBar.undoAria")}
                      >
                        <FontAwesomeIcon
                          icon={faUndo}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("editorActionBar.redoTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleRedo}
                        aria-label={t("editorActionBar.redoAria")}
                      >
                        <FontAwesomeIcon
                          icon={faRedo}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("editorActionBar.findTooltip")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleFind}
                        aria-label={t("editorActionBar.findAria")}
                      >
                        <FontAwesomeIcon
                          icon={faSearch}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>

                    {/* Insert Image Button */}
                    <Tooltip label={t("editorActionBar.insertImage")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleInsertImage}
                        aria-label={t("editorActionBar.insertImage")}
                      >
                        <FontAwesomeIcon
                          icon={faImage}
                          style={{ width: 14, height: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>

                    <Tooltip
                      label={
                        showTopEditorToolbar
                          ? t("editorActionBar.hideEditorToolbar")
                          : t("editorActionBar.showEditorToolbar")
                      }
                    >
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleToggleTopToolbar}
                        aria-label={
                          showTopEditorToolbar
                            ? t("editorActionBar.hideEditorToolbar")
                            : t("editorActionBar.showEditorToolbar")
                        }
                      >
                        <IconLayoutBottombarCollapseFilled
                          style={{ transform: "rotate(180deg)" }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip
                      label={
                        showLeftMathToolbar
                          ? t("editorActionBar.hideMathSidebar")
                          : t("editorActionBar.showMathSidebar")
                      }
                    >
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={handleToggleMathToolbar}
                        aria-label={
                          showLeftMathToolbar
                            ? t("editorActionBar.hideMathSidebar")
                            : t("editorActionBar.showMathSidebar")
                        }
                      >
                        <IconLayoutSidebarLeftCollapseFilled />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip
                      label={
                        showSymbolPanel
                          ? t("editorActionBar.hideSymbols", {
                              defaultValue: "Hide symbols",
                            })
                          : t("editorActionBar.showSymbols", {
                              defaultValue: "Show symbols",
                            })
                      }
                    >
                      <ActionIcon
                        size="sm"
                        variant={showSymbolPanel ? "light" : "subtle"}
                        color={showSymbolPanel ? "blue" : "gray.5"}
                        onClick={handleToggleSymbolPanel}
                        aria-label={
                          showSymbolPanel
                            ? t("editorActionBar.hideSymbols", {
                                defaultValue: "Hide symbols",
                              })
                            : t("editorActionBar.showSymbols", {
                                defaultValue: "Show symbols",
                              })
                        }
                        aria-pressed={showSymbolPanel}
                      >
                        <IconMathFunction style={{ width: 16, height: 16 }} />
                      </ActionIcon>
                    </Tooltip>
                  </>
                )}
                </Group>
              )}
            {activeFile?.type === "editor" &&
              isTexFile &&
              editorInstance &&
              toolsVisible && showTopEditorToolbar && <EditorToolbar editor={editorInstance} />}
          </Stack>
        )}

        {/* Main Content */}
        <Box
          ref={setNodeRef}
          style={{
            flex: 1,
            position: "relative",
            minWidth: 0,
            height: "100%",
            overflow: "hidden",
            border: isOver
              ? "2px dashed var(--mantine-primary-color-filled)"
              : "none",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <React.Suspense
            fallback={
              <Box
                h="100%"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text size="sm" c="dimmed">
                  Loading editor…
                </Text>
              </Box>
            }
          >
            {activeFile?.type === "editor" ? (
            <>
              <Box
                style={{
                  flex: 1,
                  minHeight: 0,
                  width: "100%",
                  display: "flex",
                  flexDirection: "row",
                  overflow: "hidden",
                }}
              >
                {toolsVisible && isTexFile && editorInstance && showLeftMathToolbar && (
                  <LeftMathToolbar editor={editorInstance} />
                )}
                {/* The persistent host is moved into this slot; the slot only
                    reserves the space. The A/B build renders the cold path. */}
                {(editorTarget === undefined || !EDITOR_HOST_ENABLED) && (
                  <Box
                    ref={setInlineSlot}
                    style={{ flex: 1, minWidth: 0, height: "100%", position: "relative" }}
                  >
                    {!EDITOR_HOST_ENABLED && editorView}
                  </Box>
                )}
                {workspace}
                {toolsVisible && isTexFile && showSymbolPanel && (
                  <SymbolPanel
                    activeCategory={symbolCategory}
                    onSelectCategory={handleSelectSymbolCategory}
                    onInsert={handleInsertSymbol}
                    onClose={handleCloseSymbolPanel}
                  />
                )}
              </Box>
              {showLogPanel && (
                <Box
                  h={220}
                  style={{
                    flexShrink: 0,
                    minHeight: 160,
                    borderTop: "1px solid var(--mantine-color-default-border)",
                  }}
                >
                  <LogPanel
                    entries={logEntries || []}
                    onClose={onCloseLogPanel || (() => {})}
                    onJump={onJumpToLine || (() => {})}
                  />
                </Box>
              )}
            </>
          ) : activeFile?.type === "table" ? (
            <TableDataView
              tableName={activeFile.tableName || ""}
              onOpenFile={onOpenFileFromTable}
            />
          ) : activeFile?.type === "start-page" ? (
            <StartPage
              onCreateEmpty={onCreateEmpty}
              onOpenPreambleLibrary={onOpenPreambleLibrary ?? (() => {})}
              onOpenFile={onOpenFileDialog}
              recentProjects={recentProjects}
              onOpenRecent={onOpenRecent!}
              onOpenDatabase={onOpenDatabase!}
              onCreateDatabase={onCreateDatabase}
              onOpenFolderAsDatabase={onOpenFolderAsDatabase}
              onOpenTool={onOpenTool}
              onOpenTemplateModal={onOpenTemplateModal!}
            />
          ) : activeFile?.type === "git-view" && activeFile.gitData ? (
            <GitFileViewer
              key={activeFile.id}
              data={activeFile.gitData}
              onOpenFile={onOpenFile}
            />
          ) : activeFile?.type === "diff-view" && activeFile.diffData ? (
            <AIReviewTab
              original={activeFile.diffData.original}
              modified={activeFile.diffData.modified}
              path={activeFile.diffData.originalPath}
              tabId={activeFile.id}
            />
          ) : (
            <Box
              h="100%"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <FontAwesomeIcon
                icon={faCode}
                style={{ width: 48, height: 48, color: "var(--mantine-color-dimmed)" }}
              />
              <Text c="dimmed" mt="md">
                Select a file
              </Text>
            </Box>
            )}
          </React.Suspense>
        </Box>

        {EDITOR_HOST_ENABLED && editorHostReady && (
          <WorkspacePane target={editorSlot} prewarm>
            <React.Suspense fallback={null}>{editorView}</React.Suspense>
          </WorkspacePane>
        )}
        {monacoInstance && onSolutionSession && (
          <WorkspacePane target={solutionTarget ?? null} prewarm={paired}>
            <SolutionEditor
              monaco={monacoInstance}
              sourceId={activeFile?.solutionMode && solutions?.current ? activeFile.id : undefined}
              file={solutions?.current}
              busy={solutions?.busy}
              persist={solutions?.save}
              onDirty={onSolutionDirty}
              options={editorOptions}
              files={files}
              saveShortcut={saveShortcut}
              onSession={onSolutionSession}
              onManualSave={onSolutionSave}
            />
          </WorkspacePane>
        )}
      </Stack>
    );
  },
);
