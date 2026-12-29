import { create } from "zustand";
import { persist } from "zustand/middleware";
import i18n from "../i18n";
import { presets, type SolutionLayout } from "../components/workspace/layoutPresets";
import { BUILTIN_THEMES_BY_ID } from "../themes/builtin-themes";
import {
  DEFAULT_LATEX_SYNTAX_HIGHLIGHTING,
  normalizeLatexSyntaxColor,
  sanitizeLatexSyntaxHighlightingSettings,
} from "../themes/latex-theme-customization";
import type {
  LatexEditorThemeId,
  LatexSyntaxColorSlotId,
  LatexSyntaxFontStyle,
  LatexSyntaxHighlightingSettings,
  LatexSyntaxSlotOverride,
  LatexSyntaxSlotOverrides,
} from "../themes/latex-theme-customization";

export type {
  LatexEditorThemeId,
  LatexSyntaxColorSlotId,
  LatexSyntaxFontStyle,
  LatexSyntaxHighlightingSettings,
  LatexSyntaxSlotOverride,
  LatexSyntaxSlotOverrides,
} from "../themes/latex-theme-customization";

export interface EditorSettings {
  fontSize: number;
  fontFamily: string;
  wordWrap: "on" | "off";
  minimap: boolean;
  lineNumbers: "on" | "off" | "relative";
  theme: string; // Monaco theme name
  spellCheck: boolean;
}

export interface EditorBehaviorSettings {
  tabSize: number;
  insertSpaces: boolean;
  autoCloseBrackets: boolean;
  autoCloseLatexEnv: boolean;
  formatOnSave: boolean;
  suggestOnTrigger: boolean;
  quickSuggestions: boolean;
  scrollBeyondLastLine: boolean;
  cursorStyle: "line" | "block" | "underline";
  cursorBlinking: "blink" | "smooth" | "phase" | "expand" | "solid";
}

export interface PdfViewerSettings {
  defaultZoom: "fit-page" | "fit-width" | "actual" | number;
  autoRefresh: boolean;
  splitViewMode: "horizontal" | "vertical" | "auto";
  showByDefault: boolean;
  syncTexHighlight: boolean;
  scrollSync: boolean;
}

export interface CompilationSettings {
  compileOnSave: boolean;
  buildDirectory: "source" | "build" | "output" | "custom";
  customBuildPath: string;
  cleanAuxFiles: boolean;
  maxErrors: number;
  showLogOnError: boolean;
  timeout: number;
  /** "auto" or a built-in / saved preamble ID, for files without their own. */
  defaultFilePreamble: string;
}

export interface SolutionSettings {
  initialLayout: SolutionLayout;
  lockSource: boolean;
  copyTags: boolean;
  compileOnSave: "inherit" | "always" | "never";
  showPdf: boolean;
}

export function solutionCompileOnSave(mode: SolutionSettings["compileOnSave"], global: boolean) {
  return mode === "inherit" ? global : mode === "always";
}

function readSolutionSettings(value?: Partial<SolutionSettings> | null): SolutionSettings {
  const defaults = DEFAULT_SETTINGS.solutions;
  const layout = value?.initialLayout;
  const compile = value?.compileOnSave;
  return {
    initialLayout: typeof layout === "string" && Object.prototype.hasOwnProperty.call(presets.solution, layout)
      ? layout : defaults.initialLayout,
    lockSource: typeof value?.lockSource === "boolean" ? value.lockSource : defaults.lockSource,
    copyTags: typeof value?.copyTags === "boolean" ? value.copyTags : defaults.copyTags,
    compileOnSave: compile === "always" || compile === "never" ? compile : defaults.compileOnSave,
    showPdf: typeof value?.showPdf === "boolean" ? value.showPdf : defaults.showPdf,
  };
}

export interface TexEngineSettings {
  defaultEngine: "pdflatex" | "xelatex" | "lualatex";
  pdflatexPath: string;
  xelatexPath: string;
  lualatexPath: string;
  dvisvgmPath: string;
  outputDirectory: string;
  shellEscape: boolean;
  synctex: boolean;
  bibtex: boolean;
}

export interface DatabaseSettings {
  defaultView: "table" | "graph" | "list";
  showMetadataPanel: boolean;
  tablePageSize: number;
  graphPhysics: boolean;
  graphAnimation: boolean;
  showFilePreview: boolean;
}

export interface AccessibilitySettings {
  highContrastMode: boolean;
  fontLigatures: boolean;
  letterSpacing: number;
  lineHeight: number;
  renderWhitespace: "none" | "boundary" | "selection" | "all";
  smoothScrolling: boolean;
  animationSpeed: "slow" | "normal" | "fast" | "none";
  reduceMotion: boolean;
}

export interface GeneralSettings {
  language: string;
  autoSave: boolean;
  startupBehavior: "restore" | "welcome" | "empty";
  confirmOnExit: boolean;
}

export interface CustomThemeOverrides {
  appBg?: string;
  sidebarBg?: string;
  headerBg?: string;
  statusBarBg?: string;
  panelBg?: string;
  primaryColor?: string;
  accentColor?: string;
  borderColor?: string;
}

/** Color mode preference */
export type ColorMode = "system" | "light" | "dark";

export interface CustomTheme {
  id: string;
  label: string;
  baseThemeId: string; // The theme this was based on
  overrides: CustomThemeOverrides;
}

export interface AppSettings {
  editor: EditorSettings;
  editorBehavior: EditorBehaviorSettings;
  pdfViewer: PdfViewerSettings;
  compilation: CompilationSettings;
  solutions: SolutionSettings;
  texEngine: TexEngineSettings;
  database: DatabaseSettings;
  accessibility: AccessibilitySettings;
  general: GeneralSettings;
  /** @deprecated Use colorMode + lightThemeId/darkThemeId instead. Kept for backward compat. */
  uiTheme: string;
  /** Color mode preference: system, light, or dark */
  colorMode: ColorMode;
  /** Theme ID to use when in light mode */
  lightThemeId: string;
  /** Theme ID to use when in dark mode */
  darkThemeId: string;
  customThemeOverrides?: CustomThemeOverrides;
  customThemes?: CustomTheme[];
  latexSyntaxHighlighting: LatexSyntaxHighlightingSettings;
  shortcuts: Record<string, string>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  editor: {
    fontSize: 14,
    fontFamily: "Consolas, monospace",
    wordWrap: "on",
    minimap: true,
    lineNumbers: "on",
    theme: "data-tex-dark",
    spellCheck: false,
  },
  editorBehavior: {
    tabSize: 4,
    insertSpaces: true,
    autoCloseBrackets: true,
    autoCloseLatexEnv: true,
    formatOnSave: false,
    suggestOnTrigger: true,
    quickSuggestions: true,
    scrollBeyondLastLine: true,
    cursorStyle: "line",
    cursorBlinking: "blink",
  },
  pdfViewer: {
    defaultZoom: "fit-width",
    autoRefresh: true,
    splitViewMode: "horizontal",
    showByDefault: true,
    syncTexHighlight: true,
    scrollSync: false,
  },
  solutions: {
    initialLayout: "last",
    lockSource: true,
    copyTags: false,
    compileOnSave: "inherit",
    showPdf: true,
  },
  compilation: {
    compileOnSave: false,
    buildDirectory: "source",
    customBuildPath: "",
    cleanAuxFiles: true,
    maxErrors: 50,
    showLogOnError: true,
    timeout: 60,
    defaultFilePreamble: "auto",
  },
  texEngine: {
    defaultEngine: "pdflatex",
    pdflatexPath: "pdflatex",
    xelatexPath: "xelatex",
    lualatexPath: "lualatex",
    dvisvgmPath: "dvisvgm",
    outputDirectory: "build",
    shellEscape: false,
    synctex: true,
    bibtex: false,
  },
  database: {
    defaultView: "table",
    showMetadataPanel: true,
    tablePageSize: 20,
    graphPhysics: true,
    graphAnimation: true,
    showFilePreview: true,
  },
  accessibility: {
    highContrastMode: false,
    fontLigatures: true,
    letterSpacing: 0,
    lineHeight: 1.5,
    renderWhitespace: "none",
    smoothScrolling: true,
    animationSpeed: "normal",
    reduceMotion: false,
  },
  general: {
    language: "en",
    autoSave: false,
    startupBehavior: "restore",
    confirmOnExit: true,
  },
  /** @deprecated */
  uiTheme: "dark-blue",
  colorMode: "system",
  lightThemeId: "light-blue",
  darkThemeId: "dark-blue",
  customThemeOverrides: {},
  customThemes: [],
  latexSyntaxHighlighting: DEFAULT_LATEX_SYNTAX_HIGHLIGHTING,
  shortcuts: {
    "file.save": "Ctrl+S",
    "file.saveAll": "Ctrl+Shift+S",
    "file.closeTab": "Ctrl+W",
    "view.toggleSidebar": "Ctrl+B",
    "view.openSettings": "Ctrl+,",
    "file.newTemplate": "Ctrl+Shift+N",
    "start.newDatabase": "Ctrl+Alt+N",
    "start.openFolderAsDatabase": "Ctrl+Alt+O",
    "editor.find": "Ctrl+F",
    "editor.replace": "Ctrl+H",
    "editor.toggleSolution": "Ctrl+Alt+S",
    "compilation.build": "F5",
  },
};

interface SettingsState {
  settings: AppSettings;
  updateSolutionSettings: (patch: Partial<SolutionSettings>) => void;
  updateEditorSetting: <K extends keyof EditorSettings>(
    key: K,
    value: EditorSettings[K]
  ) => void;
  updateEditorBehaviorSetting: <K extends keyof EditorBehaviorSettings>(
    key: K,
    value: EditorBehaviorSettings[K]
  ) => void;
  updatePdfViewerSetting: <K extends keyof PdfViewerSettings>(
    key: K,
    value: PdfViewerSettings[K]
  ) => void;
  updateCompilationSetting: <K extends keyof CompilationSettings>(
    key: K,
    value: CompilationSettings[K]
  ) => void;
  updateTexEngineSetting: <K extends keyof TexEngineSettings>(
    key: K,
    value: TexEngineSettings[K]
  ) => void;
  updateDatabaseSetting: <K extends keyof DatabaseSettings>(
    key: K,
    value: DatabaseSettings[K]
  ) => void;
  updateAccessibilitySetting: <K extends keyof AccessibilitySettings>(
    key: K,
    value: AccessibilitySettings[K]
  ) => void;
  updateGeneralSetting: <K extends keyof GeneralSettings>(
    key: K,
    value: GeneralSettings[K]
  ) => void;
  /** @deprecated Use setColorMode / setLightThemeId / setDarkThemeId */
  setUiTheme: (theme: string) => void;
  /** Set color mode (system, light, dark) */
  setColorMode: (mode: ColorMode) => void;
  /** Set theme ID for light mode */
  setLightThemeId: (themeId: string) => void;
  /** Set theme ID for dark mode */
  setDarkThemeId: (themeId: string) => void;
  updateCustomThemeOverride: (
    overrides: CustomThemeOverrides | undefined
  ) => void;
  addCustomTheme: (theme: CustomTheme) => void;
  removeCustomTheme: (id: string) => void;
  setLatexSyntaxColor: (
    themeId: LatexEditorThemeId,
    slotId: LatexSyntaxColorSlotId,
    color: string
  ) => void;
  resetLatexSyntaxColor: (
    themeId: LatexEditorThemeId,
    slotId: LatexSyntaxColorSlotId
  ) => void;
  setLatexSyntaxFontStyle: (
    themeId: LatexEditorThemeId,
    slotId: LatexSyntaxColorSlotId,
    fontStyle: LatexSyntaxFontStyle,
    enabled: boolean
  ) => void;
  resetLatexSyntaxFontStyles: (
    themeId: LatexEditorThemeId,
    slotId: LatexSyntaxColorSlotId
  ) => void;
  resetLatexSyntaxColorGroup: (
    themeId: LatexEditorThemeId,
    slotIds: readonly LatexSyntaxColorSlotId[]
  ) => void;
  resetLatexSyntaxTheme: (themeId: LatexEditorThemeId) => void;
  resetAllLatexSyntaxColors: () => void;
  updateShortcut: (id: string, keys: string) => void;
  resetShortcuts: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,

      // Actions
      updateSolutionSettings: (patch) =>
        set(({ settings }) => ({
          settings: {
            ...settings,
            solutions: readSolutionSettings({ ...settings.solutions, ...patch }),
          },
        })),

      updateEditorSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            editor: { ...state.settings.editor, [key]: value },
          },
        })),

      updateEditorBehaviorSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            editorBehavior: { ...state.settings.editorBehavior, [key]: value },
          },
        })),

      updatePdfViewerSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            pdfViewer: { ...state.settings.pdfViewer, [key]: value },
          },
        })),

      updateCompilationSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            compilation: { ...state.settings.compilation, [key]: value },
          },
        })),

      updateTexEngineSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            texEngine: { ...state.settings.texEngine, [key]: value },
          },
        })),

      updateDatabaseSetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            database: { ...state.settings.database, [key]: value },
          },
        })),

      updateAccessibilitySetting: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            accessibility: { ...state.settings.accessibility, [key]: value },
          },
        })),

      updateGeneralSetting: (key, value) =>
        set((state) => {
          if (key === "language") {
            i18n.changeLanguage(value as string);
          }
          return {
            settings: {
              ...state.settings,
              general: { ...state.settings.general, [key]: value },
            },
          };
        }),

      setUiTheme: (theme) =>
        set((state) => {
          const newSettings = { ...state.settings, uiTheme: theme };
          // Also update the appropriate theme ID based on the theme's appearance
          // This maintains backward compatibility
          const baseId = state.settings.customThemes?.find((item) => item.id === theme)?.baseThemeId ?? theme;
          const isDark = BUILTIN_THEMES_BY_ID[baseId]?.appearance !== "light";
          if (isDark) {
            newSettings.darkThemeId = theme;
          } else {
            newSettings.lightThemeId = theme;
          }
          return { settings: newSettings };
        }),

      setColorMode: (mode) =>
        set((state) => ({
          settings: { ...state.settings, colorMode: mode },
        })),

      setLightThemeId: (themeId) =>
        set((state) => ({
          settings: { ...state.settings, lightThemeId: themeId },
        })),

      setDarkThemeId: (themeId) =>
        set((state) => ({
          settings: { ...state.settings, darkThemeId: themeId },
        })),

      updateCustomThemeOverride: (overrides) =>
        set((state) => ({
          settings: { ...state.settings, customThemeOverrides: overrides },
        })),

      addCustomTheme: (theme) =>
        set((state) => ({
          settings: {
            ...state.settings,
            customThemes: [...(state.settings.customThemes || []), theme],
          },
        })),

      removeCustomTheme: (id) =>
        set((state) => ({
          settings: {
            ...state.settings,
            customThemes: (state.settings.customThemes || []).filter(
              (t) => t.id !== id
            ),
          },
        })),

      setLatexSyntaxColor: (themeId, slotId, color) => {
        const normalized = normalizeLatexSyntaxColor(color);
        if (!normalized) return;

        set((state) => {
          const currentTheme =
            state.settings.latexSyntaxHighlighting.themes[themeId] ?? {};
          const currentSlot = currentTheme[slotId] ?? {};
          if (currentSlot.foreground === normalized) return state;

          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: {
                version: 2,
                themes: {
                  ...state.settings.latexSyntaxHighlighting.themes,
                  [themeId]: {
                    ...currentTheme,
                    [slotId]: {
                      ...currentSlot,
                      foreground: normalized,
                    },
                  },
                },
              },
            },
          };
        });
      },

      resetLatexSyntaxColor: (themeId, slotId) =>
        set((state) => {
          const currentTheme =
            state.settings.latexSyntaxHighlighting.themes[themeId];
          const currentSlot = currentTheme?.[slotId];
          if (!currentTheme || currentSlot?.foreground === undefined) {
            return state;
          }

          const nextSlot: LatexSyntaxSlotOverride = { ...currentSlot };
          delete nextSlot.foreground;
          const nextTheme: LatexSyntaxSlotOverrides = { ...currentTheme };
          if (Object.keys(nextSlot).length === 0) {
            delete nextTheme[slotId];
          } else {
            nextTheme[slotId] = nextSlot;
          }
          const nextThemes = {
            ...state.settings.latexSyntaxHighlighting.themes,
          };
          if (Object.keys(nextTheme).length === 0) {
            delete nextThemes[themeId];
          } else {
            nextThemes[themeId] = nextTheme;
          }

          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: { version: 2, themes: nextThemes },
            },
          };
        }),

      setLatexSyntaxFontStyle: (
        themeId,
        slotId,
        fontStyle,
        enabled
      ) =>
        set((state) => {
          const currentTheme =
            state.settings.latexSyntaxHighlighting.themes[themeId] ?? {};
          const currentSlot = currentTheme[slotId] ?? {};
          if (currentSlot.fontStyles?.[fontStyle] === enabled) return state;

          const candidate = sanitizeLatexSyntaxHighlightingSettings({
            version: 2,
            themes: {
              ...state.settings.latexSyntaxHighlighting.themes,
              [themeId]: {
                ...currentTheme,
                [slotId]: {
                  ...currentSlot,
                  fontStyles: {
                    ...currentSlot.fontStyles,
                    [fontStyle]: enabled,
                  },
                },
              },
            },
          });

          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: candidate,
            },
          };
        }),

      resetLatexSyntaxFontStyles: (themeId, slotId) =>
        set((state) => {
          const currentTheme =
            state.settings.latexSyntaxHighlighting.themes[themeId];
          const currentSlot = currentTheme?.[slotId];
          if (!currentTheme || currentSlot?.fontStyles === undefined) {
            return state;
          }

          const nextSlot: LatexSyntaxSlotOverride = { ...currentSlot };
          delete nextSlot.fontStyles;
          const nextTheme: LatexSyntaxSlotOverrides = { ...currentTheme };
          if (Object.keys(nextSlot).length === 0) {
            delete nextTheme[slotId];
          } else {
            nextTheme[slotId] = nextSlot;
          }
          const nextThemes = {
            ...state.settings.latexSyntaxHighlighting.themes,
          };
          if (Object.keys(nextTheme).length === 0) {
            delete nextThemes[themeId];
          } else {
            nextThemes[themeId] = nextTheme;
          }

          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: { version: 2, themes: nextThemes },
            },
          };
        }),

      resetLatexSyntaxColorGroup: (themeId, slotIds) =>
        set((state) => {
          const currentTheme =
            state.settings.latexSyntaxHighlighting.themes[themeId];
          if (!currentTheme) return state;

          const nextTheme: LatexSyntaxSlotOverrides = { ...currentTheme };
          let changed = false;
          for (const slotId of slotIds) {
            if (nextTheme[slotId] !== undefined) {
              delete nextTheme[slotId];
              changed = true;
            }
          }
          if (!changed) return state;

          const nextThemes = {
            ...state.settings.latexSyntaxHighlighting.themes,
          };
          if (Object.keys(nextTheme).length === 0) {
            delete nextThemes[themeId];
          } else {
            nextThemes[themeId] = nextTheme;
          }

          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: { version: 2, themes: nextThemes },
            },
          };
        }),

      resetLatexSyntaxTheme: (themeId) =>
        set((state) => {
          if (!state.settings.latexSyntaxHighlighting.themes[themeId]) {
            return state;
          }
          const nextThemes = {
            ...state.settings.latexSyntaxHighlighting.themes,
          };
          delete nextThemes[themeId];
          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: { version: 2, themes: nextThemes },
            },
          };
        }),

      resetAllLatexSyntaxColors: () =>
        set((state) => {
          if (
            Object.keys(state.settings.latexSyntaxHighlighting.themes)
              .length === 0
          ) {
            return state;
          }
          return {
            settings: {
              ...state.settings,
              latexSyntaxHighlighting: DEFAULT_LATEX_SYNTAX_HIGHLIGHTING,
            },
          };
        }),

      updateShortcut: (id, keys) =>
        set((state) => ({
          settings: {
            ...state.settings,
            shortcuts: { ...state.settings.shortcuts, [id]: keys },
          },
        })),

      resetShortcuts: () =>
        set((state) => ({
          settings: {
            ...state.settings,
            shortcuts: DEFAULT_SETTINGS.shortcuts,
          },
        })),
    }),
    {
      name: "app-settings-store", // unique name
      // Custom merge to handle migrations if needed
      merge: (persistedState: any, currentState) => {
        // Simple merge for now, but we could add logic here similar to the old useSettings
        if (!persistedState || !persistedState.settings) return currentState;

        // Merge partial settings
        const loadedSettings = persistedState.settings as AppSettings;

        // Migration: old uiTheme -> new colorMode + lightThemeId/darkThemeId
        let migratedColorMode: ColorMode = "system";
        let migratedLightThemeId = DEFAULT_SETTINGS.lightThemeId;
        let migratedDarkThemeId = DEFAULT_SETTINGS.darkThemeId;

        if (loadedSettings.uiTheme && !loadedSettings.colorMode) {
          const oldTheme = loadedSettings.uiTheme;
          const baseId = loadedSettings.customThemes?.find((item) => item.id === oldTheme)?.baseThemeId ?? oldTheme;
          const isDark = BUILTIN_THEMES_BY_ID[baseId]?.appearance !== "light";
          if (isDark) {
            migratedDarkThemeId = oldTheme;
            migratedLightThemeId = DEFAULT_SETTINGS.lightThemeId;
          } else {
            migratedLightThemeId = oldTheme;
            migratedDarkThemeId = DEFAULT_SETTINGS.darkThemeId;
          }
          // Keep explicit mode to preserve user's current appearance
          migratedColorMode = isDark ? "dark" : "light";
        } else {
          migratedColorMode = loadedSettings.colorMode ?? "system";
          migratedLightThemeId = loadedSettings.lightThemeId ?? DEFAULT_SETTINGS.lightThemeId;
          migratedDarkThemeId = loadedSettings.darkThemeId ?? DEFAULT_SETTINGS.darkThemeId;
        }

        // Ensure new fields (like shortcuts) are present
        const mergedSettings = {
          ...DEFAULT_SETTINGS,
          ...loadedSettings,
          colorMode: migratedColorMode,
          lightThemeId: migratedLightThemeId,
          darkThemeId: migratedDarkThemeId,
          solutions: readSolutionSettings(loadedSettings.solutions),
          editor: {
            ...DEFAULT_SETTINGS.editor,
            ...(loadedSettings.editor || {}),
          },
          editorBehavior: {
            ...DEFAULT_SETTINGS.editorBehavior,
            ...(loadedSettings.editorBehavior || {}),
          },
          pdfViewer: {
            ...DEFAULT_SETTINGS.pdfViewer,
            ...(loadedSettings.pdfViewer || {}),
          },
          texEngine: {
            ...DEFAULT_SETTINGS.texEngine,
            ...(loadedSettings.texEngine || {}),
          },
          compilation: {
            ...DEFAULT_SETTINGS.compilation,
            ...(loadedSettings.compilation || {}),
          },
          database: {
            ...DEFAULT_SETTINGS.database,
            ...(loadedSettings.database || {}),
          },
          accessibility: {
            ...DEFAULT_SETTINGS.accessibility,
            ...(loadedSettings.accessibility || {}),
          },
          general: {
            ...DEFAULT_SETTINGS.general,
            ...(loadedSettings.general || {}),
          },
          latexSyntaxHighlighting: sanitizeLatexSyntaxHighlightingSettings(
            loadedSettings.latexSyntaxHighlighting,
          ),
          shortcuts: {
            ...DEFAULT_SETTINGS.shortcuts,
            ...(loadedSettings.shortcuts || {}),
          },
        };

        return {
          ...currentState,
          settings: mergedSettings,
        };
      },
      onRehydrateStorage: () => (state) => {
        const language = state?.settings?.general?.language;
        if (language && i18n.language !== language) {
          void i18n.changeLanguage(language);
        }
      },
    }
  )
);
