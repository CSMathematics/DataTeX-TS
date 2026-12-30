import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useDatabaseStore } from "../stores/databaseStore";
import { useSettingsStore } from "../stores/settingsStore";
import { parseLatexLog, LogEntry } from "../utils/logParser";
import { latexEngineName, resolveLatexEngine } from "../data/preambles";

const PDF_SOURCE_EXTENSION = /\.(?:tex|sty|cls|bib|dtx|ins)$/i;

interface UsePdfAutoRefreshOptions {
  sourcePath: string | null;
  onPdfChanged: (sourcePath: string) => void;
}

interface CompiledPdfChange {
  sourcePath: string;
  pdfPath: string;
}

// The compile command owns its final refresh. Between builds, observe external
// rewrites of that output. Watcher notices can also be directory/log changes.
function usePdfAutoRefresh({
  sourcePath,
  onPdfChanged,
}: UsePdfAutoRefreshOptions) {
  useEffect(() => {
    if (!sourcePath || !PDF_SOURCE_EXTENSION.test(sourcePath)) return;
    const pdfPath = sourcePath.replace(PDF_SOURCE_EXTENSION, ".pdf");
    let disposed = false;
    let watching = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    const unlisten: (() => void)[] = [];
    let lastStamp: string | null = null;
    let checkId = 0;
    const check = async (baseline = false) => {
      const id = ++checkId;
      try {
        const { stat } = await import("@tauri-apps/plugin-fs");
        const info = await stat(pdfPath);
        if (disposed || id !== checkId || !info.isFile || info.size <= 0) return;
        const stamp = `${info.mtime?.getTime()}:${info.size}`;
        if (stamp === lastStamp) return;
        lastStamp = stamp;
        if (!baseline) onPdfChanged(sourcePath);
      } catch {
        // A compiler can temporarily remove or truncate its output.
      }
    };

    const startPolling = () => {
      if (!disposed && !pollTimer) pollTimer = setInterval(() => void check(), 1000);
    };
    const subscribe = async () => {
      await check(true);
      if (disposed) return;
      const stopChanges = await listen<CompiledPdfChange>("compiled-pdf-changed", ({ payload }) => {
        if (!disposed && payload.sourcePath === sourcePath && payload.pdfPath === pdfPath) {
          void check();
        }
      });
      if (disposed) return stopChanges();
      unlisten.push(stopChanges);
      const stopErrors = await listen("compiled-pdf-watch-error", startPolling);
      if (disposed) return stopErrors();
      unlisten.push(stopErrors);
      watching = true;
      await invoke("watch_compiled_pdf_cmd", { sourcePath });
      // Catch a replacement between reading the baseline and attaching notify.
      if (!disposed) await check();
    };
    void subscribe().catch(startPolling);

    return () => {
      disposed = true;
      clearInterval(pollTimer);
      unlisten.forEach((stop) => stop());
      if (watching) void invoke("unwatch_compiled_pdf_cmd").catch(() => {});
    };
  }, [sourcePath, onPdfChanged]);
}

interface UseCompilationOptions {
  activeTab: any; // Type should be imported if available
  isTexFile: boolean;
  onSave: (id: string) => Promise<boolean>;
  setCompileError: (error: string | null) => void;
}

export interface CompileOutcome {
  ok: boolean;
  filePath?: string;
  error?: string;
}

interface UseCompilationReturn {
  isCompiling: boolean;
  logEntries: LogEntry[];
  showLogPanel: boolean;
  setShowLogPanel: React.Dispatch<React.SetStateAction<boolean>>;
  pdfRefreshTrigger: number;
  handleCompile: (engine?: string) => Promise<CompileOutcome>;
  handleStopCompile: () => Promise<void>;
  handleCloseLogPanel: () => void;
}

export function useCompilation({
  activeTab,
  isTexFile,
  onSave,
  setCompileError,
}: UseCompilationOptions): UseCompilationReturn {
  const [isCompiling, setIsCompiling] = useState(false);
  // compileError managed externally
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [showLogPanel, setShowLogPanel] = useState(false);

  // Compilation diagnostics belong to the document that produced them.
  useEffect(() => {
    setLogEntries([]);
    setShowLogPanel(false);
  }, [activeTab?.id]);
  const [pdfRefreshVersions, setPdfRefreshVersions] = useState<
    Record<string, number>
  >({});
  const pdfRefreshTrigger = activeTab?.id
    ? (pdfRefreshVersions[activeTab.id] ?? 0)
    : 0;
  const compilationBusyRef = useRef(false);
  const activeCompilationIdRef = useRef<string | null>(null);
  const activeTabIdRef = useRef<string | undefined>(activeTab?.id);
  activeTabIdRef.current = activeTab?.id;
  const [compiledSource, setCompiledSource] = useState<string | null>(null);

  // Settings > PDF Viewer > "Auto Refresh PDF" governs whether a finished
  // compile reloads the viewer.
  const autoRefreshPdf = useSettingsStore(
    (store) => store.settings.pdfViewer.autoRefresh,
  );
  const defaultFilePreamble = useSettingsStore(
    (store) => store.settings.compilation.defaultFilePreamble || "auto",
  );

  const refreshPdfForSource = useCallback(
    (sourcePath: string) => {
      if (!useSettingsStore.getState().settings.pdfViewer.autoRefresh) return;
      setPdfRefreshVersions((previous) => ({
        ...previous,
        [sourcePath]: (previous[sourcePath] ?? 0) + 1,
      }));
    },
    [],
  );

  usePdfAutoRefresh({
    // Ignore intermediate passes, failed compiles and notifications for the
    // same write that the successful command already reported.
    sourcePath: autoRefreshPdf && !isCompiling ? compiledSource : null,
    onPdfChanged: refreshPdfForSource,
  });

  const handleCompile = useCallback(
    async (engine?: string): Promise<CompileOutcome> => {
      if (!activeTab || !activeTab.id || !isTexFile) {
        return { ok: false, error: "No active LaTeX document." };
      }
      if (compilationBusyRef.current) {
        return { ok: false, error: "Compilation is already in progress." };
      }
      compilationBusyRef.current = true;

      // Save before compiling
      let saved = false;
      try {
        saved = await onSave(activeTab.id);
      } catch (error) {
        setCompileError(String(error));
      }
      if (!saved) {
        compilationBusyRef.current = false;
        return {
          ok: false,
          error: "The document could not be saved before compilation.",
        };
      }

      const filePath = activeTab.id;
      let outcome: CompileOutcome = { ok: false, filePath };
      let compileFailure: string | null = null;
      const compilationId =
        globalThis.crypto?.randomUUID?.() ??
        `compile-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      activeCompilationIdRef.current = compilationId;

      try {
        setIsCompiling(true);
        setCompileError(null);
        setLogEntries([]);

        const texSettings = useSettingsStore.getState().settings.texEngine;
        const defaultEngine = resolveLatexEngine(texSettings);

        // --- DYNAMIC COMPILATION CHECK ---
        const { resources, allLoadedResources } = useDatabaseStore.getState();
        const resource = resources.find((row) => row.path === filePath)
          ?? allLoadedResources.find((row) => row.path === filePath);
        const resourceId = resource
          ? ["file", "document", "table", "figure"].includes(resource.kind) && /\.tex$/i.test(filePath) ? resource.id : null
          : await invoke<string | null>("find_latex_resource_id_cmd", { path: filePath });

        // Resolve saved preambles in Rust, including older typed-only rows.
        // An editor snapshot must not turn a previous choice into an override.
        if (resourceId) {
          await invoke("compile_resource_cmd", {
            id: resourceId,
            engine: latexEngineName(engine) ? resolveLatexEngine(texSettings, undefined, engine).command : undefined,
            defaultEngine: defaultEngine.command,
            defaultPreamble: defaultFilePreamble,
            shellEscape: texSettings.shellEscape,
            synctex: texSettings.synctex,
            compilationId,
          });
        } else {
          const args = ["-interaction=nonstopmode"];
          if (texSettings.synctex) args.push("-synctex=1");
          if (texSettings.shellEscape) args.push("-shell-escape");
          await invoke("compile_tex", {
            filePath,
            engine: engine && !latexEngineName(engine)
              ? engine
              : resolveLatexEngine(texSettings, undefined, engine).command,
            args,
            outputDir: "",
            compilationId,
          });
        }

        setCompiledSource(filePath);
        refreshPdfForSource(filePath);
        outcome = { ok: true, filePath };
      } catch (error: any) {
        const message = String(error);
        compileFailure = message;
        setCompileError(message);
        outcome = { ok: false, filePath, error: message };
      } finally {
        let parsedEntries: LogEntry[] = [];
        try {
          const { exists } = await import("@tauri-apps/plugin-fs");
          const logPath = filePath.replace(/\.tex$/i, ".log");
          const doesLogExist = await exists(logPath);
          if (doesLogExist) {
            parsedEntries = await parseLatexLog(logPath);
          }
        } catch {
          // Failed to read/parse log file; compileFailure fallback covers errors.
        }
        const compilationSettings = useSettingsStore.getState().settings.compilation;
        const maxErrors = compilationSettings.maxErrors ?? 100;
        const showLogOnError = compilationSettings.showLogOnError ?? true;
        let shownErrors = 0;
        const limitedEntries = parsedEntries.filter((entry: LogEntry) => {
          if (entry.type !== "error") return true;
          shownErrors += 1;
          return shownErrors <= maxErrors;
        });
        const hasLogErrors = limitedEntries.some(
          (e: LogEntry) => e.type === "error",
        );
        if (compileFailure && !hasLogErrors) {
          limitedEntries.unshift({
            type: "error",
            message: compileFailure,
            line: 0,
          });
        }
        if (activeTabIdRef.current === filePath) {
          setLogEntries(limitedEntries);
          const hasErrors = limitedEntries.some(
            (e: LogEntry) => e.type === "error",
          );
          if (hasErrors && showLogOnError) setShowLogPanel(true);
        }
        setIsCompiling(false);
        compilationBusyRef.current = false;
        if (activeCompilationIdRef.current === compilationId) {
          activeCompilationIdRef.current = null;
        }
      }
      return outcome;
    },
    [
      activeTab,
      isTexFile,
      onSave,
      refreshPdfForSource,
      setCompileError,
      defaultFilePreamble,
    ],
  );

  const handleStopCompile = useCallback(async () => {
    const compilationId = activeCompilationIdRef.current;
    if (!compilationId) return;

    setCompileError("Stopping compilation…");
    try {
      await invoke("stop_compile", { compilationId });
      setCompileError("Compilation stopped by user.");
    } catch (error) {
      setCompileError(`Failed to stop compilation: ${String(error)}`);
    }
  }, [setCompileError]);

  const handleCloseLogPanel = useCallback(() => {
    setShowLogPanel(false);
  }, []);

  return {
    isCompiling,
    logEntries,
    showLogPanel,
    setShowLogPanel,
    pdfRefreshTrigger,
    handleCompile,
    handleStopCompile,
    handleCloseLogPanel,
  };
}
