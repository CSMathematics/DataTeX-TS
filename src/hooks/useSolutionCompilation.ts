import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../stores/settingsStore";
import type { AppTab } from "../stores/useTabsStore";
import type { LogEntry } from "../utils/logParser";
import type { PdfViewMemory } from "../components/database/PdfViewerContainer";

interface BuildResult {
  texPath: string | null;
  lineOffset: number;
  entries: LogEntry[];
  error: string | null;
}

interface Build {
  sourceId: string;
  running?: string;
  preview?: { id: string; texPath: string; lineOffset: number; synctex: boolean; viewMemory: PdfViewMemory };
  entries: LogEntry[];
  showLog: boolean;
  error?: string;
}

const release = (compilationId: string) => {
  void invoke("release_solution_preview_cmd", { compilationId }).catch(console.error);
};

function dispose(build: Build) {
  if (build.running) void invoke("stop_compile", { compilationId: build.running }).catch(console.error);
  if (build.preview) release(build.preview.id);
}

/** Each solution owns its jobs and PDF until the source tab closes. */
export function useSolutionCompilation(tabs: AppTab[], sourceId: string | null, solutionId = sourceId) {
  const { t } = useTranslation();
  const builds = useRef(new Map<string, Build>());
  const [results, setResults] = useState(() => new Map<string, Build>());
  const current = solutionId ? results.get(solutionId) : undefined;
  const publish = useCallback((id: string, build: Build) => {
    builds.current.set(id, build);
    setResults(new Map(builds.current));
  }, []);

  useEffect(() => {
    const jobs = builds.current;
    return () => {
      jobs.forEach(dispose);
      jobs.clear();
    };
  }, []);
  useEffect(() => {
    const jobs = builds.current;
    const size = jobs.size;
    for (const [id, build] of jobs) {
      if (tabs.some((tab) => tab.id === build.sourceId)) continue;
      jobs.delete(id);
      dispose(build);
    }
    if (jobs.size !== size) setResults(new Map(jobs));
  }, [tabs]);

  const compile = useCallback(async (draft: string, source: string, engine: string, solutionPreamble?: string | null, solutionPath?: string | null) => {
    if (!sourceId || !solutionId) return;
    const previous = builds.current.get(solutionId);
    if (previous?.running) return;
    if (!draft.trim()) {
      notifications.show({ color: "yellow", message: t("solution.emptyDraft") });
      return;
    }
    const compilationId = globalThis.crypto?.randomUUID?.() ?? `draft-${Date.now()}-${Math.random()}`;
    const { texEngine, compilation } = useSettingsStore.getState().settings;
    const { synctex, shellEscape } = texEngine;
    publish(solutionId, { sourceId, running: compilationId, preview: previous?.preview, showLog: false, entries: [] });
    let result: BuildResult;
    try {
      result = await invoke<BuildResult>("compile_solution_cmd", {
        compilationId,
        request: {
          sourcePath: sourceId, source, draft, engine, synctex, shellEscape,
          solutionPreamble, solutionPath,
          defaultPreamble: compilation.defaultFilePreamble,
        },
      });
    } catch (error) {
      result = { texPath: null, lineOffset: 0, entries: [], error: String(error) };
    }
    const { texPath, lineOffset, error } = result;
    if (builds.current.get(solutionId)?.running !== compilationId) {
      if (texPath) release(compilationId);
      return;
    }
    let count = 0;
    const entries = result.entries.filter((item) =>
      item.type !== "error" || ++count <= compilation.maxErrors);
    const message = error && (entries.find((item) => item.type === "error")?.message || error);
    if (message) {
      notifications.show({
        color: "red", title: `${t("solution.buildError")} · ${sourceId.split(/[\\/]/).pop()}`,
        message: message.slice(0, 500),
      });
    }
    if (texPath && previous?.preview) release(previous.preview.id);
    publish(solutionId, {
      sourceId,
      preview: texPath ? {
        id: compilationId, texPath, lineOffset, synctex, viewMemory: previous?.preview?.viewMemory ?? {},
      } : previous?.preview,
      entries, error: message || undefined,
      showLog: compilation.showLogOnError && entries.some((item) => item.type === "error"),
    });
  }, [sourceId, solutionId, publish, t]);

  const stop = useCallback(async () => {
    if (!solutionId) return;
    const build = builds.current.get(solutionId);
    if (!build?.running) return;
    publish(solutionId, { ...build, running: undefined });
    try {
      await invoke("stop_compile", { compilationId: build.running });
    } catch (error) {
      notifications.show({ color: "red", message: String(error) });
    }
  }, [solutionId, publish]);

  const closeLog = () => {
    if (solutionId && current) publish(solutionId, { ...current, showLog: false });
  };
  const openLog = () => {
    if (solutionId && current) publish(solutionId, { ...current, showLog: true });
  };
  return { ...current, isCompiling: Boolean(current?.running), compile, stop, closeLog, openLog };
}
