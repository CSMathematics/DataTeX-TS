import {
  lazy,
  Suspense,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import {
  AppShell,
  Box,
  Group,
  MantineProvider,
  Text,
  Modal,
} from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { debounce, throttle } from "lodash";
import {
  DndContext,
  DragEndEvent,
  useSensor,
  useSensors,
  PointerSensor,
} from "@dnd-kit/core";

// --- Custom Theme ---
import { getEffectiveTheme } from "./themes/ui-themes";

// --- Layout Components ---
import {
  HeaderContent,
  type HeaderWorkspaceLayoutMenu,
} from "./components/layout/Header";
import {
  Sidebar,
  SidebarSection,
  ViewType,
  FileSystemNode,
} from "./components/layout/Sidebar";
import { EditorArea, EDITOR_HOST_ENABLED } from "./components/layout/EditorArea";
import type { StartPageTool } from "./components/layout/StartPage";
import { EditorDatabaseLayout } from "./components/layout/EditorDatabaseLayout";
import { WorkspacePane } from "./components/workspace/WorkspacePane";
import { useWorkspaceLayout } from "./components/workspace/useWorkspaceLayout";
import { WorkspaceLayout } from "./components/workspace/WorkspaceLayout";
import { LayoutSelector } from "./components/workspace/LayoutSelector";
import { validLayout } from "./components/workspace/layoutPresets";
import { DraftActions, SolutionToggle, SourceLock } from "./components/workspace/SolutionControls";
import { SolutionMenu } from "./components/workspace/SolutionMenu";
import { useSolutionLibrary, type SolutionDetails } from "./components/workspace/useSolutionLibrary";
import { useSolutionNavigation } from "./components/workspace/useSolutionNavigation";
import type { SolutionSession } from "./components/workspace/SolutionEditor";
import { PackageStudioWorkspace } from "./components/packages/PackageStudioEntries";
import type { StudioHost, StudioSession } from "./components/packages/studioDocument";
import { executeStudioEdits } from "./services/studioEditor";
import { markPerf } from "./services/perfMarks";
import { registerAppCommands } from "./services/appCommandRegistry";
import { useWizardPrefillStore } from "./stores/wizardPrefillStore";
import { StatusBar } from "./components/layout/StatusBar";

// --- UI Components ---
import { ResizerHandle } from "./components/ui/ResizerHandle";

// --- Wizards ---
import { WizardWrapper } from "./components/wizards/WizardWrapper";
import { TemplateLibraryModal } from "./components/templates/TemplateLibraryModal";
import {
  applyTemplateFields,
  type Template,
  type TemplateFieldValues,
  type TemplateLanguage,
} from "./services/templateService";
import type { DtexFile, DtexDatabaseInfo } from "./types/dtex";
import { useDtexAutoSave } from "./hooks/useDtexAutoSave";
import { DtexService } from "./services/dtexService";
import {
  applyPackageTextEdits,
  planApplyBuilderConfiguration,
  planMovePackage,
  planRemovePackage,
  stringIndexToUtf8ByteOffset,
  type BuilderConfigurationDraft,
  type PackageDiagnostic,
  type PackageEditPlan,
  type PackageStudioHostFileActionResult,
  type PackageStudioHostSaveAsPickRequest,
  type PackageStudioHostSaveAsPickResult,
  type PackageStudioHostSaveAsRequest,
  type PackageStudioHostSaveRequest,
  type PackageStudioHostSvgExportRequest,
  type PackageStudioEditReview,
  type PackageStudioSourceFocus,
} from "./services/packageStudioService";

import {
  applyLatexSyntaxThemeOverrides,
  configureLatexMonaco,
} from "./services/latexMonaco";
import { useSettings } from "./hooks/useSettings";
import { useRecentProjects } from "./hooks/useRecentProjects";
import { solutionCompileOnSave, useSettingsStore } from "./stores/settingsStore";
import { useTagStore } from "./stores/tagStore";
import { useBibliographyWorkspaceStore } from "./stores/bibliographyWorkspaceStore";
import { resetKindFilterPreference } from "./config/columnConfig";
import { getShortcutFromEvent } from "./utils/ShortcutUtils";
import i18n from "./i18n";
import { basketDestination, draftDestination } from "./services/basketEditor";

import { TexlabLspClient } from "./services/lspClient";
import {
  useTabsStore,
  useActiveTab,
  useIsTexFile,
} from "./stores/useTabsStore";

import { useProjectStore } from "./stores/projectStore";
import { useDatabaseStore } from "./stores/databaseStore";
import { creatorEnabled } from "./features/creator/availability";
import type { CreatorRequest, OpenCreator, DraftGuard } from "./features/creator/DraftHost";
import {
  useInsertBasketStore,
  type InsertBasketItem,
} from "./stores/insertBasketStore";
import { useFavoriteResourceStore } from "./stores/favoriteResourceStore";
import { useTypedMetadataStore } from "./stores/typedMetadataStore";
import { useAppPanelResize } from "./hooks/useAppPanelResize";
import { useProjectFiles } from "./hooks/useProjectFiles";
import { useCompilation } from "./hooks/useCompilation";
import { useSolutionCompilation } from "./hooks/useSolutionCompilation";
import { useSolutionPdf } from "./hooks/useSolutionPdf";
import { resolveLatexEngine } from "./data/preambles";
import { usePdfState } from "./hooks/usePdfState";
import { useCursorStore } from "./stores/cursorStore";
import { loadLocalMonaco, preloadLocalMonaco } from "./services/monacoLoader";
import { prewarmPdfium } from "./services/pdfiumPrewarm";

const PreambleLibraryWorkspace = lazy(() =>
  Promise.all([
    import("./components/preambles/PreambleLibraryWorkspace"),
    loadLocalMonaco(),
  ]).then(([module]) => ({
    default: module.PreambleLibraryWorkspace,
  })),
);
const TagStudioWorkspace = lazy(() =>
  import("./components/tags/TagStudioWorkspace").then((module) => ({
    default: module.TagStudioWorkspace,
  })),
);
const UnifiedTableWizard = lazy(() =>
  import("./components/wizards/UnifiedTableWizard").then((module) => ({
    default: module.UnifiedTableWizard,
  })),
);
const TikzPgfPlotsWizard = lazy(() =>
  Promise.all([
    import("./components/wizards/TikzPgfPlotsWizard"),
    loadLocalMonaco(),
  ]).then(([module]) => ({
    default: module.TikzPgfPlotsWizard,
  })),
);
const FancyhdrWizard = lazy(() =>
  import("./components/wizards/FancyhdrWizard").then((module) => ({
    default: module.FancyhdrWizard,
  })),
);
const PstricksWizard = lazy(() =>
  import("./components/wizards/PstricksWizard").then((module) => ({
    default: module.PstricksWizard,
  })),
);
const MathWizard = lazy(() =>
  import("./components/wizards/MathWizard").then((module) => ({
    default: module.MathWizard,
  })),
);
const GraphicxWizard = lazy(() =>
  import("./components/wizards/GraphicxWizard").then((module) => ({
    default: module.GraphicxWizard,
  })),
);
const SettingsPanel = lazy(() =>
  import("./components/settings/SettingsPanel").then((module) => ({
    default: module.SettingsPanel,
  })),
);
const DraftHost = lazy(() => import("./features/creator/DraftHost"));
const DatabaseView = lazy(() =>
  import("./components/database/DatabaseView").then((module) => ({
    default: module.DatabaseView,
  })),
);
const BibliographyWorkspace = lazy(() =>
  import("./components/bibliography/BibliographyWorkspace").then((module) => ({
    default: module.BibliographyWorkspace,
  })),
);
const ResourceInspector = lazy(() =>
  import("./components/database/ResourceInspector").then((module) => ({
    default: module.ResourceInspector,
  })),
);
const PdfPreview = lazy(() =>
  import("./components/database/PdfPreview").then((module) => ({
    default: module.PdfPreview,
  })),
);
const AISidebar = lazy(() =>
  import("./components/ai/AISidebar").then((module) => ({
    default: module.AISidebar,
  })),
);
const UnsavedChangesModal = lazy(() =>
  import("./components/modals/UnsavedChangesModal").then((module) => ({
    default: module.UnsavedChangesModal,
  })),
);
const DtexImportModal = lazy(() => import("./components/modals/DtexImportModal"));
const NewDatabaseModal = lazy(() =>
  import("./components/database/NewDatabaseModal").then((module) => ({
    default: module.NewDatabaseModal,
  })),
);
const BatchExportModal = lazy(() =>
  import("./components/modals/BatchExportModal").then((module) => ({
    default: module.BatchExportModal,
  })),
);

const ViewLoadingFallback = () => (
  <Box h="100%" p="md">
    <Text size="sm" c="dimmed">
      Loading…
    </Text>
  </Box>
);

type PendingPackageStudioEditReview = PackageStudioEditReview & {
  tabId: string;
  noEditColor: "blue" | "yellow";
};

const viewKeepsEditorMounted = (view: ViewType) =>
  view !== "bibliography-workspace" &&
  view !== "tag-studio";

const WINDOWS_RESERVED_FILE_NAME =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

const normalizeSuggestedFileName = (
  value: string,
  fallback: string,
  extension: string,
) => {
  const baseName = value.split(/[/\\]/).pop()?.trim() || fallback;
  let safeName = baseName
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[:*?"<>|]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim();
  if (!safeName || safeName === "." || safeName === "..") {
    safeName = fallback;
  }
  if (WINDOWS_RESERVED_FILE_NAME.test(safeName)) {
    safeName = `_${safeName}`;
  }
  const suffix = `.${extension.toLowerCase()}`;
  if (!safeName.toLowerCase().endsWith(suffix)) {
    safeName += suffix;
  }
  if (safeName.length > 120) {
    safeName = `${safeName.slice(0, Math.max(1, 120 - suffix.length))}${suffix}`;
  }
  return safeName;
};

const normalizeHostPath = async (filePath: string) => {
  const { normalize, sep } = await import("@tauri-apps/api/path");
  const normalizedPath = await normalize(filePath);
  return {
    path: normalizedPath,
    key: sep() === "\\" ? normalizedPath.toLowerCase() : normalizedPath,
  };
};

const suggestedPathBesideSource = async (
  sourceFilePath: string,
  suggestedFileName: string,
) => {
  try {
    const { dirname, join } = await import("@tauri-apps/api/path");
    return await join(await dirname(sourceFilePath), suggestedFileName);
  } catch {
    return suggestedFileName;
  }
};

const normalizeFsPath = (value: string) =>
  value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

const folderLabel = (path: string) =>
  path.split(/[/\\]/).filter(Boolean).pop() || path;

const uniqueCollectionName = (
  path: string,
  collections: Array<{ name: string }>,
) => {
  const base = folderLabel(path);
  const names = new Set(collections.map((collection) => collection.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  let index = 2;
  while (names.has(`${base} (${index})`.toLowerCase())) index += 1;
  return `${base} (${index})`;
};

export default function App() {

  const {
    settings,
    updateEditorSetting,
    updateEditorBehaviorSetting,
    updatePdfViewerSetting,
    updateCompilationSetting,
    updateTexEngineSetting,
    updateDatabaseSetting,
    updateSolutionSettings,
    updateAccessibilitySetting,
    updateGeneralSetting,
    setUiTheme,
    setColorMode,
    setLightThemeId,
    setDarkThemeId,
    updateCustomThemeOverride,
    addCustomTheme,
    removeCustomTheme,
    setLatexSyntaxColor,
    resetLatexSyntaxColor,
    setLatexSyntaxFontStyle,
    resetLatexSyntaxFontStyles,
    resetLatexSyntaxColorGroup,
    resetLatexSyntaxTheme,
    resetAllLatexSyntaxColors,
  } = useSettings();

  // System color scheme detection
  const [prefersDark, setPrefersDark] = useState(false);
  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    setPrefersDark(mediaQuery.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    applyLatexSyntaxThemeOverrides(settings.latexSyntaxHighlighting.themes);
  }, [settings.latexSyntaxHighlighting.themes]);

  const activeTheme = useMemo(() => getEffectiveTheme(
    settings.colorMode,
    settings.lightThemeId,
    settings.darkThemeId,
    settings.customThemes,
    settings.customThemeOverrides,
    prefersDark,
  ), [
    settings.colorMode,
    settings.lightThemeId,
    settings.darkThemeId,
    settings.customThemes,
    settings.customThemeOverrides,
    prefersDark,
  ]);
  const themeResolver = useCallback(() => ({
    variables: {
      ...activeTheme.cssVariables,
      "--app-border-color": activeTheme.tokens.borders.border,
      "--app-text-secondary": activeTheme.tokens.text.textMuted,
    },
    light: {
      "--mantine-color-body": activeTheme.tokens.surfaces.background,
      "--mantine-color-text": activeTheme.tokens.text.text,
      "--mantine-color-dimmed": activeTheme.tokens.text.textMuted,
      "--mantine-color-default": activeTheme.tokens.surfaces.surface,
      "--mantine-color-default-hover": activeTheme.tokens.borders.hover,
      "--mantine-color-default-border": activeTheme.tokens.borders.border,
    },
    dark: {
      "--mantine-color-body": activeTheme.tokens.surfaces.background,
      "--mantine-color-text": activeTheme.tokens.text.text,
      "--mantine-color-dimmed": activeTheme.tokens.text.textMuted,
      "--mantine-color-default": activeTheme.tokens.surfaces.surface,
      "--mantine-color-default-hover": activeTheme.tokens.borders.hover,
      "--mantine-color-default-border": activeTheme.tokens.borders.border,
    },
  }), [activeTheme]);

  // Memoize settings to prevent unnecessary EditorArea re-renders.
  const editorSettingsMemo = useMemo(() => settings.editor, [settings.editor]);

  // --- Layout State ---
  const [activeActivity, setActiveActivity] =
    useState<SidebarSection>("database");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // Bumped after a history restore so the History panel recomputes its diff.
  const [historyRevision, setHistoryRevision] = useState(0);
  const latestEditorSourceRef = useRef<{
    documentId: string;
    source: string;
  } | null>(null);
  const fileSaveQueueRef = useRef(new Map<string, Promise<boolean>>());
  const editorRef = useRef<any>(null);
  const studioSelection = useRef<typeof import("monaco-editor").Selection | null>(null);
  const compileSourceRef = useRef<(() => Promise<unknown>) | null>(null);
  const [activeView, applyActiveView] = useState<ViewType>("editor");
  const wizardPrefillWizard = useWizardPrefillStore((state) => state.wizard);
  const wizardPrefillData = useWizardPrefillStore((state) => state.data);
  const wizardPrefillRevision = useWizardPrefillStore((state) => state.revision);
  const activeViewRef = useRef<ViewType>(activeView);
  const preambleNavigationGuard = useRef<((next: () => void) => void) | null>(null);
  const setActiveView = useCallback((next: React.SetStateAction<ViewType>) => {
    const current = activeViewRef.current;
    const target = typeof next === "function" ? next(current) : next;
    if (target !== current && current === "preambles" && preambleNavigationGuard.current) {
      preambleNavigationGuard.current(() => applyActiveView(target));
      return;
    }
    applyActiveView(next);
  }, []);
  const editorMounted = viewKeepsEditorMounted(activeView);
  const editorSurfaceActiveRef = useRef(false);
  activeViewRef.current = activeView;
  const editorParked = activeView === "settings" || activeView === "package-studio" || activeView === "preambles";
  editorSurfaceActiveRef.current = editorMounted && !editorParked;
  if (!editorMounted) {
    latestEditorSourceRef.current = null;
    editorRef.current = null;
  }
  const [preambleRequest, setPreambleRequest] = useState<{
    id?: string;
    resourceId?: string;
    key: number;
  } | null>(null);
  const preambleOrigin = useRef<{ view: ViewType; activity: SidebarSection; sidebarOpen: boolean; focus?: HTMLElement; focusKey?: string } | null>(null);
  const returningPreambleFocus = useRef<{ element?: HTMLElement; key?: string } | null>(null);
  const [returnToCompilation, setReturnToCompilation] = useState(false);
  const [settingsCategoryRequest, setSettingsCategoryRequest] = useState<
    "shortcuts" | undefined
  >(undefined);
  const [activePackageStudioBuilderId, setActivePackageStudioBuilderId] =
    useState<string | null>(null);
  const [pendingPackageStudioEditReview, setPendingPackageStudioEditReview] =
    useState<PendingPackageStudioEditReview | null>(null);
  const [packageStudioSourceFocus, setPackageStudioSourceFocus] =
    useState<PackageStudioSourceFocus | null>(null);
  const studioSessions = useRef(new Map<string, StudioSession>());
  const graphicsStudioSaveRequestRef = useRef<(() => void) | null>(null);
  const graphicsStudioSaveAsRequestRef = useRef<(() => void) | null>(null);
  const packageStudioSaveAsInFlightRef = useRef(false);
  const packageStudioSvgExportInFlightRef = useRef(false);

  // --- Resizing State (from custom hook) ---
  const {
    startResizeSidebar,
    startResizeRightPanel,
    startResizeRightPanelVertical,
    startResizeDatabase,
    startResizeDatabaseHeight,
  } = useAppPanelResize();

  // PDF split view: side by side (horizontal) or editor above PDF (vertical).
  // "auto" falls back to vertical on narrow windows.
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  useEffect(() => {
    const handleWindowResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);
  const splitViewSetting = settings.pdfViewer.splitViewMode;
  const splitViewVertical =
    splitViewSetting === "vertical" ||
    (splitViewSetting === "auto" && viewportWidth < 1200);

  // --- Editor State (from Zustand) ---
  const tabs = useTabsStore((state) => state.tabs);
  const activeTabId = useTabsStore((state) => state.activeTabId);
  useEffect(() => {
    for (const id of studioSessions.current.keys()) {
      if (!tabs.some(tab => tab.id === id)) studioSessions.current.delete(id);
    }
  }, [tabs]);
  useEffect(() => {
    // A pending insertion belongs to this visit to Studio.
    for (const [id, session] of studioSessions.current) {
      if (activeView !== "package-studio" || activeTabId !== id) delete session.drafts.basket;
    }
  }, [activeTabId, activeView]);
  const setActiveTab = useTabsStore((state) => state.setActiveTab);
  const openTab = useTabsStore((state) => state.openTab);
  const closeTabStore = useTabsStore((state) => state.closeTab);
  const closeTabsById = useTabsStore((state) => state.closeTabsById);
  const markDirty = useTabsStore((state) => state.markDirty);
  const updateTabContent = useTabsStore((state) => state.updateTabContent);
  const renameTab = useTabsStore((state) => state.renameTab);
  const retargetEditorTab = useTabsStore(
    (state) => state.retargetEditorTab,
  );
  const [outlineSource, setOutlineSource] = useState<string>("");

  // --- LSP State ---
  const lspClientRef = useRef<TexlabLspClient | null>(null);

  // --- Compilation State ---

  // --- Word Count State ---
  const [showWordCount, setShowWordCount] = useState(false);
  const [wordCountResult, setWordCountResult] = useState<string>("");
  const [wordCountLoading, setWordCountLoading] = useState(false);
  const [wordCountError, setWordCountError] = useState<string | null>(null);
  const spellCheckEnabled = settings.editor.spellCheck ?? false;
  const handleToggleSpellCheck = useCallback(() => {
    const current =
      useSettingsStore.getState().settings.editor.spellCheck ?? false;
    updateEditorSetting("spellCheck", !current);
  }, [updateEditorSetting]);

  // --- File System & DB State ---

  // --- Recent Projects State ---
  const { recentProjects, addToRecent, removeRecentProject } = useRecentProjects();

  // --- Project Files Hook ---
  const {
    projectData,
    projectRoots,
    rootPath,

    setRootPath,
    reloadProjectFiles,
    handleOpenFolder,
    handleAddFolder,
    handleOpenRecent,
    handleMoveItem,
  } = useProjectFiles({
    onSetCompileError: (err) => console.error("Project Error:", err),
    onSetActiveActivity: (act) => setActiveActivity(act as SidebarSection),
    onAddToRecent: addToRecent,
    openTab,
    renameTab,
    closeTab: closeTabStore,
  });

  // --- Database Panel State ---
  const [showDatabasePanel, setShowDatabasePanel] = useState(false);
  const [databasePanelMounted, setDatabasePanelMounted] = useState(false);
  const [databasePanelPosition, setDatabasePanelPosition] = useState<
    "bottom" | "left"
  >("bottom");
  useEffect(() => {
    if (showDatabasePanel) setDatabasePanelMounted(true);
  }, [showDatabasePanel]);

  // --- Right Sidebar (ResourceInspector) State ---
  const [showRightSidebar, setShowRightSidebar] = useState(() =>
    useSettingsStore.getState().settings.pdfViewer.showByDefault,
  );
  const rightPanelContentMountedRef = useRef(false);
  const [basketPreviewRequest, setBasketPreviewRequest] = useState(0);
  const [inspectorPdfSlot, setInspectorPdfSlot] = useState<HTMLDivElement | null>(null);
  const [workspacePdfSlot, setWorkspacePdfSlot] = useState<HTMLDivElement | null>(null);
  const [sourceSlot, setSourceSlot] = useState<HTMLDivElement | null>(null);
  const [workspaceInspector, setWorkspaceInspector] = useState(false);
  const [solutionSlot, setSolutionSlot] = useState<HTMLDivElement | null>(null);
  const [solutionPdfSlot, setSolutionPdfSlot] = useState<HTMLDivElement | null>(null);
  const [draftSession, setDraftSession] = useState<SolutionSession | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [sourceFocused, setSourceFocused] = useState(false);

  // --- Database Logic: Auto-open table when collection checked ---
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );
  const prevLoadedCountRef = useRef(loadedCollections.length);

  useEffect(() => {
    // Auto-open panel when collection count increases (user checked one).
    if (loadedCollections.length > prevLoadedCountRef.current) {
      setShowDatabasePanel(true);
    }
    prevLoadedCountRef.current = loadedCollections.length;
  }, [loadedCollections]);

  // Auto-close resource inspector if no editor/table tabs are open.
  useEffect(() => {
    // Only keep right sidebar open if there are editor or table tabs
    // "start-page" and "settings" do not need the resource inspector
    const hasContentTabs = tabs.some(
      (t) => t.type === "editor" || t.type === "table",
    );

    if (!hasContentTabs) {
      setShowRightSidebar(false);
    }
  }, [tabs]);

  const [creator, setCreator] = useState<CreatorRequest>();
  const creatorReady = useInsertBasketStore(s => !!s.scope);
  const creatorGuard = useRef<DraftGuard>(null);
  const creatorOpener = useRef<HTMLElement | null>(null);
  const openCreator = useCallback<OpenCreator>((mode, selection) => {
    const { scope } = useInsertBasketStore.getState();
    if (!scope) return;
    creatorOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCreator({ mode, scope, selection });
  }, []);
  useEffect(() => {
    if (creator || !creatorOpener.current) return;
    const opener = creatorOpener.current;
    creatorOpener.current = null;
    if (opener.isConnected && opener !== document.body) opener.focus();
    else document.querySelector<HTMLElement>("[data-file-menu]")?.focus();
  }, [creator]);
  const creatorActive = creator?.mode === "workspace";

  // Ask before closing the window when there are unsaved changes.
  useEffect(() => {
    if (!settings.general.confirmOnExit && !creatorEnabled) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const dirtyTabs = () =>
      settings.general.confirmOnExit && useTabsStore
        .getState()
        .tabs.some((tab) => Boolean(tab.isDirty || tab.metadataDirty));
    const isNative = "__TAURI_INTERNALS__" in window;

    if (isNative) {
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => {
          if (disposed) return;
          return getCurrentWindow()
            .onCloseRequested((event) => {
              if (creatorGuard.current === "busy") {
                event.preventDefault();
                return;
              }
              const warnings = [];
              if (creatorGuard.current) warnings.push(i18n.t("creatorDrafts.discard"));
              if (dirtyTabs()) warnings.push(i18n.t("settings.general.confirmOnExit.description"));
              if (warnings.length && !window.confirm(warnings.join("\n\n"))) event.preventDefault();
            })
            .then((stop) => {
              if (disposed) stop();
              else unlisten = stop;
            });
        })
        .catch(() => {});
    } else {
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (!creatorGuard.current && !dirtyTabs()) return;
        event.preventDefault();
        event.returnValue = "";
      };
      window.addEventListener("beforeunload", onBeforeUnload);
      unlisten = () =>
        window.removeEventListener("beforeunload", onBeforeUnload);
    }

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [settings.general.confirmOnExit]);

  // --- Template Modal State ---
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null,
  );

  // --- Unsaved Changes Modal State ---
  const [unsavedChangesModalOpen, setUnsavedChangesModalOpen] = useState(false);
  const [tabToCloseId, setTabToCloseId] = useState<string | null>(null);

  // --- DTEX Import Modal State ---
  const [dtexImportModal, setDtexImportModal] = useState<{
    opened: boolean;
    dtexFile: DtexFile | null;
    filePath: string;
  }>({ opened: false, dtexFile: null, filePath: "" });

  // --- New Database Modal State ---
  const [newDatabaseModalOpen, setNewDatabaseModalOpen] = useState(false);

  // --- Batch Export State ---
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchExporting, setBatchExporting] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    success: number;
    failed: number;
    currentFile?: string;
  }>({ current: 0, total: 0, success: 0, failed: 0 });
  const [batchResults, setBatchResults] = useState<{
    success: number;
    failed: number;
    errors: { file: string; error: string }[];
  } | null>(null);

  // --- Auto-Save Hook ---
  useDtexAutoSave();

  // Keep the status bar database indicator tied to real backend health,
  // including database switches performed outside the sidebar.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let retryTimer: number | undefined;
    let retries = 0;
    const refresh = async () => {
      if (disposed) return;
      await useDatabaseStore.getState().refreshConnectionStatus();
      if (
        disposed ||
        useDatabaseStore.getState().connectionStatus === "connected" ||
        retries >= 3
      ) {
        return;
      }
      retries += 1;
      retryTimer = window.setTimeout(() => {
        void refresh();
      }, 500 * retries);
    };
    const handleDatabaseChanged = () => {
      retries = 0;
      void refresh();
    };
    void refresh();
    void listen("datatex:database-changed", handleDatabaseChanged)
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Browser/test environments without the Tauri event bridge still keep
        // the store updated by sidebar queries.
      });
    return () => {
      disposed = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      unlisten?.();
    };
  }, []);

  // --- Derived State (UI) ---from Zustand selectors) ---
  const activeTab = useActiveTab();

  // Show the PDF panel by default when a .tex file becomes active.
  useEffect(() => {
    if (!settings.pdfViewer.showByDefault) return;
    if (
      activeTab?.type === "editor" &&
      activeTab.id.toLowerCase().endsWith(".tex")
    ) {
      setShowRightSidebar(true);
    }
  }, [activeTab?.id, activeTab?.type, settings.pdfViewer.showByDefault]);
  const [compileEngineOverride, setCompileEngineOverride] = useState<string>();
  const [solutionEngines, setSolutionEngines] = useState<Record<string, string | undefined>>({});
  const activeFileBuildCommand = useDatabaseStore((state) => (
    state.resources.find(({ path }) => path === activeTab?.id) ??
    state.allLoadedResources.find(({ path }) => path === activeTab?.id)
  )?.metadata?.buildCommand);
  const editorCompileEngine = compileEngineOverride ?? resolveLatexEngine(settings.texEngine, activeFileBuildCommand).name;
  const isTexFile = useIsTexFile();
  const canArrange = EDITOR_HOST_ENABLED && activeTab?.type === "editor" && isTexFile;
  const canSolve = canArrange && /\.tex$/i.test(activeTab.title);
  const solving = canSolve && Boolean(activeTab.solutionMode);
  const sourceLocked = solving && Boolean(activeTab.solutionMode?.locked);
  const solutionPrefs = settings.solutions;
  const workspace = useWorkspaceLayout(solving ? "solution" : "editor", solutionPrefs.initialLayout);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const managed = canArrange && Boolean(workspace.current);
  const solutions = useSolutionLibrary(canSolve ? activeTabId : null, solving, tabs, () => {
    if (projectData.length) void reloadProjectFiles(projectData.map((node) => node.path));
  }, solutionPrefs.copyTags);
  const solutionId = solutions.current?.id;
  const draft = solving && draftSession?.sourceId === activeTabId && draftSession.solutionId === solutionId
    ? draftSession : null;
  const draftActive = draft && workspace.visible.includes("solution") &&
    (!sourceFocused || !workspace.visible.includes("source")) ? draft : null;
  const insertionBlocked = useRef(false);
  insertionBlocked.current = Boolean(draftActive || sourceLocked);
  useEffect(() => {
    setSourceFocused(false);
    if (!draft) return;
    const sourceFocus = editorRef.current?.onDidFocusEditorText(() => setSourceFocused(true));
    const draftFocus = draft.editor.onDidFocusEditorText(() => setSourceFocused(false));
    return () => {
      sourceFocus?.dispose();
      draftFocus.dispose();
    };
  }, [draft]);
  // Source synchronization always uses editorRef.
  const commandEditor = useCallback(() => draftActive?.editor ?? editorRef.current, [draftActive]);
  const changeSolutionMode = useCallback((toggleLock: boolean) => {
    const state = useTabsStore.getState();
    const tab = state.getActiveTab();
    if (!tab || tab.id !== activeTabId) return;
    // Capture unsaved text before switching Monaco to its read-only view.
    if (!sourceLocked && editorRef.current) {
      const text = editorRef.current.getValue();
      if (text !== tab.content) state.updateTabContent(tab.id, text);
    }
    if (toggleLock) state.toggleSourceLock(tab.id);
    else state.toggleSolutionMode(tab.id, solutionPrefs.lockSource);
  }, [activeTabId, sourceLocked, solutionPrefs.lockSource]);
  const editorPdfSlot = managed ? workspacePdfSlot : inspectorPdfSlot;
  const inspectorOpen = managed ? workspaceInspector : showRightSidebar;
  const setInspectorOpen = managed ? setWorkspaceInspector : setShowRightSidebar;
  const revealPane = workspace.reveal;
  const openSolution = useSolutionNavigation(solutions, activeTabId, solving, revealPane, editorRef, solutionPrefs.lockSource);

  const runQueuedFileSave = useCallback(
    async (
      filePath: string,
      operation: () => Promise<boolean>,
    ): Promise<boolean> => {
      const previousSave = fileSaveQueueRef.current.get(filePath);
      const queuedSave = (previousSave ?? Promise.resolve(true))
        .catch(() => false)
        .then(operation);

      fileSaveQueueRef.current.set(filePath, queuedSave);
      try {
        return await queuedSave;
      } finally {
        if (fileSaveQueueRef.current.get(filePath) === queuedSave) {
          fileSaveQueueRef.current.delete(filePath);
        }
      }
    },
    [],
  );

  const persistTabSource = useCallback(
    async (
      targetId: string,
      contentToSave: string,
      readCurrentSource: () => string | null,
    ): Promise<boolean> => {
      const tab = useTabsStore
        .getState()
        .tabs.find((candidate) => candidate.id === targetId);
      if (!tab || tab.type !== "editor") return false;

      return runQueuedFileSave(tab.id, async () => {
          try {
            if (tab.isDtexFile && tab.dtexData) {
              const { DtexService } = await import("./services/dtexService");
              await DtexService.saveContent(tab.id, contentToSave);
            } else {
              const { writeTextFile } = await import("@tauri-apps/plugin-fs");
              await writeTextFile(tab.id, contentToSave);
            }

            const currentSource = readCurrentSource();
            const targetStillExists = useTabsStore
              .getState()
              .tabs.some(
                (candidate) =>
                  candidate.id === targetId && candidate.type === "editor",
              );
            if (targetStillExists && currentSource === contentToSave) {
              updateTabContent(targetId, contentToSave);
              markDirty(targetId, false);
            } else if (targetStillExists) {
              if (currentSource !== null) {
                updateTabContent(targetId, currentSource);
              }
              markDirty(targetId, true);
            }

            invoke("save_history_snapshot_cmd", {
              filePath: tab.id,
              content: contentToSave,
              summary: null,
              isManual: false,
            }).catch((err) =>
              console.warn("Failed to save history snapshot:", err),
            );
            return targetStillExists;
          } catch (e) {
            console.error("Failed to save file:", e);
            notifications.show({
              title: "Save failed",
              message: String(e),
              color: "red",
            });
            return false;
          }
        });
    },
    [markDirty, runQueuedFileSave, updateTabContent],
  );

  // --- Helper: Save File ---
  const handleSave = useCallback(
    async (
      tabId?: string,
      options?: { skipCompileOnSave?: boolean },
    ): Promise<boolean> => {
      const tabsState = useTabsStore.getState();
      const targetId = tabId || tabsState.activeTabId;
      const tab = tabsState.tabs.find((candidate) => candidate.id === targetId);
      if (!tab || tab.type !== "editor") return false;

      const editorSnapshot = latestEditorSourceRef.current;
      const mountedEditor =
        tab.id === tabsState.activeTabId &&
        editorSurfaceActiveRef.current &&
        editorSnapshot?.documentId === tab.id &&
        editorRef.current
          ? editorRef.current
          : null;
      const contentToSave =
        editorSnapshot?.documentId === tab.id
          ? editorSnapshot.source
          : tab.content ?? "";
      if (mountedEditor) {
        updateTabContent(targetId, contentToSave);
      }

      const saved = await persistTabSource(targetId, contentToSave, () => {
        const currentState = useTabsStore.getState();
        const currentTab = currentState.tabs.find(
          (candidate) => candidate.id === targetId,
        );
        if (!currentTab || currentTab.type !== "editor") return null;
        if (
          latestEditorSourceRef.current?.documentId === targetId &&
          currentState.activeTabId === targetId &&
          editorSurfaceActiveRef.current
        ) {
          return latestEditorSourceRef.current.source;
        }
        return currentTab.content ?? "";
      });

      if (saved && !options?.skipCompileOnSave) {
        const { compilation } = useSettingsStore.getState().settings;
        const currentState = useTabsStore.getState();
        const savedTab = currentState.tabs.find(
          (candidate) => candidate.id === targetId,
        );
        if (
          compilation.compileOnSave &&
          savedTab?.type === "editor" &&
          currentState.activeTabId === targetId &&
          targetId.toLowerCase().endsWith(".tex")
        ) {
          void compileSourceRef.current?.();
        }
      }
      return saved;
    },
    [persistTabSource, updateTabContent],
  );

  const handleSavePackageStudioDocument = useCallback(
    async (request: Readonly<PackageStudioHostSaveRequest>) => {
      const tabsState = useTabsStore.getState();
      const targetTab = tabsState.tabs.find(
        (tab) =>
          tab.type === "editor" &&
          tab.id === request.documentId &&
          tab.id === request.targetFilePath,
      );
      if (!targetTab || (targetTab.content ?? "") !== request.source) {
        notifications.show({
          title: "Graphics Studio",
          message:
            "The target document changed before Save. Review and apply the drawing again.",
          color: "yellow",
        });
        return false;
      }

      const saved = await persistTabSource(
        targetTab.id,
        request.source,
        () => {
          const currentState = useTabsStore.getState();
          const currentTab = currentState.tabs.find(
            (candidate) =>
              candidate.type === "editor" &&
              candidate.id === request.documentId,
          );
          const latestEditorSource = latestEditorSourceRef.current;
          if (
            currentTab &&
            currentState.activeTabId === request.documentId &&
            editorSurfaceActiveRef.current &&
            latestEditorSource?.documentId === request.documentId
          ) {
            return latestEditorSource.source;
          }
          return currentTab?.content ?? null;
        },
      );
      if (saved) {
        const currentTab = useTabsStore
          .getState()
          .tabs.find((candidate) => candidate.id === request.documentId);
        notifications.show({
          title: "Graphics Studio",
          message:
            (currentTab?.content ?? null) === request.source
              ? "The reviewed document was saved by DataTeX."
              : "The reviewed document was saved. Newer changes remain unsaved.",
          color: "green",
        });
      }
      return saved;
    },
    [persistTabSource],
  );

  const handleChoosePackageStudioSaveAsTarget = useCallback(
    async (
      request: Readonly<PackageStudioHostSaveAsPickRequest>,
    ): Promise<PackageStudioHostSaveAsPickResult> => {
      if (packageStudioSaveAsInFlightRef.current) {
        return {
          status: "failed",
          message: "A Save As dialog is already open.",
        };
      }

      const initialTab = useTabsStore.getState().tabs.find(
        (tab) =>
          tab.type === "editor" &&
          tab.id === request.documentId &&
          tab.id === request.sourceFilePath,
      );
      if (!initialTab || (initialTab.content ?? "") !== request.source) {
        return {
          status: "failed",
          message: "The source document changed before Save As.",
        };
      }
      if (initialTab.isDtexFile) {
        const message =
          "Save As supports plain LaTeX files. Use Export to TeX for a .dtex document.";
        notifications.show({
          title: "Graphics Studio",
          message,
          color: "yellow",
        });
        return { status: "failed", message };
      }

      packageStudioSaveAsInFlightRef.current = true;
      try {
        const sourceExtension = request.sourceFilePath
          .match(/\.(tex|sty|cls)$/i)?.[1]
          ?.toLowerCase() ?? "tex";
        const suggestedName = normalizeSuggestedFileName(
          request.suggestedFileName,
          `document.${sourceExtension}`,
          sourceExtension,
        );
        const defaultPath = await suggestedPathBesideSource(
          request.sourceFilePath,
          suggestedName,
        );
        const { save } = await import("@tauri-apps/plugin-dialog");
        const selectedPath = await save({
          title: "Save LaTeX document as",
          defaultPath,
          filters: [
            { name: "LaTeX Document", extensions: ["tex", "sty", "cls"] },
          ],
        });
        if (!selectedPath) return { status: "cancelled" };

        const selectedExtension = selectedPath
          .match(/\.([^.\\/]+)$/)?.[1]
          ?.toLowerCase();
        if (!selectedExtension || !["tex", "sty", "cls"].includes(selectedExtension)) {
          const message = "Choose a .tex, .sty, or .cls destination.";
          notifications.show({
            title: "Save As cancelled",
            message,
            color: "yellow",
          });
          return { status: "failed", message };
        }

        const currentTab = useTabsStore.getState().tabs.find(
          (tab) =>
            tab.type === "editor" &&
            tab.id === request.documentId &&
            tab.id === request.sourceFilePath,
        );
        if (!currentTab || (currentTab.content ?? "") !== request.source) {
          return {
            status: "failed",
            message: "The source document changed while Save As was open.",
          };
        }

        const normalizedTarget = await normalizeHostPath(selectedPath);
        const normalizedSource = await normalizeHostPath(
          request.sourceFilePath,
        );
        const otherTabPaths = await Promise.all(
          useTabsStore
            .getState()
            .tabs.filter(
              (tab) =>
                tab.type === "editor" &&
                tab.id !== request.sourceFilePath,
            )
            .map(async (tab) => (await normalizeHostPath(tab.id)).key),
        );
        if (
          normalizedTarget.key !== normalizedSource.key &&
          otherTabPaths.includes(normalizedTarget.key)
        ) {
          const message =
            "The selected destination is already open in DataTeX. Close that tab or choose another file.";
          notifications.show({
            title: "Save As blocked",
            message,
            color: "yellow",
          });
          return { status: "failed", message };
        }

        return {
          status: "selected",
          targetFilePath: normalizedTarget.path,
        };
      } catch (caught) {
        console.error("Failed to choose Save As destination:", caught);
        const message = String(caught);
        notifications.show({
          title: "Save As failed",
          message,
          color: "red",
        });
        return { status: "failed", message };
      } finally {
        packageStudioSaveAsInFlightRef.current = false;
      }
    },
    [],
  );

  const handleSaveAsPackageStudioDocument = useCallback(
    async (
      request: Readonly<PackageStudioHostSaveAsRequest>,
    ): Promise<PackageStudioHostFileActionResult> => {
      if (packageStudioSaveAsInFlightRef.current) {
        return {
          status: "failed",
          message: "Another Save As operation is still running.",
        };
      }
      packageStudioSaveAsInFlightRef.current = true;

      try {
        if (!request.validate()) {
          return {
            status: "failed",
            message: "The document changed before Save As.",
          };
        }
        const normalizedSource = await normalizeHostPath(
          request.sourceFilePath,
        );
        const normalizedTarget = await normalizeHostPath(
          request.targetFilePath,
        );
        const readExactSourceTab = () =>
          useTabsStore.getState().tabs.find(
            (tab) =>
              tab.type === "editor" &&
              tab.id === request.documentId &&
              tab.id === request.sourceFilePath &&
              !tab.isDtexFile &&
              (tab.content ?? "") === request.source,
          );
        if (!readExactSourceTab() || !request.validate()) {
          return {
            status: "failed",
            message: "The reviewed source document changed before Save As.",
          };
        }

        if (normalizedSource.key === normalizedTarget.key) {
          const saved = await persistTabSource(
            request.sourceFilePath,
            request.source,
            () => {
              const tab = readExactSourceTab();
              return tab?.content ?? null;
            },
          );
          return saved
            ? { status: "saved", filePath: request.sourceFilePath }
            : {
                status: "failed",
                message: "DataTeX could not save the reviewed document.",
              };
        }

        const written = await runQueuedFileSave(
          normalizedTarget.path,
          async () => {
            if (!readExactSourceTab() || !request.validate()) return false;
            const openPathKeys = await Promise.all(
              useTabsStore
                .getState()
                .tabs.filter(
                  (tab) =>
                    tab.type === "editor" &&
                    tab.id !== request.sourceFilePath,
                )
                .map(async (tab) => (await normalizeHostPath(tab.id)).key),
            );
            if (openPathKeys.includes(normalizedTarget.key)) return false;

            try {
              const { writeTextFile } = await import("@tauri-apps/plugin-fs");
              await writeTextFile(normalizedTarget.path, request.source);
              return true;
            } catch (caught) {
              console.error("Save As write failed:", caught);
              notifications.show({
                title: "Save As failed",
                message: String(caught),
                color: "red",
              });
              return false;
            }
          },
        );
        if (!written) {
          return {
            status: "failed",
            message:
              "The source or destination changed before Save As completed.",
          };
        }

        invoke("save_history_snapshot_cmd", {
          filePath: normalizedTarget.path,
          content: request.source,
          summary: "Saved As from DataTeX",
          isManual: false,
        }).catch((error) =>
          console.warn("Failed to save Save As history snapshot:", error),
        );

        if (!readExactSourceTab() || !request.validate()) {
          notifications.show({
            title: "Saved copy",
            message:
              "The file was written, but newer changes appeared during Save As. The original tab was left open and unchanged.",
            color: "yellow",
          });
          return {
            status: "savedDetached",
            filePath: normalizedTarget.path,
          };
        }

        const newTitle =
          normalizedTarget.path.split(/[/\\]/).pop() ?? normalizedTarget.path;
        const retargeted = retargetEditorTab(
          request.sourceFilePath,
          normalizedTarget.path,
          newTitle,
          request.source,
        );
        if (!retargeted) {
          notifications.show({
            title: "Saved copy",
            message:
              "The file was written, but the original tab changed during Save As and was not retargeted.",
            color: "yellow",
          });
          return {
            status: "savedDetached",
            filePath: normalizedTarget.path,
          };
        }

        notifications.show({
          title: "Saved As",
          message: `The reviewed document is now ${newTitle}.`,
          color: "green",
        });
        return { status: "saved", filePath: normalizedTarget.path };
      } catch (caught) {
        console.error("Save As failed:", caught);
        const message = String(caught);
        notifications.show({
          title: "Save As failed",
          message,
          color: "red",
        });
        return { status: "failed", message };
      } finally {
        packageStudioSaveAsInFlightRef.current = false;
      }
    },
    [persistTabSource, retargetEditorTab, runQueuedFileSave],
  );

  const handleExportPackageStudioSvg = useCallback(
    async (
      request: Readonly<PackageStudioHostSvgExportRequest>,
    ): Promise<PackageStudioHostFileActionResult> => {
      if (packageStudioSvgExportInFlightRef.current) {
        return {
          status: "failed",
          message: "An SVG export is already running.",
        };
      }
      const svgSource = request.svgSource;
      const sourceDocumentExists = () =>
        useTabsStore.getState().tabs.some(
          (tab) =>
            tab.type === "editor" &&
            tab.id === request.documentId &&
            tab.id === request.sourceFilePath,
        );
      if (
        !sourceDocumentExists() ||
        !request.validate() ||
        !svgSource.trim() ||
        new TextEncoder().encode(svgSource).byteLength > 25 * 1024 * 1024 ||
        svgSource.includes("\0") ||
        !/<svg(?:\s|>)/i.test(svgSource)
      ) {
        return {
          status: "failed",
          message: "The exact SVG export payload is invalid or too large.",
        };
      }

      packageStudioSvgExportInFlightRef.current = true;
      try {
        const suggestedName = normalizeSuggestedFileName(
          request.suggestedFileName,
          "drawing.svg",
          "svg",
        );
        const defaultPath = await suggestedPathBesideSource(
          request.sourceFilePath,
          suggestedName,
        );
        const { save } = await import("@tauri-apps/plugin-dialog");
        const selectedPath = await save({
          title: "Export exact SVG",
          defaultPath,
          filters: [{ name: "SVG image", extensions: ["svg"] }],
        });
        if (!selectedPath) return { status: "cancelled" };
        if (!sourceDocumentExists() || !request.validate()) {
          return {
            status: "failed",
            message:
              "The drawing or its compiled preview changed while the export dialog was open.",
          };
        }

        const normalizedTarget = await normalizeHostPath(selectedPath);
        const openPathKeys = await Promise.all(
          useTabsStore
            .getState()
            .tabs.filter((tab) => tab.type === "editor")
            .map(async (tab) => (await normalizeHostPath(tab.id)).key),
        );
        if (openPathKeys.includes(normalizedTarget.key)) {
          const message =
            "The SVG destination is already open in DataTeX. Close that tab or choose another file.";
          notifications.show({
            title: "SVG export blocked",
            message,
            color: "yellow",
          });
          return { status: "failed", message };
        }

        const written = await runQueuedFileSave(
          normalizedTarget.path,
          async () => {
            if (!sourceDocumentExists() || !request.validate()) return false;
            try {
              const { writeTextFile } = await import("@tauri-apps/plugin-fs");
              await writeTextFile(
                normalizedTarget.path,
                svgSource.endsWith("\n") ? svgSource : `${svgSource}\n`,
              );
              return true;
            } catch (caught) {
              console.error("SVG export failed:", caught);
              return false;
            }
          },
        );
        if (!written) {
          const message = "DataTeX could not write the SVG file.";
          notifications.show({
            title: "SVG export failed",
            message,
            color: "red",
          });
          return { status: "failed", message };
        }

        notifications.show({
          title: "SVG exported",
          message: normalizedTarget.path,
          color: "green",
        });
        return { status: "saved", filePath: normalizedTarget.path };
      } catch (caught) {
        console.error("SVG export failed:", caught);
        const message = String(caught);
        notifications.show({
          title: "SVG export failed",
          message,
          color: "red",
        });
        return { status: "failed", message };
      } finally {
        packageStudioSvgExportInFlightRef.current = false;
      }
    },
    [runQueuedFileSave],
  );

  const handleRegisterGraphicsStudioSaveRequest = useCallback(
    (requestSave: (() => void) | null) => {
      graphicsStudioSaveRequestRef.current = requestSave;
    },
    [],
  );

  const handleRegisterGraphicsStudioSaveAsRequest = useCallback(
    (requestSaveAs: (() => void) | null) => {
      graphicsStudioSaveAsRequestRef.current = requestSaveAs;
    },
    [],
  );

  const handleSaveFromActiveSurface = useCallback(() => {
    if (editorSurfaceActiveRef.current && (sourceLocked || draftActive)) return draft?.save();
    if (
      activeViewRef.current === "package-studio" &&
      activePackageStudioBuilderId === "graphics-studio"
    ) {
      const requestSave = graphicsStudioSaveRequestRef.current;
      if (requestSave) {
        requestSave();
      } else {
        notifications.show({
          title: "Graphics Studio",
          message:
            "Choose or create a drawing before saving from Graphics Studio.",
          color: "yellow",
        });
      }
      return;
    }
    void handleSave();
  }, [activePackageStudioBuilderId, handleSave, draft, draftActive, sourceLocked]);

  const handleSaveAsFromActiveSurface = useCallback(() => {
    if (
      activeViewRef.current === "package-studio" &&
      activePackageStudioBuilderId === "graphics-studio"
    ) {
      const requestSaveAs = graphicsStudioSaveAsRequestRef.current;
      if (requestSaveAs) {
        requestSaveAs();
      } else {
        notifications.show({
          title: "Graphics Studio",
          message:
            "Choose or create a drawing before using Save As from Graphics Studio.",
          color: "yellow",
        });
      }
      return;
    }

    const tabsState = useTabsStore.getState();
    const targetTab = tabsState.tabs.find(
      (tab) => tab.type === "editor" && tab.id === tabsState.activeTabId,
    );
    if (!targetTab) return;
    const editorSnapshot = latestEditorSourceRef.current;
    const source =
      editorSurfaceActiveRef.current &&
      editorSnapshot?.documentId === targetTab.id
        ? editorSnapshot.source
        : targetTab.content ?? "";
    if ((targetTab.content ?? "") !== source) {
      updateTabContent(targetTab.id, source);
    }

    void (async () => {
      const picked = await handleChoosePackageStudioSaveAsTarget({
        documentId: targetTab.id,
        sourceFilePath: targetTab.id,
        source,
        suggestedFileName: targetTab.title,
      });
      if (picked.status !== "selected") return;
      await handleSaveAsPackageStudioDocument({
        documentId: targetTab.id,
        sourceFilePath: targetTab.id,
        targetFilePath: picked.targetFilePath,
        source,
        validate: () => {
          const currentState = useTabsStore.getState();
          const currentTab = currentState.tabs.find(
            (tab) => tab.type === "editor" && tab.id === targetTab.id,
          );
          if (!currentTab || (currentTab.content ?? "") !== source) return false;
          const latestSource = latestEditorSourceRef.current;
          return !(
            editorSurfaceActiveRef.current &&
            currentState.activeTabId === targetTab.id &&
            latestSource?.documentId === targetTab.id &&
            latestSource.source !== source
          );
        },
      });
    })();
  }, [
    activePackageStudioBuilderId,
    handleChoosePackageStudioSaveAsTarget,
    handleSaveAsPackageStudioDocument,
    updateTabContent,
  ]);

  // --- Compilation Hook ---
  const {
    isCompiling,
    logEntries,
    showLogPanel,
    setShowLogPanel,
    pdfRefreshTrigger,
    handleCompile,
    handleStopCompile,
    handleCloseLogPanel,
  } = useCompilation({
    activeTab,
    isTexFile,
    onSave: (id) => handleSave(id, { skipCompileOnSave: true }),
    setCompileError: (msg) => {
      if (msg) console.error("Compile Error:", msg);
    },
  });

  const compileSource = useCallback(
    () => handleCompile(compileEngineOverride),
    [compileEngineOverride, handleCompile],
  );
  compileSourceRef.current = compileSource;

  const solutionBuild = useSolutionCompilation(tabs, canSolve ? activeTabId : null, solutionId ?? null);
  const solutionPdf = useSolutionPdf(draft, solutionBuild.preview, workspace, settings.pdfViewer.scrollSync);
  const solutionMetadata = solutions.current?.metadata;
  const solutionPath = solutions.current?.path;
  const sourceEngine = activeFileBuildCommand ?? solutions.defaults?.buildCommand;
  const engineOverride = solutionId ? solutionEngines[solutionId] : undefined;
  const solutionEngine = resolveLatexEngine(settings.texEngine, solutionMetadata?.buildCommand ?? sourceEngine, engineOverride);
  // Reading a locked question must never make Build save the original file.
  const targetSolution = solving && (sourceLocked || !sourceFocused || !workspace.visible.includes("source"));
  const targetPdf = targetSolution ? "solutionPdf" : "pdf";
  const compileSavedSolution = useCallback(async (details?: SolutionDetails) => {
    if (!draft || solutionBuild.isCompiling) return;
    const text = draft.editor.getValue();
    const source = editorRef.current?.getValue() ?? activeTab?.content ?? "";
    setSourceFocused(false);
    if (!text.trim()) revealPane("solution");
    else if (solutionPrefs.showPdf) revealPane("solutionPdf");
    // The first save can finish before React publishes the new file's settings.
    const metadata = details?.metadata ?? solutionMetadata;
    const engine = resolveLatexEngine(settings.texEngine, metadata?.buildCommand ?? sourceEngine, engineOverride);
    await solutionBuild.compile(text, source, engine.command, metadata?.preambleId, solutionPath);
  }, [activeTab?.content, draft, revealPane, solutionBuild.compile, solutionBuild.isCompiling,
    settings.texEngine, sourceEngine, engineOverride, solutionMetadata, solutionPath, solutionPrefs.showPdf]);
  const compileSolution = useCallback(() => compileSavedSolution(), [compileSavedSolution]);
  const compileActiveFile = targetSolution ? compileSolution : compileSource;
  const stopActiveBuild = targetSolution ? solutionBuild.stop : handleStopCompile;
  const activeCompileEngine = targetSolution
    ? solutionEngine.name
    : editorCompileEngine;
  const handleSelectCompileEngine = useCallback(
    (engine: string) => {
      if (targetSolution) {
        if (solutionId) {
          setSolutionEngines((previous) => ({
            ...previous,
            [solutionId]: engine,
          }));
        }
      } else {
        setCompileEngineOverride(engine);
      }
    },
    [targetSolution, solutionId],
  );
  const activeCompileEntries = targetSolution
    ? solutionBuild.entries
    : logEntries;
  const compileErrors = useMemo(
    () => (activeCompileEntries ?? []).filter((entry) => entry.type === "error").length,
    [activeCompileEntries],
  );
  const compileWarnings = useMemo(
    () => (activeCompileEntries ?? []).filter((entry) => entry.type === "warning").length,
    [activeCompileEntries],
  );

  // --- PDF Hook ---
  const handleTogglePdf = useCallback(() => {
    setShowRightSidebar((prev) => !prev);
  }, []);
  const requirePdf = useCallback(() => {
    if (managed) revealPane("pdf");
    else setShowRightSidebar(true);
  }, [managed, revealPane]);

  const {
    pdfPath,
    pdfUrl,
    pdfLoading,
    syncTexCoords,
    handleSyncTexForward,
    handleSyncTexInverse,
  } = usePdfState({
      activeTab,
      isTexFile,
      pdfRefreshTrigger,
      setCompileError: (msg) => console.error("PDF Error:", msg),
      onRequirePanelOpen: requirePdf,
    });

  const inverseNavigation = useRef(0);
  useEffect(() => () => { inverseNavigation.current++; }, [pdfRefreshTrigger]);
  const onSyncTexInverse = useCallback(
    async (page: number, x: number, y: number) => {
      const request = ++inverseNavigation.current;
      const result = await handleSyncTexInverse(page, x, y);
      if (result && request === inverseNavigation.current) {
        // Check if file is already open
        const { file, line } = result;

        // Normalize path separators to forward slash for comparison
        const normalizedPath = file.replace(/\\/g, "/");
        const tabsState = useTabsStore.getState();

        // Logic to open file if not the active one
        if (
          tabsState.activeTabId !== normalizedPath &&
          tabsState.activeTabId.replace(/\\/g, "/") !== normalizedPath
        ) {
          // Check if tab exists
          const existingTab = tabsState.tabs.find(
            (t) =>
              t.id === normalizedPath ||
              t.id.replace(/\\/g, "/") === normalizedPath,
          );

          if (existingTab) {
            tabsState.setActiveTab(existingTab.id);
          } else {
            // Open new tab
            try {
              const { readTextFile } = await import("@tauri-apps/plugin-fs");
              const content = await readTextFile(result.file); // Use original path from OS
              if (request !== inverseNavigation.current ||
                  useTabsStore.getState().activeTabId !== tabsState.activeTabId) return;
              tabsState.openTab({
                id: result.file,
                title: result.file.split(/[/\\]/).pop() || "Untitled",
                type: "editor",
                content,
                language: "latex",
                isDirty: false,
              });
            } catch (e) {
              console.error("Failed to open file from SyncTeX:", e);
              return;
            }
          }
        }

        if (managed) revealPane("source");
        // Jump to line
        // We need a small delay to allow editor to mount/focus if we just switched tabs
        setTimeout(() => {
          if (request === inverseNavigation.current &&
              useTabsStore.getState().activeTabId.replace(/\\/g, "/") === normalizedPath &&
              editorRef.current) {
            editorRef.current.revealLineInCenter(line);
            editorRef.current.setPosition({ lineNumber: line, column: 1 });
            editorRef.current.focus();
          }
        }, 100);
      }
    },
    [handleSyncTexInverse, managed, revealPane],
  );

  const isWizardActive = useMemo(
    () => activeView.startsWith("wizard-") || activeView === "ai-assistant",
    [activeView],
  );
  const showRightPanel = useMemo(
    () =>
      (inspectorOpen || isWizardActive) &&
      (isWizardActive || activeView === "editor" || activeView === "database"),
    [inspectorOpen, isWizardActive, activeView],
  );
  const parkedPreambleInspector =
    activeView === "preambles" && Boolean(preambleRequest?.resourceId) && inspectorOpen &&
    (preambleOrigin.current?.view === "editor" || preambleOrigin.current?.view === "database");
  const rightPanelVisible = showRightPanel || parkedPreambleInspector;
  if (rightPanelVisible) rightPanelContentMountedRef.current = true;

  // --- Sync projectData to projectStore for DatabaseSidebar ---
  const setProjectDataToStore = useProjectStore(
    (state) => state.setProjectData,
  );
  const setProjectRootsToStore = useProjectStore(
    (state) => state.setProjectRoots,
  );
  const setProjectRootPathToStore = useProjectStore(
    (state) => state.setRootPath,
  );
  useEffect(() => {
    setProjectDataToStore(projectData);
    setProjectRootsToStore(projectRoots);
    setProjectRootPathToStore(rootPath);
  }, [
    projectData,
    projectRoots,
    rootPath,
    setProjectDataToStore,
    setProjectRootsToStore,
    setProjectRootPathToStore,
  ]);

  // --- Handlers ---
  // --- Initialize lookup data and LSP for the active workspace ---
  const collections = useDatabaseStore((state) => state.collections);
  const createResource = useDatabaseStore((state) => state.createResource);
  const fetchResourcesForLoadedCollections = useDatabaseStore(
    (state) => state.fetchResourcesForLoadedCollections,
  );
  const createCollection = useDatabaseStore((state) => state.createCollection);
  const activeCollection = useDatabaseStore((state) => state.activeCollection);
  const lookupRootRef = useRef(rootPath);
  const trackedLoadedCollectionsRef = useRef<Set<string>>(new Set());

  // Every collection opened in the workspace — via the sidebar, a recent
  // project, "New Database" or folder import — is a project the user can
  // return to from Recent Projects.
  useEffect(() => {
    const tracked = trackedLoadedCollectionsRef.current;
    for (const name of Array.from(tracked)) {
      if (!loadedCollections.includes(name)) tracked.delete(name);
    }
    const newlyLoaded = loadedCollections.filter((name) => {
      if (tracked.has(name)) return false;
      tracked.add(name);
      return true;
    });
    if (newlyLoaded.length === 0) return;

    const availableCollections = useDatabaseStore.getState().collections;
    const paths = newlyLoaded
      .map((name) => availableCollections.find((collection) => collection.name === name)?.path)
      .filter((path): path is string => Boolean(path));
    for (const path of [...paths].reverse()) {
      addToRecent(path);
    }
  }, [loadedCollections, addToRecent]);

  useEffect(() => {
    const { clearAllLookupData, loadAllLookupData } =
      useTypedMetadataStore.getState();
    if (lookupRootRef.current !== rootPath) {
      clearAllLookupData();
      lookupRootRef.current = rootPath;
    }
    void loadAllLookupData(activeCollection || undefined).catch(console.error);
  }, [rootPath, activeCollection]);

  const workspaceRoot = useMemo(
    () => rootPath || collections.find((collection) => collection.path)?.path,
    [rootPath, collections],
  );

  useEffect(() => {
    const initLsp = async () => {
      if (workspaceRoot && !lspClientRef.current) {
        try {
          const client = new TexlabLspClient();
          await client.initialize(`file://${workspaceRoot}`);
          lspClientRef.current = client;
        } catch (error) {
          console.error("Failed to initialize LSP:", error);
        }
      }
    };
    void initLsp();

    return () => {
      if (lspClientRef.current) {
        void lspClientRef.current.shutdown();
        lspClientRef.current = null;
      }
    };
  }, [workspaceRoot]);

  const syncActiveEditorContent = useCallback(() => {
    if (
      !editorSurfaceActiveRef.current ||
      !activeTabId ||
      !editorRef.current
    ) {
      return;
    }
    try {
      const editor = editorRef.current;
      const source = editor.getValue();
      latestEditorSourceRef.current = {
        documentId: activeTabId,
        source,
      };
      updateTabContent(activeTabId, source);

      const model = editor.getModel?.();
      const position = editor.getPosition?.();
      const selection = editor.getSelection?.();
      if (!model || !position) {
        setPackageStudioSourceFocus(null);
        return;
      }

      const toUtf8Byte = (editorPosition: unknown) => {
        const utf16Offset = model.getOffsetAt(editorPosition);
        return stringIndexToUtf8ByteOffset(source, utf16Offset);
      };
      const selectionStart =
        selection?.getStartPosition?.() ?? position;
      const selectionEnd = selection?.getEndPosition?.() ?? position;
      const session = studioSessions.current.get(activeTabId);
      if (session) session.focus = undefined;
      setPackageStudioSourceFocus({
        documentId: activeTabId,
        source,
        cursorByte: toUtf8Byte(position),
        selectionStartByte: toUtf8Byte(selectionStart),
        selectionEndByte: toUtf8Byte(selectionEnd),
      });
    } catch (e) {
      setPackageStudioSourceFocus(null);
    }
  }, [activeTabId, updateTabContent]);

  // Restoring a history snapshot replaces the document content. The store is
  // the source of truth for `EditorArea`'s `value`, but the Monaco model also
  // has to be updated in place so the parked editor does not keep showing (and
  // later re-emitting) the pre-restore text. `historyRevision` re-keys the
  // History panel so its diff is recomputed against the restored content.
  const handleRestoreHistoryContent = useCallback(
    (content: string) => {
      const targetId = useTabsStore.getState().activeTabId;
      const targetTab = useTabsStore
        .getState()
        .tabs.find((tab) => tab.id === targetId);
      if (!targetTab || targetTab.type !== "editor" || targetTab.solutionMode?.locked) return;

      // The restore is an explicit document replacement: keep the previous
      // text on the undo stack instead of silently discarding it.
      const editor = editorRef.current;
      const fullRange = editor?.getModel?.()?.getFullModelRange?.();
      if (editor && fullRange && editor.getValue?.() !== content) {
        editor.executeEdits("history-restore", [
          {
            range: fullRange,
            text: content,
            forceMoveMarkers: true,
          },
        ]);
        editor.pushUndoStop?.();
      }

      updateTabContent(targetId, content);
      markDirty(targetId, true);
      latestEditorSourceRef.current = { documentId: targetId, source: content };
      setHistoryRevision((revision) => revision + 1);
    },
    [markDirty, updateTabContent],
  );

  const handleToggleSidebar = useCallback(
    (
      section: SidebarSection,
      options?: { settingsCategory?: "shortcuts" },
    ) => {
      const navigate = () => {
        if (section === "preambles" && activeViewRef.current !== "preambles") {
          syncActiveEditorContent();
          preambleOrigin.current = {
            view: activeViewRef.current, activity: activeActivity, sidebarOpen: isSidebarOpen,
            focus: document.activeElement instanceof HTMLElement ? document.activeElement : undefined,
          };
          setPreambleRequest((previous) => ({ key: (previous?.key ?? 0) + 1 }));
        }
        if (section === "settings") {
          syncActiveEditorContent();
          setReturnToCompilation(false);
          setSettingsCategoryRequest(options?.settingsCategory);
          setActiveActivity("settings");
          applyActiveView("settings");
          setIsSidebarOpen(false);
          return;
        }

        switch (section) {
          case "database":
            applyActiveView("database");
            setShowDatabasePanel(true);
            break;
          case "bibliography":
            applyActiveView("bibliography-workspace");
            break;
          case "packages":
            syncActiveEditorContent();
            applyActiveView("package-studio");
            break;
          case "tags":
            applyActiveView("tag-studio");
            if (activeActivity !== "tags") {
              setActiveActivity("tags");
              setIsSidebarOpen(true);
              return;
            }
            break;
          case "preambles":
            applyActiveView("preambles");
            if (activeActivity !== "preambles") {
              setActiveActivity("preambles");
              setIsSidebarOpen(false);
              return;
            }
            break;
          default:
            applyActiveView((view) =>
              view === "settings" || view === "database" || view === "bibliography-workspace" ||
              view === "package-studio" || view === "tag-studio" || view === "preambles" ? "editor" : view,
            );
        }

        if (activeActivity === section) {
          setIsSidebarOpen((previous) => !previous);
        } else {
          setActiveActivity(section);
          setIsSidebarOpen(true);
        }
      };
      if (section !== "preambles" && activeViewRef.current === "preambles" && preambleNavigationGuard.current) {
        preambleNavigationGuard.current(navigate);
      } else {
        navigate();
      }
    },
    [activeActivity, isSidebarOpen, syncActiveEditorContent],
  );

  const handleNavigateView = useCallback(
    (view: ViewType, tagId?: string) => {
      const navigate = () => {
        if (view === "package-studio" || view === "settings") syncActiveEditorContent();
        applyActiveView(view);
        if (view === "database") {
          setActiveActivity("database");
          setShowDatabasePanel(true);
        } else if (view === "bibliography-workspace") {
          setActiveActivity("bibliography");
          setIsSidebarOpen(true);
        } else if (view === "package-studio") {
          setActiveActivity("packages");
          setIsSidebarOpen(true);
        } else if (view === "tag-studio") {
          setActiveActivity("tags");
          setIsSidebarOpen(true);
          if (tagId) {
            useTagStore.getState().setSelectedTagId(tagId);
          }
        } else if (view === "preambles") {
          setActiveActivity("preambles");
          if (activeViewRef.current !== "preambles") setIsSidebarOpen(false);
        }
      };
      if (view !== "preambles" && activeViewRef.current === "preambles" && preambleNavigationGuard.current) {
        preambleNavigationGuard.current(navigate);
      } else {
        navigate();
      }
    },
    [syncActiveEditorContent],
  );

  const handleExitBibliographyWorkspace = useCallback(() => {
    handleNavigateView("database");
  }, [handleNavigateView]);

  // --- HELPER: Load Project Files ---
  // --- HELPER: Load Project Files (Moved to useProjectFiles) ---

  // --- CORE: Create Tab Logic ---
  const debouncedOutlineUpdate = useCallback(
    debounce((content: string) => {
      setOutlineSource(content);
    }, 1000),
    [],
  );

  const handleTabChange = useCallback(
    (newId: string) => {
      // Sync content from Monaco before switching
      const currentId = activeTabId;
      if (currentId && editorRef.current) {
        try {
          const currentContent = editorRef.current.getValue();
          latestEditorSourceRef.current = {
            documentId: currentId,
            source: currentContent,
          };
          updateTabContent(currentId, currentContent);
        } catch (e) {
          /* ignore */
        }
      }

      setActiveTab(newId);
      latestEditorSourceRef.current = null;

      // Update outline source for new tab (clearing stale outline on empty/non-editor tabs)
      const newTab = tabs.find((t) => t.id === newId);
      setOutlineSource(
        newTab?.type === "editor" ? (newTab.content ?? "") : "",
      );
    },
    [activeTabId, tabs, updateTabContent, setActiveTab],
  );

  const createTabWithContent = useCallback(
    async (code: string, defaultTitle: string = "Untitled.tex") => {
      try {
        let filePath: string | null = null;
        try {
          const { save } = await import("@tauri-apps/plugin-dialog");
          filePath = await save({
            defaultPath: defaultTitle,
            filters: [{ name: "LaTeX Document", extensions: ["tex"] }],
          });
        } catch (e) {
          console.warn("Tauri dialog failed, using fallback:", e);
          filePath = "/mock/" + defaultTitle;
        }

        if (!filePath) return;

        try {
          const { writeTextFile } = await import("@tauri-apps/plugin-fs");
          await writeTextFile(filePath, code);
        } catch (e) {
          console.warn("Tauri write failed, continuing in memory:", e);
        }

        const normalizedPath = filePath.replace(/\\/g, "/");
        const lastSlashIndex = normalizedPath.lastIndexOf("/");
        const parentDir = normalizedPath.substring(0, lastSlashIndex);
        const fileName = normalizedPath.substring(lastSlashIndex + 1);

        if (parentDir && parentDir !== "/mock") {
          setRootPath(parentDir);
          try {
            // We use reloadProjectFiles directly here or wrap it if needed.
            // loadProjectFiles is async, so we just call it.
            reloadProjectFiles([parentDir]);
          } catch (e) {}
          setActiveActivity("database");
          setIsSidebarOpen(true);
          addToRecent(parentDir);
        }

        // Open the new tab
        openTab({
          id: filePath!,
          title: fileName,
          type: "editor",
          content: code,
          language: "latex",
          isDirty: false,
        });
        setActiveView("editor");
      } catch (e) {
        console.error("Failed to create file:", e);
        console.error("Failed to create file: " + String(e));
      }
    },
    [handleTabChange],
  );

  const handleCreateEmpty = useCallback(() => {
    createTabWithContent("", "Untitled.tex");
  }, [createTabWithContent]);

  const handleRequestNewFile = useCallback(() => {
    const existing = tabs.find((t) => t.type === "start-page");
    if (existing) {
      setActiveTab(existing.id);
    } else {
      openTab({
        id: `start-${Date.now()}`,
        title: "Start Page",
        type: "start-page",
      });
    }
  }, [tabs, setActiveTab, openTab]);

  const handleCreateFromTemplate = useCallback(
    (code: string, defaultFilename?: string) =>
      createTabWithContent(code, defaultFilename ?? "Untitled.tex"),
    [createTabWithContent],
  );

  const handleOpenTemplateModal = useCallback((templateId?: string) => {
    setSelectedTemplateId(templateId ?? null);
    setShowTemplateModal(true);
  }, []);

  const handleCreateTemplate = useCallback(
    (
      template: Template,
      language: TemplateLanguage,
      values: TemplateFieldValues,
    ) => {
      void handleCreateFromTemplate(
        applyTemplateFields(template, language, values),
        template.defaultFilename[language],
      );
      setShowTemplateModal(false);
    },
    [handleCreateFromTemplate],
  );

  const loadCollectionIntoWorkspace = useCallback(async (collectionName: string) => {
    const store = useDatabaseStore.getState();
    const nextLoaded = store.loadedCollections.includes(collectionName)
      ? store.loadedCollections
      : [...store.loadedCollections, collectionName];
    if (nextLoaded !== store.loadedCollections) {
      await store.setLoadedCollections(nextLoaded);
    } else {
      await store.fetchResourcesForLoadedCollections();
    }
    await store.selectCollection(collectionName).catch((error) => {
      console.warn("Failed to select collection:", error);
    });
    useTypedMetadataStore.getState().clearAllLookupData();
    void useTypedMetadataStore
      .getState()
      .loadAllLookupData(collectionName)
      .catch(console.error);
  }, []);

  const handleOpenRecentProject = useCallback(
    async (path: string) => {
      const { stat } = await import("@tauri-apps/plugin-fs");
      const info = await stat(path).catch(() => null);
      if (!info?.isDirectory) {
        removeRecentProject(path);
        notifications.show({
          color: "red",
          title: i18n.t("startPage.recentOpenFailedTitle"),
          message: i18n.t("startPage.recentOpenFailedMessage", {
            path,
            message: i18n.t("startPage.folderNotFound", {
              defaultValue: "The folder no longer exists.",
            }),
          }),
        });
        return;
      }

      try {
        await handleOpenRecent(path);
        const store = useDatabaseStore.getState();
        await store.fetchCollections();
        const collectionsNow = useDatabaseStore.getState().collections;
        const normalized = normalizeFsPath(path);
        const existing = collectionsNow.find(
          (collection) =>
            collection.path && normalizeFsPath(collection.path) === normalized,
        );
        let collectionName = existing?.name;
        if (!collectionName) {
          collectionName = uniqueCollectionName(path, collectionsNow);
          useDatabaseStore.setState({ error: null });
          await useDatabaseStore.getState().importFolder(path, collectionName);
          const importError = useDatabaseStore.getState().error;
          if (importError) throw new Error(importError);
        }
        if (collectionName) {
          await loadCollectionIntoWorkspace(collectionName);
        }
        setIsSidebarOpen(true);
        setActiveActivity("database");
        setShowDatabasePanel(true);
        notifications.show({
          color: "green",
          title: i18n.t("startPage.recentOpenedTitle"),
          message: i18n.t("startPage.recentOpenedMessage", {
            name: folderLabel(path),
          }),
        });
      } catch (error) {
        notifications.show({
          color: "red",
          title: i18n.t("startPage.recentOpenFailedTitle"),
          message: i18n.t("startPage.recentOpenFailedMessage", {
            path,
            message: error instanceof Error ? error.message : String(error),
          }),
        });
      }
    },
    [handleOpenRecent, loadCollectionIntoWorkspace, removeRecentProject],
  );

  const handleDatabaseCreated = useCallback(
    async (name: string) => {
      await loadCollectionIntoWorkspace(name);
      setIsSidebarOpen(true);
      setActiveActivity("database");
      setShowDatabasePanel(true);
      notifications.show({
        color: "green",
        title: i18n.t("startPage.databaseCreatedTitle"),
        message: i18n.t("startPage.databaseCreatedMessage", { name }),
      });
    },
    [loadCollectionIntoWorkspace],
  );

  const handleCreateDatabase = useCallback(() => {
    setNewDatabaseModalOpen(true);
  }, []);

  const handleOpenFolderAsDatabase = useCallback(async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title: i18n.t("startPage.selectFolderAsDatabase"),
      });
      if (!selected || typeof selected !== "string") return;
      await handleOpenRecentProject(selected);
    } catch (error) {
      notifications.show({
        color: "red",
        title: i18n.t("startPage.recentOpenFailedTitle"),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [handleOpenRecentProject]);

  const handleOpenPreambleLibrary = useCallback(
    (preambleId?: string, resourceId?: string) => {
      if (activeViewRef.current !== "preambles") {
        syncActiveEditorContent();
        const focus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
        preambleOrigin.current = {
          view: activeViewRef.current,
          activity: activeActivity,
          sidebarOpen: isSidebarOpen,
          focus,
          focusKey: focus?.dataset.preambleEntry,
        };
      }
      setPreambleRequest((previous) => ({
        id: preambleId,
        resourceId,
        key: (previous?.key ?? 0) + 1,
      }));
      handleNavigateView("preambles");
    },
    [activeActivity, handleNavigateView, isSidebarOpen, syncActiveEditorContent],
  );

  const handleOpenStartPageTool = useCallback(
    (tool: StartPageTool) => {
      switch (tool) {
        case "preambles":
          handleOpenPreambleLibrary();
          break;
        case "bibliography":
          handleNavigateView("bibliography-workspace");
          break;
        case "packages":
          handleNavigateView("package-studio");
          break;
        case "tags":
          handleNavigateView("tag-studio");
          break;
        case "settings":
          handleToggleSidebar("settings");
          break;
        case "search":
          handleToggleSidebar("search");
          break;
      }
    },
    [handleNavigateView, handleOpenPreambleLibrary, handleToggleSidebar],
  );

  // Metadata forms can ask for the preamble library without a callback chain.
  useEffect(() => {
    if (!activeView.startsWith("wizard-")) {
      const prefillState = useWizardPrefillStore.getState();
      if (prefillState.wizard !== null) prefillState.setPrefill(null);
    }
  }, [activeView]);

  useEffect(() => {
    const handleOpenPreambles = (event: Event) => {
      const detail = (event as CustomEvent<import("./components/preambles/FilePreambleField").OpenPreamblesDetail>).detail;
      handleOpenPreambleLibrary(detail?.preambleId, detail?.resourceId);
    };
    window.addEventListener("datatex:open-preambles", handleOpenPreambles);
    return () =>
      window.removeEventListener(
        "datatex:open-preambles",
        handleOpenPreambles,
      );
  }, [handleOpenPreambleLibrary]);

  const handleBackFromPreambles = useCallback(() => {
    const origin = preambleOrigin.current;
    preambleOrigin.current = null;
    setReturnToCompilation(origin?.view === "settings");
    if (origin) {
      setActiveActivity(origin.activity);
      setIsSidebarOpen(origin.sidebarOpen);
      returningPreambleFocus.current = { element: origin.focus, key: origin.focusKey };
    }
    applyActiveView(origin?.view ?? "editor");
  }, []);

  useEffect(() => {
    if (activeView === "preambles" || !returningPreambleFocus.current) return;
    const { element, key } = returningPreambleFocus.current;
    returningPreambleFocus.current = null;
    const frame = requestAnimationFrame(() => {
      if (element?.isConnected) element.focus();
      else if (key) Array.from(document.querySelectorAll<HTMLElement>("[data-preamble-entry]"))
        .find((control) => control.dataset.preambleEntry === key)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [activeView]);

  // --- File Handlers (Moved to useProjectFiles) ---

  const handleCloseTab = useCallback(
    async (id: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();

      const tab = tabs.find((t) => t.id === id);
      if (tab && tab.isDirty) {
        setTabToCloseId(id);
        setUnsavedChangesModalOpen(true);
        return;
      }

      // Use store's closeTab - it handles everything
      const closed = closeTabStore(id);
      if (!closed) {
      }
    },
    [tabs, closeTabStore],
  );

  const handleConfirmSave = useCallback(async () => {
    if (tabToCloseId) {
      const saved = await handleSave(tabToCloseId);
      if (saved) {
        closeTabStore(tabToCloseId);
        setUnsavedChangesModalOpen(false);
        setTabToCloseId(null);
      }
    }
  }, [tabToCloseId, handleSave, closeTabStore]);

  const handleConfirmDiscard = useCallback(() => {
    if (tabToCloseId) {
      closeTabsById([tabToCloseId]);
      setUnsavedChangesModalOpen(false);
      setTabToCloseId(null);
    }
  }, [tabToCloseId, closeTabsById]);

  const handleCancelClose = useCallback(() => {
    setUnsavedChangesModalOpen(false);
    setTabToCloseId(null);
  }, []);

  const handleOpenFileNode = useCallback(
    async (node: FileSystemNode) => {
      if (node.type === "folder") return;
      markPerf("open:action", { path: node.path });

      // Check if already open
      if (tabs.some((t) => t.id === node.path)) {
        setActiveTab(node.path);
        return;
      }

      // Check if this is a .dtex file
      const isDtexFile = node.path.toLowerCase().endsWith(".dtex");

      if (isDtexFile) {
        // Handle .dtex file opening
        try {
          const { DtexService } = await import("./services/dtexService");
          const dtexFile = await DtexService.parse(node.path);

          // Check if source database exists in collections
          // Match by DB name, DB path, OR if the file's collection matches a loaded collection
          const dbExists = collections.some(
            (c) =>
              c.name === dtexFile.database.name ||
              c.path === dtexFile.database.path ||
              (dtexFile.database.collection &&
                c.name === dtexFile.database.collection),
          );

          if (dbExists) {
            // Database exists - open file normally
            openTab({
              id: node.path,
              title: node.name,
              type: "editor",
              content: dtexFile.content.latex,
              language: "my-latex",
              isDirty: false,
              isDtexFile: true,
              dtexMetadata: dtexFile.metadata,
              metadataDirty: false,
              dtexData: dtexFile,
            });

            // Auto-open Resource Inspector to show metadata
            setShowRightSidebar(true);
          } else {
            // Database not found - show import modal
            setDtexImportModal({
              opened: true,
              dtexFile,
              filePath: node.path,
            });
          }
        } catch (e) {
          console.error("Failed to load .dtex file:", e);
          // Fallback: try to open as plain text
          try {
            const { readTextFile } = await import("@tauri-apps/plugin-fs");
            const content = await readTextFile(node.path);
            openTab({
              id: node.path,
              title: node.name,
              type: "editor",
              content,
              language: "latex",
              isDirty: false,
            });
          } catch (e2) {
            openTab({
              id: node.path,
              title: node.name,
              type: "editor",
              content: `Error reading file: ${String(e2)}`,
              language: "latex",
            });
          }
        }
      } else {
        // Handle regular tex/text files
        markPerf("open:read:start", { path: node.path });
        let content = "";
        try {
          const { readTextFile } = await import("@tauri-apps/plugin-fs");
          content = await readTextFile(node.path);
        } catch (e) {
          content = `Error reading file: ${String(e)}`;
        }
        markPerf("open:read:end", { chars: content.length });

        openTab({
          id: node.path,
          title: node.name,
          type: "editor",
          content,
          language: "latex",
        });
        markPerf("open:tab:set", { path: node.path });
      }
    },
    [tabs, setActiveTab, openTab, setShowRightSidebar],
  );

  const handleCloseTabs = useCallback(
    (ids: string[]) => {
      closeTabsById(ids);
    },
    [closeTabsById],
  );

  const handleEditorChange = useCallback(
    (id: string, val: string) => {
      if (editorSurfaceActiveRef.current && editorRef.current) {
        latestEditorSourceRef.current = { documentId: id, source: val };
      }
      // Access store directly to avoid dependency on 'tabs'
      const { tabs } = useTabsStore.getState();
      const tab = tabs.find((t) => t.id === id);

      if (tab && !tab.isDirty) {
        // This fires only for the first edit after a successful save. A
        // debounce here creates a window where closing the tab loses data.
        useTabsStore.getState().markDirty(id, true);
      }

      if (activeActivity === "outline") {
        debouncedOutlineUpdate(val);
      }
    },
    [activeActivity, debouncedOutlineUpdate],
  );

  // --- FIX: Update structure on view change ---
  const handleOpenDatabase = useCallback(() => {
    applyActiveView("database");
    setActiveActivity("database");
    setIsSidebarOpen(true);
    setShowDatabasePanel(true);
  }, []);

  const handleOpenPackageStudioBuilder = useCallback(
    (builderId?: string) => {
      syncActiveEditorContent();
      if (builderId) setActivePackageStudioBuilderId(builderId);
      setActiveActivity("packages");
      setActiveView("package-studio");
      setIsSidebarOpen(true);
    },
    [syncActiveEditorContent],
  );
  // The exam generator is not implemented yet. It is deliberately not passed
  // to the start page, which renders the card as "coming soon" instead of a
  // button that silently does nothing. Pass a real handler here once it ships.

  useEffect(() => {
    if (activeActivity !== "outline") return;
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab || tab.type !== "editor") {
      setOutlineSource("");
      return;
    }
    if (latestEditorSourceRef.current?.documentId === activeTabId) {
      setOutlineSource(latestEditorSourceRef.current.source);
      return;
    }
    setOutlineSource(tab.content ?? "");
  }, [activeActivity, activeTabId, tabs]);

  // Global keyboard shortcuts configured in Settings.
  useEffect(() => {
    if (creator) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // A focused editor, input or dialog may already have handled the key.
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(".stoicheia-scope")) return;
      const inMonaco = Boolean(target?.closest(".monaco-editor"));
      const inEditableOrDialog = Boolean(
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog']",
        ),
      );
      const hasModifier = e.ctrlKey || e.altKey || e.metaKey;
      // Keep typing intact: inside inputs and dialogs only modifier shortcuts run.
      const keys = useSettingsStore.getState().settings.shortcuts;
      const shortcut = getShortcutFromEvent(e);
      const matches = (action: string) => {
        const configured = keys[action];
        if (!configured) return false;
        if (shortcut === configured) return true;
        // Keep Latin shortcuts available when writing Greek text.
        return hasModifier && /^\p{Script=Greek}$/u.test(e.key) && /^Key[A-Z]$/.test(e.code) &&
          shortcut.slice(0, -1) + e.code.slice(3) === configured;
      };
      if (inEditableOrDialog && !hasModifier &&
          !(inMonaco && (matches("compilation.build") || matches("editor.toggleSolution")))) return;

      if (matches("view.openSettings")) {
        e.preventDefault();
        handleToggleSidebar("settings");
        return;
      }
      if (matches("view.toggleSidebar")) {
        e.preventDefault();
        setIsSidebarOpen((previous) => !previous);
        return;
      }
      if (matches("file.newTemplate")) {
        e.preventDefault();
        setShowTemplateModal(true);
        return;
      }
      if (matches("start.newDatabase")) {
        e.preventDefault();
        handleCreateDatabase();
        return;
      }
      if (matches("start.openFolderAsDatabase")) {
        e.preventDefault();
        void handleOpenFolderAsDatabase();
        return;
      }
      if (activeViewRef.current === "settings") {
        if (matches("file.save") || matches("compilation.build")) e.preventDefault();
        return;
      }
      if (matches("editor.toggleSolution") && canSolve && editorSurfaceActiveRef.current &&
          !e.getModifierState("AltGraph") && !target?.closest("[role='dialog']") && (!inEditableOrDialog || inMonaco) &&
          (hasModifier || /^F\d+$/.test(e.key))) {
        e.preventDefault();
        if (!e.repeat) changeSolutionMode(false);
        return;
      }
      if (matches("compilation.build")) {
        e.preventDefault();
        void compileActiveFile();
        return;
      }
      if (matches("editor.find")) {
        e.preventDefault();
        commandEditor()?.getAction?.("actions.find")?.run?.();
        return;
      }
      if (matches("editor.replace")) {
        e.preventDefault();
        commandEditor()
          ?.getAction?.("editor.action.startFindReplaceAction")
          ?.run?.();
        return;
      }
      if (matches("file.saveAll")) {
        e.preventDefault();
        const dirty = useTabsStore
          .getState()
          .tabs.filter((tab) => tab.type === "editor" && tab.isDirty);
        void Promise.all(dirty.map((tab) => handleSave(tab.id)));
        return;
      }
      if (matches("file.closeTab")) {
        e.preventDefault();
        const activeId = useTabsStore.getState().activeTabId;
        void handleCloseTab(activeId);
        return;
      }
      if (matches("file.save")) {
        // Monaco registers its own save command from the same setting.
        if (inMonaco) return;
        e.preventDefault();
        handleSaveFromActiveSurface();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [creator, handleToggleSidebar, handleSave, handleSaveFromActiveSurface, handleCloseTab, compileActiveFile, commandEditor,
    canSolve, changeSolutionMode, handleCreateDatabase, handleOpenFolderAsDatabase]);

  // Auto SyncTeX forward when "scroll sync" is enabled. Cursor moves are
  // throttled, then debounced so typing does not spam synctex commands.
  const scrollSyncRef = useRef(false);
  scrollSyncRef.current = Boolean(settings.pdfViewer.scrollSync);
  const syncTexForwardRef = useRef<
    ((line: number, column: number) => Promise<void>) | null
  >(null);
  const syncTexTimerRef = useRef<number | null>(null);
  // Throttled cursor position update - uses store directly, no App re-render
  const handleCursorChange = useCallback(
    throttle((line: number, column: number) => {
      // Use store directly - does not trigger App.tsx re-render
      useCursorStore.getState().setCursor(line, column);
      if (!scrollSyncRef.current) return;
      if (syncTexTimerRef.current !== null) {
        window.clearTimeout(syncTexTimerRef.current);
      }
      syncTexTimerRef.current = window.setTimeout(() => {
        syncTexTimerRef.current = null;
        void syncTexForwardRef.current?.(line, column);
      }, 450);
    }, 100),
    [],
  );
  // Automatic scroll sync must not reopen an explicitly hidden preview.
  syncTexForwardRef.current = managed && !workspace.visible.includes("pdf") ? null : handleSyncTexForward;
  useEffect(() => () => {
    handleCursorChange.cancel();
    if (syncTexTimerRef.current !== null) {
      window.clearTimeout(syncTexTimerRef.current);
      syncTexTimerRef.current = null;
    }
  }, [activeTab?.id, pdfRefreshTrigger, settings.pdfViewer.scrollSync, handleCursorChange]);

  const handleRevealLine = useCallback(
    (line: number) => {
      if (!Number.isFinite(line)) return;
      const targetLine = Math.max(1, Math.floor(line));
      if (activeView !== "editor" && activeView !== "database") {
        setActiveView("editor");
      }
      if (managed) revealPane("source");
      const jump = () => {
        const editor = editorRef.current;
        if (!editor) return false;
        const maxLine = editor.getModel?.()?.getLineCount?.() ?? targetLine;
        const clampedLine = Math.max(1, Math.min(targetLine, maxLine));
        editor.revealLineInCenter(clampedLine);
        editor.setPosition({ column: 1, lineNumber: clampedLine });
        editor.focus();
        return true;
      };
      if (!jump()) {
        window.requestAnimationFrame(() => {
          jump();
        });
      }
    },
    [activeView, managed, revealPane],
  );

  const handleInsertSnippet = useCallback((code: string) => {
    const editor = commandEditor();
    if (editor) {
      const sel = editor.getSelection();
      const op = {
        range: sel || {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 1,
        },
        text: code,
        forceMoveMarkers: true,
      };
      editor.executeEdits("wizard", [op]);
      editor.focus();
    }
  }, [commandEditor]);

  const insertionEditor = useCallback((view: "editor" | "package-studio") => {
    const visible = view === "editor" ? editorSurfaceActiveRef.current : activeViewRef.current === view;
    return visible && !insertionBlocked.current ? editorRef.current : null;
  }, []);

  const handleAddBasketToDocument = useCallback(
    async (items: InsertBasketItem[]) => {
      const editor = insertionEditor("editor");
      const destination = editor && basketDestination(editor, items);
      if (!destination || destination.target !== activeTabId) throw Error(i18n.t("database.basket.targetChanged"));
      const { quickInsert } = await import("./services/quickInsert");
      return quickInsert(destination, items, {
        defaultEngine: resolveLatexEngine(settings.texEngine).command,
        defaultPreamble: settings.compilation.defaultFilePreamble || "auto",
      }, insertionEditor, (target, basket) => {
        const session: StudioSession = studioSessions.current.get(target) ?? { drafts: {} };
        session.drafts.basket = basket;
        studioSessions.current.set(target, session);
        handleOpenPackageStudioBuilder("tables");
      });
    },
    [activeTabId, handleOpenPackageStudioBuilder, insertionEditor, settings.texEngine, settings.compilation.defaultFilePreamble],
  );

  const captureDraftTarget = useCallback(() => {
    const editor = insertionEditor("editor");
    if (!editor || !studioSelection.current) return;
    return draftDestination(editor, studioSelection.current, () => insertionEditor("editor"));
  }, [insertionEditor]);

  const handleOpenBasketPreview = useCallback(() => {
    setInspectorOpen(true);
    setBasketPreviewRequest((request) => request + 1);
  }, [setInspectorOpen]);

  // Selections belong to the database. A changed destination requires confirmation at insert time.
  useEffect(() => {
    let active = true;
    let revision = 0;
    const restore = async () => {
      const request = ++revision;
      const path = await invoke<string>("get_db_path").catch(() => "");
      if (active && request === revision) {
        useInsertBasketStore.getState().restore(path);
        useFavoriteResourceStore.getState().restore(path);
      }
    };
    const subscription = listen("datatex:database-changed", restore).catch(() => undefined);
    void subscription.then(() => { if (active) void restore(); });
    return () => {
      active = false;
      void subscription.then(unlisten => unlisten?.());
    };
  }, []);

  const checkStudioSource = useCallback<StudioHost["check"]>((path, source, external) => {
    const state = useTabsStore.getState();
    const tab = state.getTabById(path);
    return activeViewRef.current === "package-studio" && state.activeTabId === path &&
      tab?.type === "editor" && !tab.solutionMode?.locked && (tab.content ?? "") === source &&
      editorRef.current?.getValue() === source && (!external || !state.getTabById(external));
  }, []);

  const applyStudioSource = useCallback<StudioHost["apply"]>((path, source, edits, focus) => {
    if (!checkStudioSource(path, source)) return false;
    const editor = editorRef.current;
    const model = editor.getModel();
    if (!model || !studioSelection.current) return false;
    if (focus && (focus.documentId !== path || focus.source !== source)) return false;
    if (!executeStudioEdits(editor, studioSelection.current, source, edits, focus)) return false;
    if (edits.length) {
      const next = editor.getValue();
      updateTabContent(path, next);
      markDirty(path, true);
      latestEditorSourceRef.current = { documentId: path, source: next };
      const selection = editor.getSelection();
      const toByte = (position: unknown) => stringIndexToUtf8ByteOffset(next, model.getOffsetAt(position));
      setPackageStudioSourceFocus({
        documentId: path, source: next, cursorByte: toByte(editor.getPosition()),
        selectionStartByte: toByte(selection.getStartPosition()), selectionEndByte: toByte(selection.getEndPosition()),
      });
    }
    return true;
  }, [checkStudioSource, markDirty, updateTabContent]);

  const handleInsertFromPackageStudio = useCallback(
    (code: string) => {
      setActiveView("editor");
      handleInsertSnippet(code);
    },
    [handleInsertSnippet],
  );

  const getPackageStudioEditorContext = useCallback(
    (message: string) => {
      const tabsState = useTabsStore.getState();
      const tab = tabsState.tabs.find(
        (item) => item.id === tabsState.activeTabId,
      );

      if (!tab || tab.type !== "editor") {
        notifications.show({
          title: "Package Studio",
          message,
          color: "yellow",
        });
        return null;
      }

      const source =
        activeView === "editor" &&
        tab.id === tabsState.activeTabId &&
        editorRef.current
          ? editorRef.current.getValue()
          : tab.content || "";

      return { source, tabId: tab.id };
    },
    [activeView],
  );

  const applyPackageStudioPlanToEditor = useCallback(
    (
      plan: PackageEditPlan,
      source: string,
      tabId: string,
      noEditColor: "blue" | "yellow" = "blue",
      focus: PackageStudioSourceFocus | null = null,
    ) => {
      if (useTabsStore.getState().getTabById(tabId)?.solutionMode?.locked) {
        notifications.show({ color: "yellow", message: i18n.t("solution.locked") });
        return false;
      }
      if (plan.edits.length === 0) {
        notifications.show({
          title: plan.title,
          message: plan.summary,
          color: noEditColor,
        });
        if (activeView !== "package-studio") setActiveView("editor");
        return false;
      }

      setActiveTab(tabId);
      const keepPackageStudioOpen = activeView === "package-studio";
      if (keepPackageStudioOpen) {
        if (!applyStudioSource(tabId, source, plan.edits, focus)) return false;
      } else {
        setActiveView("editor");

        window.setTimeout(() => {
          const current = useTabsStore.getState();
          if (current.activeTabId !== tabId || current.getTabById(tabId)?.solutionMode?.locked) return;
          const editor = editorRef.current;
          if (!editor || editor.getValue() !== source) {
            const nextContent = applyPackageTextEdits(source, plan.edits);
            updateTabContent(tabId, nextContent);
            markDirty(tabId, true);
            if (editor) {
              editor.setValue(nextContent);
              editor.focus();
            }
            return;
          }

          editor.executeEdits(
            "package-studio",
            plan.edits.map((edit) => ({
              range: {
                startLineNumber: edit.range.start.line,
                startColumn: edit.range.start.column,
                endLineNumber: edit.range.end.line,
                endColumn: edit.range.end.column,
              },
              text: edit.replacement,
              forceMoveMarkers: true,
            })),
          );
          const nextContent = editor.getValue();
          updateTabContent(tabId, nextContent);
          markDirty(tabId, true);
          editor.focus();
        }, 80);
      }

      notifications.show({
        title: plan.title,
        message: plan.summary,
        color: "green",
      });

      return true;
    },
    [activeView, applyStudioSource, markDirty, setActiveTab, updateTabContent],
  );

  const reviewPackageStudioPlan = useCallback(
    (
      plan: PackageEditPlan,
      source: string,
      tabId: string,
      targetFilePath: string,
      noEditColor: "blue" | "yellow" = "blue",
    ) => {
      if (plan.edits.length === 0) {
        return applyPackageStudioPlanToEditor(
          plan,
          source,
          tabId,
          noEditColor,
        );
      }

      setPendingPackageStudioEditReview({
        plan,
        source,
        tabId,
        targetFilePath,
        noEditColor,
      });
      setActiveView("package-studio");
      notifications.show({
        title: "Package Studio",
        message: "Review the source changes before applying them.",
        color: "blue",
      });
      return true;
    },
    [applyPackageStudioPlanToEditor],
  );

  const handleDismissPendingPackageStudioEditReview = useCallback(() => {
    setPendingPackageStudioEditReview(null);
  }, []);

  const handleApplyPendingPackageStudioEditReview = useCallback((focus?: PackageStudioSourceFocus) => {
    if (!pendingPackageStudioEditReview) return false;

    const tabsState = useTabsStore.getState();
    const targetTab = tabsState.tabs.find(
      (tab) => tab.id === pendingPackageStudioEditReview.tabId,
    );

    if (!targetTab || targetTab.type !== "editor") {
      notifications.show({
        title: "Package Studio",
        message: "The target editor tab is no longer open.",
        color: "red",
      });
      setPendingPackageStudioEditReview(null);
      return false;
    }

    const currentSource =
      tabsState.activeTabId === pendingPackageStudioEditReview.tabId &&
      activeView === "editor" &&
      editorRef.current
        ? editorRef.current.getValue()
        : targetTab.content || "";

    if (currentSource !== pendingPackageStudioEditReview.source) {
      notifications.show({
        title: "Package Studio",
        message:
          "The document changed after the review was created. Generate the package change again.",
        color: "yellow",
      });
      setPendingPackageStudioEditReview(null);
      return false;
    }

    const applied = applyPackageStudioPlanToEditor(
      pendingPackageStudioEditReview.plan,
      pendingPackageStudioEditReview.source,
      pendingPackageStudioEditReview.tabId,
      pendingPackageStudioEditReview.noEditColor,
      focus,
    );
    setPendingPackageStudioEditReview(null);
    return applied;
  }, [
    activeView,
    applyPackageStudioPlanToEditor,
    pendingPackageStudioEditReview,
  ]);

  const handleReviewPackageStudioEditPlan = useCallback(
    (plan: PackageEditPlan, source: string, targetFilePath: string) => {
      const tabsState = useTabsStore.getState();
      const targetTab = tabsState.tabs.find(
        (tab) => tab.type === "editor" && tab.id === targetFilePath,
      );

      if (!targetTab) {
        notifications.show({
          title: "Package Studio",
          message: "The target editor tab is no longer open.",
          color: "yellow",
        });
        return false;
      }

      const currentSource =
        tabsState.activeTabId === targetTab.id &&
        activeView === "editor" &&
        editorRef.current
          ? editorRef.current.getValue()
          : targetTab.content || "";
      if (currentSource !== source) {
        notifications.show({
          title: "Package Studio",
          message:
            "The target document changed before the review was created. Generate the change again.",
          color: "yellow",
        });
        return false;
      }

      return reviewPackageStudioPlan(
        plan,
        source,
        targetTab.id,
        targetFilePath,
        "blue",
      );
    },
    [activeView, reviewPackageStudioPlan],
  );

  const handleFixPackageDiagnosticFromPackageStudio = useCallback(
    async (diagnostic: PackageDiagnostic) => {
      const context = getPackageStudioEditorContext(
        "Open a LaTeX document before fixing a package diagnostic.",
      );
      if (!context) return;

      try {
        let plan: PackageEditPlan | null = null;

        if (
          diagnostic.code === "package-conflict-color-xcolor" ||
          diagnostic.code === "obsolete-package-epsfig" ||
          diagnostic.code === "package-conflict-subfigure-subcaption"
        ) {
          if (!diagnostic.packageId) return;
          plan = await planRemovePackage({
            source: context.source,
            revision: Date.now(),
            packageId: diagnostic.packageId,
          });
        } else if (diagnostic.code === "package-order-hyperref-late") {
          plan = await planMovePackage({
            source: context.source,
            revision: Date.now(),
            packageId: "hyperref",
            target: "latePreamble",
          });
        } else if (
          diagnostic.code === "package-order-cleveref-after-hyperref"
        ) {
          plan = await planMovePackage({
            source: context.source,
            revision: Date.now(),
            packageId: "cleveref",
            target: "afterPackage",
            afterPackageId: "hyperref",
          });
        }

        if (!plan) {
          notifications.show({
            title: "Package Studio",
            message: "No automatic fix is available for this diagnostic yet.",
            color: "blue",
          });
          return;
        }

        reviewPackageStudioPlan(
          plan,
          context.source,
          context.tabId,
          context.tabId,
          plan.diagnostics.some(
            (item) => item.severity === "warning" || item.severity === "error",
          )
            ? "yellow"
            : "blue",
        );
      } catch (caught) {
        console.error("Failed to create package diagnostic fix plan:", caught);
        notifications.show({
          title: "Package Studio",
          message: String(caught),
          color: "red",
        });
      }
    },
    [getPackageStudioEditorContext, reviewPackageStudioPlan],
  );

  const handleApplyBuilderConfigurationFromPackageStudio = useCallback(
    async (configuration: BuilderConfigurationDraft) => {
      const context = getPackageStudioEditorContext(
        "Open a LaTeX document before changing a package configuration.",
      );
      if (!context) return;

      try {
        const plan = await planApplyBuilderConfiguration({
          ...configuration,
          source: context.source,
          revision: Date.now(),
        });

        reviewPackageStudioPlan(
          plan,
          context.source,
          context.tabId,
          context.tabId,
          plan.diagnostics.some(
            (diagnostic) =>
              diagnostic.severity === "warning" ||
              diagnostic.severity === "error",
          )
            ? "yellow"
            : "blue",
        );
      } catch (caught) {
        console.error("Failed to apply builder configuration plan:", caught);
        notifications.show({
          title: "Package Studio",
          message: String(caught),
          color: "red",
        });
      }
    },
    [getPackageStudioEditorContext, reviewPackageStudioPlan],
  );

  const handleRevealPackageStudioSourceLine = useCallback(
    (line: number) => {
      setActiveView("editor");
      handleRevealLine(line);
    },
    [handleRevealLine],
  );

  const handleEditorDidMount = useCallback(
    (editor: any, monaco: any) => {
      editorRef.current = editor;
      studioSelection.current = monaco.Selection;
      const mountedDocumentId = useTabsStore.getState().activeTabId;
      if (mountedDocumentId) {
        latestEditorSourceRef.current = {
          documentId: mountedDocumentId,
          source: editor.getValue(),
        };
      }
      configureLatexMonaco(monaco);
      // settings is a dependency here
      monaco.editor.setTheme(settings.editor.theme);
    },
    [settings.editor.theme],
  );

  /* PDF -> Editor (Inverse) - commented out, SyncTeX integration moved to ResourceInspector
  const _handleSyncTexInverse = useCallback(async (page: number, x: number, y: number) => {
      if (!activeTab || !activeTab.id || !isTexFile) return;

      try {
          const texPath = activeTab.id;
          const pdfPath = texPath.replace(/\\.tex$/i, '.pdf');
          const lastSlash = texPath.lastIndexOf(texPath.includes('\\\\') ? '\\\\' : '/');
          const cwd = texPath.substring(0, lastSlash);

          const args = [
              "edit",
              "-o", `${page}:${x}:${y}:${pdfPath}`
          ];

          const result = await invoke<string>('run_synctex_command', { args, cwd });
          const lineMatch = result.match(/Line:(\\d+)/);

          if (lineMatch) {
              const line = parseInt(lineMatch[1], 10);
              
              if (isNaN(line) || line < 1) {
                  setCompileError("SyncTeX returned invalid line number.");
                  return;
              }
              
              handleRevealLine(line);
          } else {
              setCompileError("SyncTeX inverse sync failed. Could not find corresponding line.");
          }

      } catch (e) {
          console.error("SyncTeX Inverse Failed:", e);
          const errorMsg = String(e);
          if (errorMsg.includes('synctex.gz')) {
              setCompileError("SyncTeX file not found. Please recompile your document with SyncTeX enabled.");
          } else {
              setCompileError("SyncTeX inverse search failed: " + errorMsg);
          }
      }
  }, [activeTab, isTexFile, handleRevealLine]);
  */

  // --- Word Count Logic ---
  const handleWordCount = useCallback(async () => {
    if (!activeTab || !activeTab.id || !isTexFile || wordCountLoading) return;

    const texPath = activeTab.id;
    const lastSlash = texPath.lastIndexOf(
      texPath.includes("\\") ? "\\" : "/",
    );
    const cwd = lastSlash >= 0 ? texPath.substring(0, lastSlash) : "";

    setWordCountError(null);
    setWordCountLoading(true);
    setShowWordCount(true);

    try {
      if (activeTab.isDirty) {
        const saved = await handleSave(activeTab.id, {
          skipCompileOnSave: true,
        });
        if (!saved) {
          throw new Error(i18n.t("statusBar.wordCountSaveFailed"));
        }
      }

      const args = ["-brief", "-total", texPath];
      const result = await invoke<string>("run_texcount_command", {
        args,
        cwd,
      });
      setWordCountResult(result);
    } catch (e) {
      console.error("Word count failed:", e);
      setWordCountError(e instanceof Error ? e.message : String(e));
    } finally {
      setWordCountLoading(false);
    }
  }, [activeTab, isTexFile, handleSave, wordCountLoading]);

  // --- Handlers (DB) ---

  const handleOpenFileFromTable = useCallback(
    (path: string) => {
      if (/\.(?:tex|dtex|sty|cls|bib|dtx|ins)$/i.test(path)) {
        void loadLocalMonaco().catch(() => {});
      }
      // Adapt path to FileSystemNode
      const node: FileSystemNode = {
        id: path,
        name: path.split(/[/\\]/).pop() || path,
        type: "file",
        path: path,
        children: [],
      };
      handleOpenFileNode(node);

      // Auto-open Resource Inspector when file selected from Table
      setShowRightSidebar(true);
    },
    [handleOpenFileNode],
  );

  useEffect(() => {
    let cancelled = false;
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const preload = () => {
      if (cancelled) return;
      preloadLocalMonaco();
      // The first pdfium call binds the native library; paying it here keeps it
      // out of the first PDF open. It runs off the JS thread, so it does not
      // compete with the Monaco import above. The perf harness can switch it
      // off (`VITE_PERF_PREWARM=0`) to measure the same path without it.
      const env = import.meta.env as Record<string, string | undefined>;
      if (env.VITE_PERF_PREWARM !== "0") prewarmPdfium();
    };
    const idleId = idleWindow.requestIdleCallback
      ? idleWindow.requestIdleCallback(preload, { timeout: 1200 })
      : window.setTimeout(preload, 300);
    return () => {
      cancelled = true;
      if (idleWindow.cancelIdleCallback) {
        idleWindow.cancelIdleCallback(idleId);
      } else {
        window.clearTimeout(idleId);
      }
    };
  }, []);

  const handleOpenFileAtLine = useCallback(
    (path: string, lineNumber: number) => {
      // Open the file first
      const node: FileSystemNode = {
        id: path,
        name: path.split(/[/\\]/).pop() || path,
        type: "file",
        path: path,
        children: [],
      };
      handleOpenFileNode(node);

      // Then scroll to the line after a short delay to ensure editor is ready
      if (lineNumber > 0) {
        setTimeout(() => {
          handleRevealLine(lineNumber);
        }, 150);
      }
    },
    [handleOpenFileNode, handleRevealLine],
  );

  const handleJumpToLogEntry = useCallback(
    (line: number, file?: string | null) => {
      const normalizedActive = activeTab?.id?.replace(/\\/g, "/") ?? "";
      const rawFile = file?.trim().replace(/^["']|["']$/g, "") ?? "";
      const rawBaseName = rawFile.split(/[\\/]/).pop() ?? "";
      const isGeneratedTemp =
        /_preview_[0-9a-f]{32}\.tex$/i.test(rawFile) ||
        /^solution-[0-9a-f]{32}\.tex$/i.test(rawBaseName) ||
        /datatex-solution-/i.test(rawFile);

      let resolvedTarget: string | null = null;
      if (rawFile && !isGeneratedTemp) {
        const clean = rawFile.replace(/\\/g, "/");
        if (clean.startsWith("/") || /^[A-Za-z]:\//.test(clean)) {
          resolvedTarget = clean;
        } else if (normalizedActive) {
          const lastSlash = normalizedActive.lastIndexOf("/");
          const baseDir = lastSlash >= 0 ? normalizedActive.slice(0, lastSlash) : "";
          const parts = `${baseDir}/${clean}`.split("/");
          const resolved: string[] = [];
          for (const part of parts) {
            if (!part || part === ".") continue;
            if (part === ".." && resolved.length > 0 && !/^[A-Za-z]:$/.test(resolved[resolved.length - 1])) {
              resolved.pop();
            } else {
              resolved.push(part);
            }
          }
          resolvedTarget = (normalizedActive.startsWith("/") ? "/" : "") + resolved.join("/");
        }
      }

      if (resolvedTarget && resolvedTarget !== normalizedActive) {
        handleOpenFileAtLine(resolvedTarget, line > 0 ? line : 1);
        return;
      }

      if (line > 0) {
        if (targetSolution) {
          solutionPdf.jump(line);
        } else {
          handleRevealLine(line);
        }
      }
    },
    [activeTab?.id, handleOpenFileAtLine, handleRevealLine, targetSolution, solutionPdf.jump],
  );

  const handleExportToTex = useCallback(
    async (resourceId?: string) => {
      try {
        let filePath: string | undefined;

        // 1. Determine Source Path
        if (resourceId) {
          // Lookup in loaded resources
          const { allLoadedResources } = useDatabaseStore.getState();
          const r = allLoadedResources.find(
            (res) => res.id === resourceId || res.path === resourceId,
          );
          if (r) {
            filePath = r.path;
          }
        } else {
          // Use active tab
          filePath = useTabsStore.getState().activeTabId;
        }

        if (!filePath) {
          notifications.show({
            title: "Export Failed",
            message: "No file selected",
            color: "red",
          });
          return;
        }

        // Ensure it's a .dtex file
        if (!filePath.toLowerCase().endsWith(".dtex")) {
          notifications.show({
            title: "Export Failed",
            message: "Only .dtex files can be exported to .tex",
            color: "red",
          });
          return;
        }

        // 2. Parse source .dtex
        const dtexFile = await DtexService.parse(filePath);

        // 3. Determine output path (replace .dtex with .tex)
        const outputPath = filePath.replace(/\.dtex$/i, ".tex");
        const outputName = outputPath.split(/[/\\]/).pop();

        // 4. Export
        await DtexService.exportToTex(dtexFile, outputPath);

        // 5. Notify
        notifications.show({
          title: "Export Successful",
          message: `Exported to ${outputName}`,
          color: "green",
        });

        // 6. Refresh file tree
        reloadProjectFiles(projectData.map((n) => n.path));
      } catch (error) {
        console.error("Failed to export .tex:", error);
        notifications.show({
          title: "Export Failed",
          message: String(error),
          color: "red",
        });
      }
    },
    [projectData, reloadProjectFiles],
  );

  const handleBatchExport = useCallback(
    async (scope: "all" | "collection", collectionName?: string) => {
      setBatchExporting(true);
      setBatchResults(null);
      const { allLoadedResources } = useDatabaseStore.getState();

      // Filter resources
      let targets = allLoadedResources.filter(
        (r) =>
          r.path.toLowerCase().endsWith(".tex") && r.kind !== "bibliography",
      );

      if (scope === "collection" && collectionName) {
        targets = targets.filter((r) => r.collection === collectionName);
      }

      setBatchProgress({
        current: 0,
        total: targets.length,
        success: 0,
        failed: 0,
      });

      const errors: { file: string; error: string }[] = [];
      let successCount = 0;
      let failedCount = 0;

      // Import path module safely or use string manipulation if needed (DtexService handles creation)
      // We iterate
      for (let i = 0; i < targets.length; i++) {
        const res = targets[i];
        setBatchProgress((prev) => ({
          ...prev,
          current: i + 1,
          currentFile: res.title || res.path.split(/[/\\]/).pop(),
        }));

        try {
          const dbInfo: DtexDatabaseInfo = {
            id: res.id,
            name: res.collection || "Default Database", // Use collection name as DB name for easier matching
            type: "files_database",
            collection: res.collection,
          };

          await DtexService.createFromTexFile(res.path, dbInfo);
          successCount++;
        } catch (e) {
          console.error("Batch export failed for", res.path, e);
          failedCount++;
          errors.push({
            file: res.title || res.path.split(/[/\\]/).pop() || "Unknown",
            error: String(e),
          });
        }

        // Yield to UI
        await new Promise((r) => setTimeout(r, 10));
      }

      setBatchExporting(false);
      setBatchResults({ success: successCount, failed: failedCount, errors });

      // Refresh file tree (approximate refresh of parenting folders)
      reloadProjectFiles(targets.map((t) => t.path));
    },
    [reloadProjectFiles],
  );

  const handleExportDtex = useCallback(
    async (resourceId?: string) => {
      try {
        let filePath: string | undefined;
        let collectionName: string | undefined;

        // 1. Determine Source Path
        if (resourceId) {
          // Lookup in loaded resources
          const { allLoadedResources } = useDatabaseStore.getState();
          const r = allLoadedResources.find(
            (res) => res.id === resourceId || res.path === resourceId,
          );
          if (r) {
            filePath = r.path;
            collectionName = r.collection;
          }
        } else {
          // Use active tab
          filePath = useTabsStore.getState().activeTabId;
          // Try to find collection for active file
          if (filePath) {
            const { allLoadedResources } = useDatabaseStore.getState();
            const r = allLoadedResources.find((res) => res.path === filePath);
            if (r) {
              collectionName = r.collection;
            }
          }
        }

        if (!filePath) {
          notifications.show({
            title: "Export Failed",
            message: "No file selected",
            color: "red",
          });
          return;
        }

        // Ensure it's a .tex file
        if (!filePath.toLowerCase().endsWith(".tex")) {
          notifications.show({
            title: "Export Failed",
            message: "Only .tex files can be exported to .dtex",
            color: "red",
          });
          return;
        }

        // 2. Export
        const dbInfo: DtexDatabaseInfo = {
          id: "local",
          name: "Local Export",
          type: "local",
          collection: collectionName,
        };

        const targetPath = await DtexService.createFromTexFile(
          filePath,
          dbInfo,
        );

        // 3. Notify & Refresh
        notifications.show({
          title: "Export Successful",
          message: `Created ${targetPath.split(/[/\\]/).pop()}`,
          color: "green",
        });

        // Refresh file tree
        reloadProjectFiles(projectData.map((node) => node.path));
      } catch (err) {
        console.error(err);
        notifications.show({
          title: "Export Error",
          message: String(err),
          color: "red",
        });
      }
    },
    [reloadProjectFiles, projectData],
  );

  const handleOpenFileDialog = useCallback(async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selectedPath = await open({
        multiple: false,
        title: "Open File",
        filters: [
          {
            name: "TeX Files",
            extensions: ["tex", "sty", "cls", "bib", "dtx", "ins", "dtex"],
          },
          {
            name: "All Files",
            extensions: ["*"],
          },
        ],
      });

      if (selectedPath && typeof selectedPath === "string") {
        // Check if file is in database
        const storeState = useDatabaseStore.getState();
        const {
          allLoadedResources,
          importFile,
          activeCollection,
          collections,
        } = storeState;
        const inDb = allLoadedResources.some((r) => r.path === selectedPath);

        const normalizedSelected = normalizeFsPath(selectedPath);
        const owningCollection = collections.find((collection) => {
          const root = collection.path ? normalizeFsPath(collection.path) : "";
          return root && normalizedSelected.startsWith(`${root}/`);
        });
        if (owningCollection?.path) {
          addToRecent(owningCollection.path);
        } else {
          const separator = selectedPath.includes("\\") ? "\\" : "/";
          const lastSlash = selectedPath.lastIndexOf(separator);
          const parentDir =
            lastSlash > 0
              ? selectedPath.slice(0, lastSlash)
              : selectedPath.startsWith(separator)
                ? separator
                : selectedPath;
          addToRecent(parentDir);
        }

        if (!inDb) {
          // Auto-import to active or first collection
          let targetCol = activeCollection;
          if (!targetCol && collections.length > 0) {
            targetCol = collections[0].name;
          }

          if (targetCol) {
            try {
              await importFile(selectedPath, targetCol);
              notifications.show({
                title: "File Imported",
                message: `Added to collection "${targetCol}"`,
                color: "blue",
              });
            } catch (err) {
              console.warn("Failed to auto-import file:", err);
            }
          }
        }

        handleOpenFileFromTable(selectedPath);
      }
    } catch (e) {
      console.error("Failed to open file dialog:", e);
    }
  }, [handleOpenFileFromTable, addToRecent]);

  // --- Resize Logic moved to useAppPanelResize hook ---

  // --- DND Logic ---
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 10,
      },
    }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (over && active.id !== over.id) {
        // Drop on Editor (Open File)
        if (over.id === "editor-zone") {
          const activeNode = active.data.current?.node as FileSystemNode;
          if (activeNode && activeNode.type === "file") {
            handleOpenFileNode(activeNode);
          }
          return;
        }

        // Drop on Folder (Move File)
        const activeNode = active.data.current?.node as FileSystemNode;
        const overNode = over.data.current?.node as FileSystemNode;

        if (activeNode && overNode && overNode.type === "folder") {
          handleMoveItem(activeNode.path, overNode.path);
        }
      }
    },
    [handleOpenFileNode, handleMoveItem],
  );

  // --- AI APP COMMANDS ---
  useEffect(() => {
    const readTabContent = (tabId: string): string => {
      const tabsState = useTabsStore.getState();
      const tab = tabsState.tabs.find((candidate) => candidate.id === tabId);
      if (!tab || tab.type !== "editor") return "";
      if (
        tabsState.activeTabId === tabId &&
        latestEditorSourceRef.current?.documentId === tabId &&
        editorSurfaceActiveRef.current
      ) {
        return latestEditorSourceRef.current.source;
      }
      return tab.content ?? "";
    };

    const unregister = registerAppCommands({
      "ai:get-ui-state": () => {
        const tabsState = useTabsStore.getState();
        const dbState = useDatabaseStore.getState();
        const workspaceState = workspaceRef.current;
        return {
          activeView: activeViewRef.current,
          activeTabId: tabsState.activeTabId,
          activeActivity,
          sidebarOpen: isSidebarOpen,
          showDatabasePanel,
          showRightSidebar,
          activeResourceId: dbState.activeResourceId,
          activeCollection: dbState.activeCollection,
          loadedCollections: dbState.loadedCollections,
          workspace: {
            mode: workspaceState.mode,
            visible: workspaceState.visible,
            maximized: workspaceState.maximized,
            splitAxis: workspaceState.splitAxis,
          },
        };
      },
      "ai:workspace-get-state": () => {
        const workspaceState = workspaceRef.current;
        return {
          mode: workspaceState.mode,
          available: workspaceState.available,
          visible: workspaceState.visible,
          maximized: workspaceState.maximized,
          splitAxis: workspaceState.splitAxis,
          current: workspaceState.current,
          saved: workspaceState.saved.map((entry) => entry.name),
          presets: Object.keys(workspaceState.choices),
        };
      },
      "ai:workspace-apply-preset": (args: { preset?: string }) => {
        const workspaceState = workspaceRef.current;
        const presetName = String(args?.preset ?? "");
        const preset =
          workspaceState.choices[
            presetName as keyof typeof workspaceState.choices
          ];
        if (!preset) {
          throw new Error(
            `Unknown workspace preset '${presetName}'. Available: ${Object.keys(workspaceState.choices).join(", ")}`,
          );
        }
        workspaceState.apply(preset);
        return {
          preset: presetName,
          visible: workspaceState.available.filter(
            (id: string) => !preset.hidden.includes(id as any),
          ),
          splitAxis:
            typeof preset.root === "object" ? preset.root.axis : undefined,
        };
      },
      "ai:workspace-apply-layout": (args: { layout?: unknown }) => {
        const workspaceState = workspaceRef.current;
        if (!validLayout(args?.layout, workspaceState.mode)) {
          throw new Error("Invalid workspace layout.");
        }
        const layout = args.layout;
        workspaceState.apply(layout);
        return {
          visible: workspaceState.available.filter(
            (id: string) => !layout.hidden.includes(id as any),
          ),
          splitAxis:
            typeof layout.root === "object" ? layout.root.axis : undefined,
        };
      },
      "ai:workspace-toggle-pane": (args: {
        pane?: string;
        fallback?: string;
      }) => {
        const workspaceState = workspaceRef.current;
        const pane = String(args?.pane ?? "");
        if (!workspaceState.available.includes(pane as any)) {
          throw new Error(
            `Unknown pane '${pane}'. Available: ${workspaceState.available.join(", ")}`,
          );
        }
        workspaceState.toggle(
          pane as any,
          typeof args?.fallback === "string"
            ? (args.fallback as any)
            : undefined,
        );
        return { visible: workspaceState.visible };
      },
      "ai:workspace-reveal-pane": (args: { pane?: string }) => {
        const workspaceState = workspaceRef.current;
        const pane = String(args?.pane ?? "");
        if (!workspaceState.available.includes(pane as any)) {
          throw new Error(
            `Unknown pane '${pane}'. Available: ${workspaceState.available.join(", ")}`,
          );
        }
        workspaceState.reveal(pane as any);
        return { visible: workspaceState.visible };
      },
      "ai:workspace-maximize-pane": (args: { pane?: string }) => {
        const workspaceState = workspaceRef.current;
        const pane = String(args?.pane ?? "");
        if (!workspaceState.available.includes(pane as any)) {
          throw new Error(
            `Unknown pane '${pane}'. Available: ${workspaceState.available.join(", ")}`,
          );
        }
        workspaceState.maximize(pane as any);
        return {
          maximized: workspaceState.maximized,
          visible: workspaceState.visible,
        };
      },
      "ai:workspace-rotate-split": () => {
        const workspaceState = workspaceRef.current;
        const root = workspaceState.current?.root;
        workspaceState.rotate();
        return {
          splitAxis:
            typeof root === "object"
              ? root.axis === "x"
                ? "y"
                : "x"
              : undefined,
        };
      },
      "ai:workspace-resize-split": (args: {
        path?: string;
        ratio?: number;
      }) => {
        const workspaceState = workspaceRef.current;
        const ratio = Number(args?.ratio);
        if (!Number.isFinite(ratio) || ratio < 0.1 || ratio > 0.9) {
          throw new Error("ratio must be a number between 0.1 and 0.9.");
        }
        workspaceState.resize(
          typeof args?.path === "string" ? args.path : "",
          ratio,
        );
        return { current: workspaceState.current };
      },
      "ai:workspace-swap-panes": (args: { a?: string; b?: string }) => {
        const workspaceState = workspaceRef.current;
        const a = String(args?.a ?? "");
        const b = String(args?.b ?? "");
        if (
          !workspaceState.available.includes(a as any) ||
          !workspaceState.available.includes(b as any)
        ) {
          throw new Error(
            `Invalid panes. Available: ${workspaceState.available.join(", ")}`,
          );
        }
        workspaceState.swap(a as any, b as any);
        return {
          visible: workspaceState.visible,
          current: workspaceState.current,
        };
      },
      "ai:workspace-save-layout": (args: { name?: string }) => {
        const workspaceState = workspaceRef.current;
        const name = String(args?.name ?? "").trim();
        if (!name) throw new Error("Layout name is required.");
        workspaceState.save(name);
        const names = new Set(workspaceState.saved.map((entry) => entry.name));
        names.add(name);
        return { saved: Array.from(names) };
      },
      "ai:workspace-remove-layout": (args: { name?: string }) => {
        const workspaceState = workspaceRef.current;
        const name = String(args?.name ?? "").trim();
        if (!name) throw new Error("Layout name is required.");
        workspaceState.remove(name);
        return {
          saved: workspaceState.saved
            .map((entry) => entry.name)
            .filter((entryName) => entryName !== name),
        };
      },
      "ai:open-resource": async (args: { resourceId?: string; path?: string }) => {
        let path = args?.path;
        let resourceId = args?.resourceId;
        if (resourceId && !path) {
          const resource = await invoke<{ id: string; path: string } | null>(
            "get_resource_cmd",
            { id: resourceId },
          );
          path = resource?.path;
        }
        if (!path) throw new Error("Resource not found.");
        const node: FileSystemNode = {
          id: path,
          name: path.split(/[/\\]/).pop() || path,
          type: "file",
          path,
          children: [],
        };
        await handleOpenFileNode(node);
        if (resourceId) {
          useDatabaseStore.getState().selectResource(resourceId);
        }
        setShowRightSidebar(true);
        handleNavigateView("editor");
        return { opened: true, path, resourceId };
      },
      "ai:open-view": (args: { view?: string; builderId?: string }) => {
        const view = String(args?.view ?? "") as ViewType;
        const allowed: ViewType[] = [
          "editor",
          "database",
          "bibliography-workspace",
          "package-studio",
          "tag-studio",
          "settings",
          "preambles",
          "ai-assistant",
        ];
        // AI sidebar shares the wizard-style right panel but has its own view id.
        if (!allowed.includes(view)) {
          throw new Error(`Unknown view '${view}'.`);
        }
        if (view === "package-studio" && typeof args?.builderId === "string") {
          setActivePackageStudioBuilderId(args.builderId);
        }
        handleNavigateView(view);
        return { view, builderId: args?.builderId };
      },
      "ai:open-wizard": (args: {
        wizard?: string;
        prefill?: Record<string, unknown>;
      }) => {
        const wizard = String(args?.wizard ?? "");
        const allowed = [
          "table",
          "tabularray",
          "math",
          "graphicx",
          "fancyhdr",
          "pstricks",
          "tikz",
        ];
        if (!allowed.includes(wizard)) {
          throw new Error(`Unknown wizard '${wizard}'.`);
        }
        useWizardPrefillStore
          .getState()
          .setPrefill(
            wizard as
              | "table"
              | "tabularray"
              | "math"
              | "graphicx"
              | "fancyhdr"
              | "pstricks"
              | "tikz",
            args?.prefill ?? {},
          );
        handleNavigateView(`wizard-${wizard}` as ViewType);
        return { view: `wizard-${wizard}` };
      },
      "ai:get-active-document": () => {
        const tabsState = useTabsStore.getState();
        const tab = tabsState.tabs.find(
          (candidate) => candidate.id === tabsState.activeTabId,
        );
        if (!tab || tab.type !== "editor") return null;
        const content = readTabContent(tab.id);
        return {
          tabId: tab.id,
          path: tab.id,
          title: tab.title,
          language: tab.language,
          content,
          isDirty: Boolean(tab.isDirty),
        };
      },
      "ai:replace-document-content": async (args: {
        tabId?: string;
        path?: string;
        content?: string;
        expectedSource?: string;
      }) => {
        const id = args?.tabId ?? args?.path;
        const content = args?.content;
        if (!id || typeof content !== "string") {
          return { applied: false, reason: "missing-target" };
        }
        const tabsState = useTabsStore.getState();
        const existing = tabsState.tabs.find((candidate) => candidate.id === id);
        let current = "";
        if (existing && existing.type === "editor") {
          current = readTabContent(id);
        } else {
          try {
            current = await readTextFile(id);
          } catch {
            current = "";
          }
        }
        if (
          typeof args?.expectedSource === "string" &&
          current !== args.expectedSource
        ) {
          return { applied: false, reason: "stale-source" };
        }
        if (!existing || existing.type !== "editor") {
          tabsState.openTab({
            id,
            title: id.split(/[/\\]/).pop() || id,
            type: "editor",
            content,
            isDirty: true,
            language: "latex",
          });
        } else {
          tabsState.updateTabContent(id, content);
          tabsState.markDirty(id, true);
          tabsState.setActiveTab(id);
        }
        if (
          useTabsStore.getState().activeTabId === id &&
          editorSurfaceActiveRef.current
        ) {
          try {
            editorRef.current?.setValue?.(content);
            latestEditorSourceRef.current = { documentId: id, source: content };
          } catch {
            // The tab content is updated even if the mounted editor cannot sync.
          }
        }
        return { applied: true };
      },
      "ai:insert-snippet": (args: { code?: string }) => {
        const code = args?.code;
        if (typeof code !== "string") throw new Error("Missing code.");
        const editor = commandEditor();
        if (!editor) throw new Error("No active editor is available.");
        handleInsertSnippet(code);
        return { inserted: true, chars: code.length };
      },
      "ai:save-document": async (args: { tabId?: string }) => {
        const saved = await handleSave(args?.tabId, { skipCompileOnSave: true });
        return { saved };
      },
      "ai:compile-active-document": async () => {
        const result = await Promise.resolve(compileActiveFile());
        return result ?? { ok: true };
      },
      "ai:open-solution": async (args: { path?: string; id?: string }) => {
        if (!args?.path) throw new Error("Missing solution path.");
        await openSolution(args.path, args.id);
        return { opened: true, path: args.path, id: args.id };
      },
      "ai:open-preamble-library": (args: {
        preambleId?: string;
        resourceId?: string;
      }) => {
        handleOpenPreambleLibrary(args?.preambleId, args?.resourceId);
        return {
          opened: true,
          preambleId: args?.preambleId,
          resourceId: args?.resourceId,
        };
      },
      "ai:show-inspector-tab": (args: { tab?: string }) => {
        const tab = String(args?.tab ?? "");
        setShowRightSidebar(true);
        window.dispatchEvent(
          new CustomEvent("datatex:open-inspector-tab", { detail: { tab } }),
        );
        return { tab };
      },
      "ai:select-resource": (args: { resourceId?: string }) => {
        if (!args?.resourceId) throw new Error("Missing resourceId.");
        useDatabaseStore.getState().selectResource(args.resourceId);
        setShowRightSidebar(true);
        return { resourceId: args.resourceId };
      },
      "ai:sync-written-file": (args: {
        path?: string;
        content?: string;
        clean?: boolean;
      }) => {
        const path = args?.path;
        const content = args?.content;
        if (!path || typeof content !== "string") {
          return { synced: false };
        }
        const normalized = path.replace(/\\/g, "/");
        const tabsState = useTabsStore.getState();
        const tab = tabsState.tabs.find(
          (candidate) =>
            candidate.type === "editor" &&
            candidate.id.replace(/\\/g, "/") === normalized,
        );
        if (!tab) return { synced: false };
        if (
          tabsState.activeTabId === tab.id &&
          editorSurfaceActiveRef.current
        ) {
          try {
            editorRef.current?.setValue?.(content);
          } catch {
            // Store content is still synchronized below.
          }
        }
        tabsState.updateTabContent(tab.id, content);
        tabsState.markDirty(tab.id, args?.clean === false);
        if (tabsState.activeTabId === tab.id) {
          latestEditorSourceRef.current = { documentId: tab.id, source: content };
        }
        return { synced: true, tabId: tab.id };
      },
    });
    return unregister;
  }, [
    activeActivity,
    compileActiveFile,
    handleInsertSnippet,
    handleNavigateView,
    handleOpenFileNode,
    handleOpenPreambleLibrary,
    handleSave,
    isSidebarOpen,
    openSolution,
    showDatabasePanel,
    showRightSidebar,
    commandEditor,
  ]);

  // --- RENDER ---
  const canInsertDocument = Boolean(activeTab?.type === "editor" && !draftActive && !sourceLocked && (
    useDatabaseStore.getState().allLoadedResources.find(
      r => r.path === activeTab.id || r.id === activeTab.id,
    )?.kind === "document" || activeTab.content?.includes("\\documentclass")
  ));
  const workspaceLayoutMenu: HeaderWorkspaceLayoutMenu | undefined = canArrange
    ? {
        mode: workspace.mode,
        presets: Object.keys(workspace.choices).map((id) => ({
          id,
          active:
            !workspace.maximized &&
            JSON.stringify(workspace.current) ===
              JSON.stringify(workspace.choices[id]),
        })),
        panes: workspace.available.map((id) => ({
          id,
          visible: workspace.visible.includes(id),
        })),
        onApplyPreset: (id) => {
          const preset = workspace.choices[id];
          if (preset) workspace.apply(preset);
        },
        onReset: () =>
          workspace.apply(
            workspace.mode === "editor" ? null : workspace.choices.code,
          ),
        onTogglePane: (pane) => workspace.toggle(pane),
      }
    : undefined;
  return (
    <MantineProvider
      theme={activeTheme.theme}
      forceColorScheme={activeTheme.type}
      cssVariablesResolver={themeResolver}
    >
      <Notifications position="top-right" />
      <DndContext onDragEnd={handleDragEnd} sensors={sensors}>
        <AppShell header={{ height: 35 }} footer={{ height: 24 }} padding={0}>
          {/* HEADER */}
          <AppShell.Header
            withBorder={false}
            style={{ zIndex: 200, backgroundColor: "var(--app-header-bg)" }}
          >
            <HeaderContent
              creatorReady={creatorReady}
              creatorActive={creatorActive}
              onOpenCreator={creatorEnabled ? () => openCreator("workspace") : undefined}
              onNewFile={handleRequestNewFile}
              onNewFromTemplate={() => handleOpenTemplateModal()}
              onSaveFile={handleSaveFromActiveSurface}
              onOpenFile={handleOpenFileDialog}
              onOpenFolder={handleOpenFolder}
              shortcuts={settings.shortcuts}
              // Left Sidebar
              showLeftSidebar={isSidebarOpen}
              onToggleLeftSidebar={() => setIsSidebarOpen((prev) => !prev)}
              // Database
              showDatabasePanel={showDatabasePanel}
              onToggleDatabasePanel={() =>
                setShowDatabasePanel(!showDatabasePanel)
              }
              databasePanelPosition={databasePanelPosition}
              onToggleDatabasePosition={() =>
                setDatabasePanelPosition((pos) =>
                  pos === "bottom" ? "left" : "bottom",
                )
              }
              // Right Sidebar
              showRightSidebar={inspectorOpen}
              onToggleRightSidebar={() =>
                setInspectorOpen(!inspectorOpen)
              }
              // Edit Actions
              onUndo={() => commandEditor()?.trigger(null, "undo", null)}
              onRedo={() => commandEditor()?.trigger(null, "redo", null)}
              onCut={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.clipboardCutAction",
                  null,
                )
              }
              onCopy={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.clipboardCopyAction",
                  null,
                )
              }
              onPaste={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.clipboardPasteAction",
                  null,
                )
              }
              onFind={() =>
                commandEditor()?.trigger(null, "actions.find", null)
              }
              // View Actions
              onToggleWordCount={handleWordCount}
              spellCheckEnabled={spellCheckEnabled}
              onToggleSpellCheck={handleToggleSpellCheck}
              workspaceLayout={workspaceLayoutMenu}
              activeSidebarSection={activeActivity}
              onOpenSidebarSection={(section) => {
                if (activeActivity === section && isSidebarOpen) return;
                handleToggleSidebar(section);
              }}
              onZoomIn={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.fontZoomIn",
                  null,
                )
              }
              onZoomOut={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.fontZoomOut",
                  null,
                )
              }
              // Tools
              onOpenWizard={(wizard) => {
                useWizardPrefillStore.getState().setPrefill(null);
                setActiveView(`wizard-${wizard}` as ViewType);
              }}
               onOpenSettings={() => handleToggleSidebar("settings")}
              onOpenShortcuts={() =>
                handleToggleSidebar("settings", {
                  settingsCategory: "shortcuts",
                })
              }
              // Database Menu Actions
              onOpenDatabase={() => {
                void handleOpenFolderAsDatabase();
              }}
              onCreateDatabase={handleCreateDatabase}
              onAddCollection={handleAddFolder}
              onRefreshDatabase={() =>
                reloadProjectFiles(projectData.map((node) => node.path))
              }
              // Build Actions
              onCompile={compileActiveFile}
              onStopCompile={stopActiveBuild}
              compileEngine={activeCompileEngine}
              onSelectCompileEngine={handleSelectCompileEngine}
              onOpenBuildLog={() => {
                if (targetSolution) solutionBuild.openLog();
                else setShowLogPanel(true);
              }}
              // Workspaces
              canSolve={canSolve}
              solving={solving}
              onToggleSolution={
                canSolve ? () => changeSolutionMode(false) : undefined
              }
              onOpenBibliography={() =>
                handleNavigateView("bibliography-workspace")
              }
              onOpenPackageStudio={(builderId) =>
                handleOpenPackageStudioBuilder(builderId)
              }
              onOpenTagStudio={() => handleNavigateView("tag-studio")}
              // Preambles
              onOpenPreambleLibrary={() => handleOpenPreambleLibrary()}
              // Insert Actions
              onInsertImage={async () => {
                const editor = commandEditor();
                if (editor) {
                  try {
                    // @ts-ignore
                    const { open } = await import("@tauri-apps/plugin-dialog");
                    const selectedPath = await open({
                      multiple: false,
                      title: "Select Image",
                      filters: [
                        {
                          name: "Images",
                          extensions: [
                            "png",
                            "jpg",
                            "jpeg",
                            "gif",
                            "pdf",
                            "eps",
                            "svg",
                          ],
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
                      const selection = editor.getSelection();
                      if (selection) {
                        editor.executeEdits("header-menu", [
                          {
                            range: selection,
                            text: imageCode,
                            forceMoveMarkers: true,
                          },
                        ]);
                        editor.focus();
                      }
                    }
                  } catch (e) {
                    console.error("Failed to open image dialog:", e);
                  }
                }
              }}
              onToggleAI={() => {
                if (activeView === "ai-assistant") {
                  setActiveView("editor");
                } else {
                  setActiveView("ai-assistant");
                }
              }}
              onExportDtex={handleExportDtex}
              onExportToTex={handleExportToTex}
              onBatchExport={() => setBatchModalOpen(true)}
              // New Actions
              onSaveAs={sourceLocked || draftActive ? undefined : handleSaveAsFromActiveSurface}
              onCloseFile={() => {
                if (activeTabId) {
                  handleCloseTab(activeTabId);
                }
              }}
              recentProjects={recentProjects}
              onOpenRecent={(path) => {
                void handleOpenRecentProject(path);
              }}
              onSelectAll={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.selectAll",
                  null,
                )
              }
              onReplace={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.startFindReplaceAction",
                  null,
                )
              }
              onGoToLine={() =>
                commandEditor()?.trigger(null, "editor.action.gotoLine", null)
              }
              onToggleComment={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.commentLine",
                  null,
                )
              }
              onResetZoom={() =>
                commandEditor()?.trigger(
                  null,
                  "editor.action.fontZoomReset",
                  null,
                )
              }
            />
          </AppShell.Header>

          {/* MAIN LAYOUT */}
          <AppShell.Main
            inert={creatorActive}
            style={{
              display: "flex",
              flexDirection: "column",
              height: "100vh",
              paddingTop: 35,
              paddingBottom: 24,
              backgroundColor: "var(--app-bg)",
            }}
          >
            <Group
              className="app-main-layout"
              gap={0}
              h="calc(100vh - 35px - 24px)"
              wrap="nowrap"
            >
              {/* 1. SIDEBAR */}
              <Sidebar
                width="var(--sidebar-width)"
                isOpen={isSidebarOpen}
                onResizeStart={startResizeSidebar}
                activeSection={activeActivity} // This assumes activeActivity is of type SidebarSection
                onToggleSection={handleToggleSidebar}
                onNavigate={handleNavigateView}
                // File System
                onOpenFileNode={handleOpenFileNode}
                onOpenFileAtLine={handleOpenFileAtLine}
                onOpenPreambleLibrary={handleOpenPreambleLibrary}
                onCreateDatabase={handleCreateDatabase}
                activePackageStudioBuilderId={activePackageStudioBuilderId}
                onOpenPackageStudioBuilder={handleOpenPackageStudioBuilder}
                outlineSource={outlineSource}
                onScrollToLine={handleRevealLine}
                // Git & History
                projectPath={
                  projectData.length > 0 ? projectData[0].path : undefined
                }
                activeFilePath={activeTab?.id}
                activeDocumentPath={
                  activeTab?.type === "editor" ? activeTab.id : null
                }
                activeFileContent={activeTab?.content}
                historyRevision={historyRevision}
                solutionHistory={solving && solutions.current ? {
                  file: solutions.current, session: draft, busy: solutions.busy, revision: solutions.revision,
                } : undefined}
                onRestoreContent={sourceLocked ? undefined : handleRestoreHistoryContent}
                onExportDtex={handleExportDtex}
                onExportToTex={handleExportToTex}
              />

              <Box
                className="app-split-area"
                data-split={splitViewVertical ? "vertical" : "horizontal"}
              >
              {/* 2. CENTER: EDITOR / VIEWS */}
              <Box className="app-center-panel">
                <Box className="app-center-panel__content">
                {activeView === "settings" ? (
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <SettingsPanel
                      initialCategory={
                        returnToCompilation
                          ? "compilation"
                          : settingsCategoryRequest
                      }
                      settings={settings}
                      onUpdateEditor={updateEditorSetting}
                      onUpdateEditorBehavior={updateEditorBehaviorSetting}
                      onUpdatePdfViewer={updatePdfViewerSetting}
                      onUpdateCompilation={updateCompilationSetting}
                      onUpdateTexEngine={updateTexEngineSetting}
                      onUpdateDatabase={updateDatabaseSetting}
                      onUpdateSolutions={updateSolutionSettings}
                      onUpdateAccessibility={updateAccessibilitySetting}
                      onUpdateGeneral={updateGeneralSetting}
                      onUpdateUi={setUiTheme}
                      onSetColorMode={setColorMode}
                      onSetLightThemeId={setLightThemeId}
                      onSetDarkThemeId={setDarkThemeId}
                      onUpdateCustomThemeOverride={updateCustomThemeOverride}
                      onAddCustomTheme={addCustomTheme}
                      onRemoveCustomTheme={removeCustomTheme}
                      onSetLatexSyntaxColor={setLatexSyntaxColor}
                      onResetLatexSyntaxColor={resetLatexSyntaxColor}
                      onSetLatexSyntaxFontStyle={setLatexSyntaxFontStyle}
                      onResetLatexSyntaxFontStyles={
                        resetLatexSyntaxFontStyles
                      }
                      onResetLatexSyntaxColorGroup={
                        resetLatexSyntaxColorGroup
                      }
                      onResetLatexSyntaxTheme={resetLatexSyntaxTheme}
                      onResetAllLatexSyntaxColors={
                        resetAllLatexSyntaxColors
                      }
                      onOpenPreambleLibrary={() => handleOpenPreambleLibrary()}
                    />
                  </Suspense>
                ) : activeView === "bibliography-workspace" ? (
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <BibliographyWorkspace
                      onClose={handleExitBibliographyWorkspace}
                    />
                  </Suspense>
                ) : activeView === "package-studio" ? (
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <PackageStudioWorkspace
                      studioHost={{
                        sessions: studioSessions.current,
                        engine: compileEngineOverride
                          ? resolveLatexEngine(settings.texEngine, undefined, compileEngineOverride).command : undefined,
                        defaultEngine: resolveLatexEngine(settings.texEngine).command,
                        defaultPreamble: settings.compilation.defaultFilePreamble || "auto",
                        check: checkStudioSource, apply: applyStudioSource, openLibrary: handleOpenPreambleLibrary,
                      }}
                      activeBuilderId={activePackageStudioBuilderId}
                      onSelectBuilder={setActivePackageStudioBuilderId}
                      onBackToEditor={() => {
                        setActiveView("editor");
                        requestAnimationFrame(() => editorRef.current?.focus());
                      }}
                      onInsertCode={handleInsertFromPackageStudio}
                      onFixDiagnostic={
                        handleFixPackageDiagnosticFromPackageStudio
                      }
                      onApplyBuilderConfiguration={
                        handleApplyBuilderConfigurationFromPackageStudio
                      }
                      onReviewEditPlan={handleReviewPackageStudioEditPlan}
                      onRevealSourceLine={handleRevealPackageStudioSourceLine}
                      pendingEditReview={pendingPackageStudioEditReview}
                      onApplyPendingEditPlan={
                        handleApplyPendingPackageStudioEditReview
                      }
                      onDismissPendingEditPlan={
                        handleDismissPendingPackageStudioEditReview
                      }
                      onSaveHostDocument={
                        handleSavePackageStudioDocument
                      }
                      onChooseHostSaveAsTarget={
                        handleChoosePackageStudioSaveAsTarget
                      }
                      onSaveAsHostDocument={
                        handleSaveAsPackageStudioDocument
                      }
                      onExportHostSvg={handleExportPackageStudioSvg}
                      onRegisterGraphicsSaveRequest={
                        handleRegisterGraphicsStudioSaveRequest
                      }
                      onRegisterGraphicsSaveAsRequest={
                        handleRegisterGraphicsStudioSaveAsRequest
                      }
                      activeFilePath={
                        activeTab?.type === "editor" ? activeTab.id : undefined
                      }
                      activeFileContent={
                        activeTab?.type === "editor"
                          ? activeTab.content
                          : undefined
                      }
                      activeFileFocus={packageStudioSourceFocus}
                      hostTheme={activeTheme.type}
                      hostPalette={activeTheme.tokens}
                      hostLanguage={settings.general.language}
                      hostLatexCompiler={settings.texEngine.defaultEngine}
                      hostLatexEnginePaths={{
                        lualatex: settings.texEngine.lualatexPath,
                        pdflatex: settings.texEngine.pdflatexPath,
                        xelatex: settings.texEngine.xelatexPath,
                      }}
                      hostDvisvgmPath={settings.texEngine.dvisvgmPath}
                      onOpenHostSettings={() => setActiveView("settings")}
                    />
                  </Suspense>
                ) : activeView === "tag-studio" ? (
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <TagStudioWorkspace
                      onBack={() => {
                        setActiveActivity("database");
                        applyActiveView("database");
                      }}
                      onOpenInDatabase={(tagId) => {
                        const tag = useTagStore
                          .getState()
                          .tags.find((item) => item.id === tagId);
                        if (tag) {
                          useTagStore
                            .getState()
                            .setTableTagFilter({ allOf: [tag.id], anyOf: [], noneOf: [] });
                        }
                        resetKindFilterPreference();
                        setActiveActivity("database");
                        setShowDatabasePanel(true);
                        applyActiveView("database");
                        void (async () => {
                          const db = useDatabaseStore.getState();
                          if (db.collections.length === 0) {
                            await db.fetchCollections();
                          }
                          const names = useDatabaseStore
                            .getState()
                            .collections.map((collection) => collection.name);
                          if (names.length > 0) {
                            await useDatabaseStore.getState().setLoadedCollections(names);
                          }
                        })();
                      }}
                      onOpenResource={(resource) => {
                        applyActiveView("editor");
                        handleOpenFileFromTable(resource.path);
                      }}
                      onOpenBibliography={(tagName) => {
                        useBibliographyWorkspaceStore
                          .getState()
                          .setSelectedTag(tagName);
                        setActiveActivity("bibliography");
                        applyActiveView("bibliography-workspace");
                      }}
                    />
                  </Suspense>
                ) : activeView === "preambles" ? (
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <PreambleLibraryWorkspace
                      activeFilePath={
                        preambleOrigin.current?.view !== "settings" && activeTab?.type === "editor"
                          ? activeTab.id : undefined
                      }
                      activeFileSource={activeTab?.type === "editor" ? activeTab.content : undefined}
                      activeFileEngine={compileEngineOverride}
                      targetResourceId={preambleRequest?.resourceId}
                      initialPreambleId={preambleRequest?.id || null}
                      requestKey={preambleRequest?.key ?? 0}
                      navigationGuard={preambleNavigationGuard}
                      onConfigure={() => {
                        setActiveActivity("packages");
                        setActivePackageStudioBuilderId("geometry");
                        setIsSidebarOpen(true);
                        applyActiveView("package-studio");
                      }}
                      onBack={handleBackFromPreambles}
                      onOpenResource={(resource) => {
                        applyActiveView("editor");
                        handleOpenFileFromTable(resource.path);
                      }}
                    />
                  </Suspense>
                ) : null}
                {editorMounted && (
                  <EditorDatabaseLayout
                    parked={editorParked}
                    position={databasePanelPosition}
                    open={showDatabasePanel}
                    onResizeWidth={startResizeDatabase}
                    onResizeHeight={startResizeDatabaseHeight}
                    database={databasePanelMounted && (
                      <Suspense fallback={<ViewLoadingFallback />}>
                        <DatabaseView
                          onOpenFile={handleOpenFileFromTable}
                          onOpenTemplateModal={() => handleOpenTemplateModal()}
                          onOpenSolution={openSolution}
                          insertTargetTitle={activeTab?.type === "editor" ? activeTab.title : undefined}
                          onAddToDocument={handleAddBasketToDocument}
                          onOpenCreator={creatorEnabled ? openCreator : undefined}
                          onPreviewBasket={handleOpenBasketPreview}
                          onOpenBibliography={(tagName) => {
                            useBibliographyWorkspaceStore
                              .getState()
                              .setSelectedTag(tagName);
                            setActiveActivity("bibliography");
                            applyActiveView("bibliography-workspace");
                          }}
                          canInsert={canInsertDocument}
                        />
                      </Suspense>
                    )}
                  >
                    <EditorArea
                      layoutSelector={canArrange && (
                        <>
                          {canSolve && <SolutionToggle active={solving} shortcut={settings.shortcuts["editor.toggleSolution"]}
                            onClick={() => changeSolutionMode(false)} />}
                          {solving && <SolutionMenu key={activeTabId} library={solutions} session={draft}
                            dirty={draftDirty} reveal={() => revealPane("solution")} />}
                          <LayoutSelector layout={workspace} />
                        </>
                      )}
                      solutionTarget={solving ? solutionSlot : null}
                      onSolutionSession={setDraftSession}
                      solutions={solutions}
                      onSolutionDirty={setDraftDirty}
                      onSolutionSave={solutionCompileOnSave(solutionPrefs.compileOnSave, settings.compilation.compileOnSave)
                        ? compileSavedSolution : undefined}
                      compilingSolution={targetSolution}
                      activeDraft={draftActive}
                      sourceLocked={sourceLocked}
                      editorTarget={managed ? sourceSlot : undefined}
                      workspace={managed && (
                        <WorkspaceLayout
                          layout={workspace}
                          slots={{
                            source: setSourceSlot, pdf: setWorkspacePdfSlot,
                            solution: setSolutionSlot, solutionPdf: setSolutionPdfSlot,
                          }}
                          actions={solving ? {
                            source: <SourceLock locked={sourceLocked} onClick={() => changeSolutionMode(true)} />,
                            solution: <DraftActions save={draft?.save} compile={compileSolution}
                              finalized={solutions.current?.finalized} missing={solutions.current?.content === null}
                              stop={solutionBuild.stop} busy={solutionBuild.isCompiling} />,
                            solutionPdf: solutionBuild.error && solutionBuild.preview && (
                              <Text size="xs" c="orange" role="status" truncate title={i18n.t("solution.lastGood")}>
                                {i18n.t("solution.lastGood")}
                              </Text>
                            ),
                          } : undefined}
                        />
                      )}
                      files={tabs}
                      activeFileId={activeTabId}
                      onFileSelect={handleTabChange}
                      onFileClose={handleCloseTab}
                      onCloseFiles={handleCloseTabs}
                      onContentChange={handleEditorChange}
                      onMount={handleEditorDidMount}
                      showPdf={managed ? workspace.visible.includes(targetPdf) : showRightPanel && activeView === "editor"}
                      onTogglePdf={managed ? () => workspace.toggle(targetPdf, targetSolution ? "solution" : "source") : handleTogglePdf}
                      isTexFile={isTexFile}
                      onCompile={compileActiveFile}
                      compileEngine={activeCompileEngine}
                      onSelectCompileEngine={handleSelectCompileEngine}
                      isCompiling={targetSolution ? solutionBuild.isCompiling : isCompiling}
                      onStopCompile={stopActiveBuild}
                      onSave={sourceLocked ? draft?.save : handleSave}
                      onCreateEmpty={handleCreateEmpty}
                      onOpenPreambleLibrary={() => handleOpenPreambleLibrary()}
                      recentProjects={recentProjects}
                      onOpenRecent={(path) => {
                        void handleOpenRecentProject(path);
                      }}
                      onOpenDatabase={handleOpenDatabase}
                      onCreateDatabase={handleCreateDatabase}
                      onOpenFolderAsDatabase={() => {
                        void handleOpenFolderAsDatabase();
                      }}
                      onOpenTool={handleOpenStartPageTool}
                      onOpenTemplateModal={handleOpenTemplateModal}
                      editorSettings={editorSettingsMemo}
                      shortcuts={settings.shortcuts}
                      logEntries={targetSolution ? solutionBuild.entries : logEntries}
                      showLogPanel={targetSolution ? solutionBuild.showLog : showLogPanel}
                      onCloseLogPanel={targetSolution ? solutionBuild.closeLog : handleCloseLogPanel}
                      onJumpToLine={handleJumpToLogEntry}
                      onCursorChange={handleCursorChange}
                      onSyncTexForward={handleSyncTexForward}
                      spellCheckEnabled={spellCheckEnabled}
                      onOpenFileFromTable={handleOpenFileFromTable}
                      onOpenFile={handleOpenFileFromTable}
                      onOpenFileDialog={handleOpenFileDialog}
                      lspClient={lspClientRef.current}
                      onInsertText={handleInsertSnippet}
                    />
                  </EditorDatabaseLayout>
                )}
                </Box>
              </Box>

              {/* 3. RIGHT PANEL (PDF / Inspectors / Gallery) */}
              {activeView !== "bibliography-workspace" && (
                <>
                  {showRightPanel && !parkedPreambleInspector && (
                    <ResizerHandle
                      orientation={splitViewVertical ? "horizontal" : "vertical"}
                      onPointerDown={
                        splitViewVertical
                          ? startResizeRightPanelVertical
                          : startResizeRightPanel
                      }
                    />
                  )}
                  <Box
                    className="right-panel"
                    data-open={
                      showRightPanel || parkedPreambleInspector
                        ? "true"
                        : "false"
                    }
                    aria-hidden={!showRightPanel && !parkedPreambleInspector}
                    inert={!showRightPanel && !parkedPreambleInspector}
                    style={{
                      height:
                        showRightPanel || parkedPreambleInspector
                          ? splitViewVertical
                            ? "var(--right-panel-height)"
                            : "100%"
                          : undefined,
                      borderLeft:
                        showRightPanel && !parkedPreambleInspector && !splitViewVertical
                          ? "1px solid var(--mantine-color-default-border)"
                          : undefined,
                      borderTop:
                        showRightPanel && !parkedPreambleInspector && splitViewVertical
                          ? "1px solid var(--mantine-color-default-border)"
                          : undefined,
                      backgroundColor: "var(--app-panel-bg)",
                      display: parkedPreambleInspector ? "none" : "flex",
                      flexDirection: "column",
                      overflow: "hidden",
                    }}
                  >
                    {rightPanelContentMountedRef.current && (
                    <Box className="right-panel__content">
                      <Suspense fallback={<ViewLoadingFallback />}>
                      {activeView === "wizard-table" ||
                      activeView === "wizard-tabularray" ? (
                      <WizardWrapper
                        title="Table Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <UnifiedTableWizard
                          key={`table-${wizardPrefillWizard === "table" || wizardPrefillWizard === "tabularray" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "table" ||
                            wizardPrefillWizard === "tabularray"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                        />
                      </WizardWrapper>
                    ) : activeView === "wizard-math" ? (
                      <WizardWrapper
                        title="Math Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <MathWizard
                          key={`math-${wizardPrefillWizard === "math" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "math"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                        />
                      </WizardWrapper>
                    ) : activeView === "wizard-graphicx" ? (
                      <WizardWrapper
                        title="Graphicx Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <GraphicxWizard
                          key={`graphicx-${wizardPrefillWizard === "graphicx" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "graphicx"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                        />
                      </WizardWrapper>
                    ) : activeView === "wizard-tikz" ? (
                      <WizardWrapper
                        title="TikZ Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <TikzPgfPlotsWizard
                          key={`tikz-${wizardPrefillWizard === "tikz" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "tikz"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                        />
                      </WizardWrapper>
                    ) : activeView === "wizard-fancyhdr" ? (
                      <WizardWrapper
                        title="Fancy Header Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <FancyhdrWizard
                          key={`fancyhdr-${wizardPrefillWizard === "fancyhdr" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "fancyhdr"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                        />
                      </WizardWrapper>
                    ) : activeView === "wizard-pstricks" ? (
                      <WizardWrapper
                        title="PSTricks Wizard"
                        onClose={() => setActiveView("editor")}
                      >
                        <PstricksWizard
                          key={`pstricks-${wizardPrefillWizard === "pstricks" ? wizardPrefillRevision : 0}`}
                          prefill={
                            wizardPrefillWizard === "pstricks"
                              ? wizardPrefillData
                              : undefined
                          }
                          onInsert={(code) => {
                            handleInsertSnippet(code);
                            setActiveView("editor");
                          }}
                          onChange={() => {}}
                        />
                      </WizardWrapper>
                    ) : activeView === "ai-assistant" ? (
                      <AISidebar
                        onInsertCode={(code) => handleInsertSnippet(code)}
                        onClose={() => setActiveView("editor")}
                      />
                    ) : (
                      <ResourceInspector
                        onOpenSolution={openSolution}
                        activeSolutionId={solving ? solutionId : undefined}
                        mainEditorPdfPath={pdfPath}
                        separatePreview={managed}
                        onEditorPdfSlotChange={parkedPreambleInspector || managed ? undefined : setInspectorPdfSlot}
                        activeEditorTab={activeTab}
                        basketPreviewRequest={basketPreviewRequest}
                      />
                      )}
                      </Suspense>
                    </Box>
                    )}
                  </Box>
                </>
              )}
              {(pdfPath || managed) && (
                <WorkspacePane key={pdfPath ?? activeTabId} target={editorPdfSlot}>
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <PdfPreview
                      pdfPath={pdfPath}
                      pdfUrl={pdfUrl}
                      loading={pdfLoading}
                      isVisible={Boolean(editorPdfSlot)}
                      workspaceSplit={managed ? workspace.splitAxis : undefined}
                      onWorkspaceSplit={managed ? workspace.rotate : undefined}
                      syncTexCoords={syncTexCoords}
                      onSyncTexInverse={onSyncTexInverse}
                    />
                  </Suspense>
                </WorkspacePane>
              )}
              {(solving || solutionBuild.preview) && (
                <WorkspacePane key={`solution:${solutionId}`} target={solving ? solutionPdfSlot : null}>
                  <Suspense fallback={<ViewLoadingFallback />}>
                    <PdfPreview
                      documentKey={`solution:${solutionId}`}
                      viewMemory={solutionBuild.preview?.viewMemory}
                      pdfPath={solutionPdf.pdfPath}
                      pdfUrl={solutionPdf.pdfUrl}
                      loading={solutionBuild.isCompiling}
                      emptyMessage={i18n.t(solutionBuild.error ? "solution.buildError" : "solution.emptyPdf")}
                      isVisible={solving && Boolean(solutionPdfSlot)}
                      workspaceSplit={workspace.splitAxis}
                      onWorkspaceSplit={workspace.rotate}
                      syncTexCoords={solutionPdf.syncTexCoords}
                      onSyncTexInverse={solutionPdf.onSyncTexInverse}
                    />
                  </Suspense>
                </WorkspacePane>
              )}
              </Box>
            </Group>
          </AppShell.Main>
          {creatorEnabled && creator && <Suspense fallback={<ViewLoadingFallback />}>
            <DraftHost request={creator} guard={creatorGuard}
              onExpand={() => setCreator({ ...creator, mode: "workspace" })}
              onClose={() => setCreator(undefined)}
              targetTitle={canInsertDocument ? activeTab?.title : undefined}
              captureTarget={canInsertDocument && editorMounted && !editorParked ? captureDraftTarget : undefined}
              onCreated={path => {
                applyActiveView("editor");
                handleOpenFileFromTable(path);
              }}/>
          </Suspense>}

          {/* FOOTER */}
          <AppShell.Footer inert={creatorActive} withBorder={false} p={0}>
            <StatusBar
              onWordCount={handleWordCount}
              wordCountLoading={wordCountLoading}
              spellCheckEnabled={spellCheckEnabled}
              onToggleSpellCheck={handleToggleSpellCheck}
              onOpenDatabase={() => setShowDatabasePanel(true)}
              onOpenLog={() => {
                if (targetSolution) solutionBuild.openLog();
                else setShowLogPanel(true);
              }}
              onGoToLine={() =>
                commandEditor()?.trigger(null, "editor.action.gotoLine", null)
              }
              onOpenGit={() => handleToggleSidebar("git")}
              workspacePath={workspaceRoot}
              compileEngine={activeCompileEngine}
              onSelectCompileEngine={handleSelectCompileEngine}
              isCompiling={
                targetSolution ? solutionBuild.isCompiling : isCompiling
              }
              compileErrors={compileErrors}
              compileWarnings={compileWarnings}
              stoicheiaActive={
                activeView === "package-studio" &&
                activePackageStudioBuilderId === "graphics-studio"
              }
            />
          </AppShell.Footer>

          <Modal
            opened={showWordCount}
            onClose={() => setShowWordCount(false)}
            title={i18n.t("statusBar.wordCount")}
          >
            {wordCountLoading ? (
              <Text>{i18n.t("statusBar.wordCountLoading")}</Text>
            ) : wordCountError ? (
              <Text c="red" style={{ whiteSpace: "pre-wrap" }}>
                {i18n.t("statusBar.wordCountFailed", {
                  message: wordCountError,
                })}
              </Text>
            ) : (
              <Text
                style={{ whiteSpace: "pre-wrap", fontFamily: "monospace" }}
              >
                {wordCountResult}
              </Text>
            )}
          </Modal>

          {/* Template Library Modal */}
          <TemplateLibraryModal
            opened={showTemplateModal}
            onClose={() => setShowTemplateModal(false)}
            initialTemplateId={selectedTemplateId}
            onCreateTemplate={handleCreateTemplate}
          />
          {batchModalOpen && (
            <Suspense fallback={null}>
              <BatchExportModal
                opened={batchModalOpen}
                onClose={() => setBatchModalOpen(false)}
                onExport={handleBatchExport}
                isExporting={batchExporting}
                progress={batchProgress}
                results={batchResults}
              />
            </Suspense>
          )}
        </AppShell>
      </DndContext>
      {unsavedChangesModalOpen && (
        <Suspense fallback={null}>
          <UnsavedChangesModal
            opened={unsavedChangesModalOpen}
            onClose={handleCancelClose}
            onDiscard={handleConfirmDiscard}
            onSave={handleConfirmSave}
            fileName={
              tabs.find((t) => t.id === tabToCloseId)?.title || "this file"
            }
          />
        </Suspense>
      )}
      {newDatabaseModalOpen && (
        <Suspense fallback={null}>
          <NewDatabaseModal
            opened={newDatabaseModalOpen}
            onClose={() => setNewDatabaseModalOpen(false)}
            onCreated={handleDatabaseCreated}
          />
        </Suspense>
      )}
      {dtexImportModal.opened && (
        <Suspense fallback={null}>
          <DtexImportModal
        opened={dtexImportModal.opened}
        onClose={() =>
          setDtexImportModal({ opened: false, dtexFile: null, filePath: "" })
        }
        dtexFile={dtexImportModal.dtexFile}
        filePath={dtexImportModal.filePath}
        onImport={async (option) => {
          const { dtexFile, filePath } = dtexImportModal;
          if (!dtexFile) return;

          // Open the file based on import option
          if (option.type === "standalone") {
            // Just open without database sync
            openTab({
              id: filePath,
              title: filePath.split("/").pop() || "Untitled",
              type: "editor",
              content: dtexFile.content.latex,
              language: "my-latex",
              isDirty: false,
              isDtexFile: true,
              dtexMetadata: dtexFile.metadata,
              metadataDirty: false,
              dtexData: dtexFile,
            });
            setShowRightSidebar(true);
          } else if (option.type === "add-to-existing") {
            // Add resource to existing collection
            const collectionName = option.collectionId;
            const collection = collections.find(
              (c) => c.name === collectionName,
            );

            if (collection && collection.path) {
              try {
                const { writeTextFile } = await import("@tauri-apps/plugin-fs");

                // Generate .tex filename from metadata id or original filename
                const texFilename =
                  (dtexFile.metadata.id ||
                    filePath.split("/").pop()?.replace(".dtex", "")) + ".tex";
                const texPath = collection.path + "/" + texFilename;

                // Save .tex file to disk
                await writeTextFile(texPath, dtexFile.content.latex);

                // Create resource in database with metadata
                await createResource(
                  texPath,
                  collectionName,
                  dtexFile.content.latex,
                  dtexFile.metadata,
                );

                // Refresh resources
                await fetchResourcesForLoadedCollections();

                // Open the new .tex file
                openTab({
                  id: texPath,
                  title: texFilename,
                  type: "editor",
                  content: dtexFile.content.latex,
                  language: "my-latex",
                  isDirty: false,
                });
                setShowRightSidebar(true);

              } catch (err) {
                console.error("Failed to import .dtex to database:", err);
                // Fallback: open as standalone
                openTab({
                  id: filePath,
                  title: filePath.split("/").pop() || "Untitled",
                  type: "editor",
                  content: dtexFile.content.latex,
                  language: "my-latex",
                  isDirty: false,
                  isDtexFile: true,
                  dtexMetadata: dtexFile.metadata,
                  metadataDirty: false,
                  dtexData: dtexFile,
                });
                setShowRightSidebar(true);
              }
            } else {
              console.error(
                "Collection not found or has no path:",
                collectionName,
              );
            }
          } else if (option.type === "create-database") {
            // Create database at original path
            const dbPath = dtexFile.database.path;
            const dbName = dtexFile.database.name;

            if (dbPath) {
              try {
                const { mkdir, writeTextFile } =
                  await import("@tauri-apps/plugin-fs");

                // 1. Create database folder if doesn't exist
                try {
                  await mkdir(dbPath, { recursive: true });
                } catch {
                  // Folder may already exist
                }

                // 2. Create collection
                await createCollection(dbName, dbPath);
                addToRecent(dbPath);

                // Generate .tex filename
                const texFilename =
                  (dtexFile.metadata.id ||
                    filePath.split("/").pop()?.replace(".dtex", "")) + ".tex";
                const texPath = dbPath + "/" + texFilename;

                // 3. Save .tex file
                await writeTextFile(texPath, dtexFile.content.latex);

                // 4. Create resource
                await createResource(
                  texPath,
                  dbName,
                  dtexFile.content.latex,
                  dtexFile.metadata,
                );

                // 5. Refresh and open file
                await fetchResourcesForLoadedCollections();

                openTab({
                  id: texPath,
                  title: texFilename,
                  type: "editor",
                  content: dtexFile.content.latex,
                  language: "my-latex",
                  isDirty: false,
                });
                setShowRightSidebar(true);

              } catch (err) {
                console.error("Failed to create database:", err);
                // Fallback: open as standalone
                openTab({
                  id: filePath,
                  title: filePath.split("/").pop() || "Untitled",
                  type: "editor",
                  content: dtexFile.content.latex,
                  language: "my-latex",
                  isDirty: false,
                  isDtexFile: true,
                  dtexMetadata: dtexFile.metadata,
                  metadataDirty: false,
                  dtexData: dtexFile,
                });
                setShowRightSidebar(true);
              }
            } else {
              console.error("No database path specified in .dtex file");
            }
          }

          // Close modal
          setDtexImportModal({ opened: false, dtexFile: null, filePath: "" });
        }}
          />
        </Suspense>
      )}
    </MantineProvider>
  );
}
