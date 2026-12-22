import { invoke } from "@tauri-apps/api/core";
import { notifications } from "@mantine/notifications";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AUTO_PREAMBLE_ID,
  BUILTIN_PREAMBLES,
  composePreamble,
  hasDocumentClass,
  preambleResourceLabel,
  readPreambleReference,
  resolveLatexEngine,
} from "../../data/preambles";
import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { firstPreambleError, type PreambleIssue } from "./preambleValidation";

export { AUTO_PREAMBLE_ID } from "../../data/preambles";

export type PreambleEntryKind = "auto" | "builtin" | "user";

export interface PreambleEntry {
  id: string;
  kind: PreambleEntryKind;
  label: string;
  description?: string;
  path?: string;
  collection?: string;
  usageCount: number;
  usedBy: Resource[];
  isDefault: boolean;
}

/**
 * Merge every source the app already holds. Later arrays win for the same id,
 * so pass the freshest snapshot last.
 */
export const mergeResources = (...sources: Resource[][]): Resource[] => {
  const byId = new Map<string, Resource>();
  for (const source of sources) {
    for (const resource of source) byId.set(resource.id, resource);
  }
  return [...byId.values()];
};

export const buildPreambleUsage = (resources: Resource[]) => {
  const counts = new Map<string, number>();
  const users = new Map<string, Resource[]>();
  for (const resource of resources) {
    if (resource.kind === "preamble") continue;
    const reference = readPreambleReference(resource.metadata);
    if (!reference) continue;
    counts.set(reference, (counts.get(reference) ?? 0) + 1);
    const list = users.get(reference);
    if (list) list.push(resource);
    else users.set(reference, [resource]);
  }
  return { counts, users };
};

const readFragment = async (engine: string): Promise<string> => {
  const generated = await invoke<string>("fragment_preamble_cmd", { engine });
  return `${generated.trimEnd()}\n`;
};

const syncPreambleContent = async (resourceId: string): Promise<boolean> => {
  try {
    await invoke("sync_preamble_content_cmd", { resourceId });
    return true;
  } catch {
    return false;
  }
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface UsePreambleLibraryOptions {
  /** Path of the file open in the editor, used by "Assign to current file". */
  activeFilePath?: string | null;
  targetResourceId?: string;
  activeFileSource?: string;
  activeFileEngine?: string;
}

type Operation = "save" | "sync" | "test" | "create" | "rename" | "remove" | "assign";

type EditorSnapshot = {
  key: string;
  content: string;
  savedContent: string;
  error?: string;
};

export interface PreambleReference {
  id: string;
  count: number;
  users: Resource[];
}

export interface PreambleLibrary {
  entries: PreambleEntry[];
  autoEntry: PreambleEntry;
  builtinEntries: PreambleEntry[];
  userEntries: PreambleEntry[];
  /** Ids referenced by files that no longer resolve to a known preamble. */
  missingReferences: PreambleReference[];
  catalogStatus: "loading" | "ready" | "error";
  selectedId: string | null;
  selectedEntry: PreambleEntry | null;
  content: string;
  savedContent: string;
  dirty: boolean;
  readOnly: boolean;
  loadingContent: boolean;
  contentError?: string;
  issue: PreambleIssue | null;
  autoContent: string;
  autoLoading: boolean;
  autoError: string | null;
  defaultPreambleId: string;
  defaultEngine: string;
  operation: Operation | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
  syncWarning: string | null;
  testPdf: string | null;
  activeFilePath?: string | null;
  activeFileResource: Resource | null;
  targetHasDocumentClass: boolean;
  targetSourceStatus: "loading" | "ready" | "error";
  selectEntry: (id: string | null) => void;
  setContent: (value: string) => void;
  discardDraft: () => void;
  clearFeedback: () => void;
  refresh: () => Promise<void>;
  retryAuto: () => void;
  retryRead: () => void;
  retrySync: () => Promise<void>;
  save: (notifyOnSyncError?: boolean) => Promise<boolean>;
  setAsDefault: (id?: string) => void;
  testCompile: () => Promise<void>;
  createPreamble: (
    sourceId: string,
    targetPath: string,
    collection: string,
  ) => Promise<string | null>;
  renameSelected: (title: string) => Promise<boolean>;
  removeSelected: () => Promise<boolean>;
  assignToFile: (preambleId: string | null, filePath?: string | null) => Promise<boolean>;
}

export const usePreambleLibrary = (
  options: UsePreambleLibraryOptions = {},
): PreambleLibrary => {
  const { activeFilePath, activeFileSource, activeFileEngine, targetResourceId } = options;
  const { t } = useTranslation();
  const collections = useDatabaseStore((state) => state.collections);
  const storedResources = useDatabaseStore((state) => state.allLoadedResources);
  const currentResources = useDatabaseStore((state) => state.resources);
  const defaultPreambleId = useSettingsStore(
    (state) => state.settings.compilation.defaultFilePreamble || AUTO_PREAMBLE_ID,
  );
  const updateCompilationSetting = useSettingsStore(
    (state) => state.updateCompilationSetting,
  );
  const texSettings = useSettingsStore((state) => state.settings.texEngine);
  const collectionNames = useMemo(
    () => collections.map((collection) => collection.name),
    [collections],
  );
  const collectionKey = collectionNames.slice().sort().join("\u0000");

  const [fetchedResources, setFetchedResources] = useState<Resource[] | null>(
    null,
  );
  const [catalogStatus, setCatalogStatus] = useState<PreambleLibrary["catalogStatus"]>("loading");
  const request = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<EditorSnapshot | null>(null);
  const [readRevision, setReadRevision] = useState(0);
  const [autoContent, setAutoContent] = useState("");
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [autoRevision, setAutoRevision] = useState(0);
  const [operation, setOperation] = useState<Operation | null>(null);
  const operationRef = useRef<Operation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unsynced, setUnsynced] = useState<ReadonlySet<string>>(() => new Set());
  const [testResult, setTestResult] = useState<{ key: string; content: string; engine: string; pdf: string } | null>(null);

  const fetchAllResources = useCallback(async (): Promise<Resource[] | null> => {
    const names = useDatabaseStore.getState().collections.map((c) => c.name);
    if (names.length === 0) return [];
    try {
      return await invoke<Resource[]>("get_resources_by_collections_cmd", {
        collections: names,
        includePreambleAssignments: true,
      });
    } catch {
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    const version = ++request.current;
    const rows = await fetchAllResources();
    if (version !== request.current) return;
    if (rows) setFetchedResources(rows);
    setCatalogStatus(rows ? "ready" : "error");
  }, [fetchAllResources]);

  useEffect(() => {
    setCatalogStatus("loading");
    void refresh();
    return () => { ++request.current; };
  }, [refresh, collectionKey]);

  const resources = useMemo(
    () => fetchedResources ?? mergeResources(storedResources, currentResources),
    [storedResources, currentResources, fetchedResources],
  );
  const resourcesRef = useRef(resources);
  resourcesRef.current = resources;
  const activeFileResource = useMemo(
    () => resources.find((resource) =>
      (targetResourceId ? resource.id === targetResourceId : resource.path === activeFilePath) &&
      ["file", "document", "table", "figure"].includes(resource.kind) &&
      /\.tex$/i.test(resource.path),
    ) ?? null,
    [resources, activeFilePath, targetResourceId],
  );
  const targetPath = activeFileResource?.path;
  const targetDraft = targetPath === activeFilePath ? activeFileSource : undefined;
  const [targetSource, setTargetSource] = useState<{ path: string; embedded?: boolean } | null>(null);
  const targetSourceStatus = targetPath && targetDraft === undefined
    ? targetSource?.path !== targetPath ? "loading" : targetSource.embedded === undefined ? "error" : "ready"
    : "ready";
  const targetHasDocumentClass = targetDraft !== undefined
    ? hasDocumentClass(targetDraft)
    : targetSource?.path === targetPath && targetSource?.embedded === true;
  useEffect(() => {
    if (!activeFileResource?.id || !targetPath || targetDraft !== undefined) return;
    let active = true;
    invoke<boolean | null>("get_tex_file_preamble_state_cmd", { resourceId: activeFileResource.id }).then(
      (embedded) => { if (active) setTargetSource({ path: targetPath, embedded: embedded ?? undefined }); },
      () => { if (active) setTargetSource({ path: targetPath }); },
    );
    return () => { active = false; };
  }, [activeFileResource?.id, targetPath, targetDraft]);

  const { name: defaultEngine, command: engineCommand } = resolveLatexEngine(
    texSettings, activeFileResource?.metadata?.buildCommand,
    targetPath === activeFilePath ? activeFileEngine : undefined,
  );

  // The Auto entry is generated on demand by the backend for the active engine.
  useEffect(() => {
    let cancelled = false;
    setAutoLoading(true);
    setAutoError(null);
    readFragment(defaultEngine)
      .then((text) => {
        if (!cancelled) setAutoContent(text);
      })
      .catch((err) => {
        if (!cancelled) setAutoError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setAutoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [defaultEngine, autoRevision]);

  const retryAuto = useCallback(() => setAutoRevision((revision) => revision + 1), []);

  const { counts, users } = useMemo(
    () => buildPreambleUsage(resources),
    [resources],
  );

  const entries = useMemo(() => {
    const autoEntry: PreambleEntry = {
      id: AUTO_PREAMBLE_ID,
      kind: "auto",
      label: t("preambles.autoLabel", { defaultValue: "Auto (fragment)" }),
      usageCount: counts.get(AUTO_PREAMBLE_ID) ?? 0,
      usedBy: users.get(AUTO_PREAMBLE_ID) ?? [],
      isDefault: defaultPreambleId === AUTO_PREAMBLE_ID,
    };
    const builtinEntries: PreambleEntry[] = BUILTIN_PREAMBLES.map(
      (template) => ({
        id: template.id,
        kind: "builtin" as const,
        label: t(`preambles.templates.${template.id.slice("builtin:".length)}.label`, { defaultValue: template.label }),
        description: t(`preambles.templates.${template.id.slice("builtin:".length)}.description`, { defaultValue: template.description }),
        usageCount: counts.get(template.id) ?? 0,
        usedBy: users.get(template.id) ?? [],
        isDefault: defaultPreambleId === template.id,
      }),
    );
    const userEntries: PreambleEntry[] = resources
      .filter((resource) => resource.kind === "preamble")
      .map((resource) => ({
        id: resource.id,
        kind: "user" as const,
        label: preambleResourceLabel(resource),
        path: resource.path,
        collection: resource.collection,
        usageCount: counts.get(resource.id) ?? 0,
        usedBy: users.get(resource.id) ?? [],
        isDefault: defaultPreambleId === resource.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [autoEntry, ...builtinEntries, ...userEntries];
  }, [resources, counts, users, defaultPreambleId, t]);

  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  const missingReferences = useMemo(() => {
    const known = new Set(entries.map((entry) => entry.id));
    const missing: PreambleReference[] = [];
    for (const [id, count] of counts) {
      if (known.has(id)) continue;
      missing.push({ id, count, users: users.get(id) ?? [] });
    }
    return missing.sort((a, b) => a.id.localeCompare(b.id));
  }, [counts, users, entries]);
  const selectedKind = selectedEntry?.kind;
  const selectedPath = selectedEntry?.path;
  const selectedEntryId = selectedEntry?.id;
  const editorKey = selectedEntryId && selectedKind === "user"
    ? `${selectedEntryId}\0${selectedPath}\0${readRevision}`
    : null;
  const loaded = editorKey !== null && snapshot?.key === editorKey ? snapshot : null;
  const loadingContent = editorKey !== null && !loaded;
  const content = selectedKind === "builtin"
    ? BUILTIN_PREAMBLES.find((template) => template.id === selectedEntryId)?.content ?? ""
    : loaded?.content ?? "";
  const savedContent = loaded?.savedContent ?? content;
  const dirty = Boolean(loaded && content !== savedContent);
  const contentRef = useRef({ key: selectedEntryId, content, engine: defaultEngine });
  contentRef.current = { key: selectedEntryId, content, engine: defaultEngine };

  useEffect(() => {
    if (!editorKey || !selectedEntryId) return;
    let active = true;
    invoke<string>("read_preamble_resource_cmd", { resourceId: selectedEntryId }).then(
      (text) => {
        if (active) setSnapshot({ key: editorKey, content: text, savedContent: text });
      },
      (err) => {
        if (active) setSnapshot({ key: editorKey, content: "", savedContent: "", error: errorMessage(err) });
      },
    );
    return () => { active = false; };
  }, [editorKey, selectedEntryId]);

  const retryRead = useCallback(() => setReadRevision((revision) => revision + 1), []);

  const begin = useCallback((action: Operation) => {
    if (operationRef.current) return false;
    operationRef.current = action;
    setOperation(action);
    setError(null);
    setNotice(null);
    return true;
  }, []);

  const end = useCallback(() => {
    operationRef.current = null;
    setOperation(null);
  }, []);

  const selectEntry = useCallback((id: string | null) => {
    if (id === selectedId || operationRef.current) return;
    setSelectedId(id);
    setSnapshot(null);
    setError(null);
    setNotice(null);
    setTestResult(null);
  }, [selectedId]);

  const setContent = useCallback((value: string) => {
    if (operationRef.current === "save") return;
    setSnapshot((previous) => previous && previous.key === editorKey && !previous.error
      ? { ...previous, content: value } : previous);
    setTestResult(null);
    setError(null);
  }, [editorKey]);

  const discardDraft = useCallback(() => {
    setSnapshot((previous) => previous && { ...previous, content: previous.savedContent });
    setError(null);
    setTestResult(null);
  }, []);

  const clearFeedback = useCallback(() => {
    setError(null);
    setNotice(null);
  }, []);

  const readEntryContent = useCallback(
    async (id: string): Promise<string> => {
      if (!id) return "\\documentclass{article}\n";
      if (id === AUTO_PREAMBLE_ID) return readFragment(defaultEngine);
      const template = BUILTIN_PREAMBLES.find(
        (candidate) => candidate.id === id,
      );
      if (template) return composePreamble(template.content, defaultEngine);
      const entry = entries.find((candidate) => candidate.id === id);
      if (entry?.kind === "user") return invoke<string>("read_preamble_resource_cmd", { resourceId: id });
      throw new Error(t("preambles.sourceUnavailable", { defaultValue: "The source preamble is no longer available." }));
    },
    [defaultEngine, entries, t],
  );

  const syncEntry = useCallback(async (id: string) => {
    const synced = await syncPreambleContent(id);
    setUnsynced((previous) => {
      const next = new Set(previous);
      if (synced) next.delete(id);
      else next.add(id);
      return next;
    });
    return synced;
  }, []);

  const retrySync = useCallback(async () => {
    if (!selectedId || !begin("sync")) return;
    try {
      if (await syncEntry(selectedId)) {
        setNotice(t("preambles.synced", { defaultValue: "Library copy refreshed." }));
      }
    } finally {
      end();
    }
  }, [begin, end, selectedId, syncEntry, t]);

  const save = useCallback(async (notifyOnSyncError = false): Promise<boolean> => {
    if (!selectedEntryId || !selectedPath || !loaded || loaded.error || !dirty) return false;
    const blockingIssue = firstPreambleError(content);
    if (blockingIssue) {
      setError(t(`preambles.validation.${blockingIssue.code}`, { defaultValue: blockingIssue.message }));
      return false;
    }
    if (!begin("save")) return false;
    try {
      await invoke("write_preamble_resource_cmd", { resourceId: selectedEntryId, content, expectedContent: loaded.savedContent });
      setSnapshot({ ...loaded, savedContent: content });
      if (await syncEntry(selectedEntryId)) {
        setNotice(t("preambles.saved", { defaultValue: "Preamble saved." }));
      } else if (notifyOnSyncError) {
        notifications.show({
          color: "yellow",
          message: t("preambles.syncWarning", { defaultValue: "Saved to disk. The library copy could not be refreshed." }),
        });
      }
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      end();
    }
  }, [begin, end, selectedEntryId, selectedPath, loaded, dirty, content, syncEntry, t]);

  const setAsDefault = useCallback(
    (id?: string) => {
      const target = id ?? selectedId;
      if (!target || operationRef.current) return;
      updateCompilationSetting("defaultFilePreamble", target);
      setNotice(t("preambles.defaultUpdated", { defaultValue: "Default preamble updated." }));
    },
    [selectedId, updateCompilationSetting, t],
  );

  const testCompile = useCallback(async () => {
    if (!selectedEntryId || selectedKind === "auto" || firstPreambleError(content) || !begin("test")) return;
    setTestResult(null);
    const isCurrent = () => contentRef.current.key === selectedEntryId &&
      contentRef.current.content === content && contentRef.current.engine === defaultEngine;
    try {
      const pdf = await invoke<string>("test_compile_preamble_cmd", {
        content: selectedKind === "builtin" ? composePreamble(content, defaultEngine) : content,
        engine: engineCommand,
      });
      if (isCurrent()) setTestResult({ key: selectedEntryId, engine: defaultEngine, content, pdf });
    } catch (err) {
      if (isCurrent()) setError(errorMessage(err));
    } finally {
      end();
    }
  }, [begin, end, selectedEntryId, selectedKind, content, defaultEngine, engineCommand]);

  const createPreamble = useCallback(
    async (
      sourceId: string,
      targetPath: string,
      collectionName: string,
    ): Promise<string | null> => {
      if (!begin("create")) return null;
      try {
        const content = await readEntryContent(sourceId);
        const created = await invoke<Resource>("create_preamble_resource_cmd", {
          path: targetPath, collectionName, content,
        });
        setFetchedResources((rows) => mergeResources(rows ?? resourcesRef.current, [created]));
        await syncEntry(created.id);
        window.dispatchEvent(new Event("datatex:preamble-catalog-changed"));
        void useDatabaseStore.getState().fetchResourcesForLoadedCollections();
        await refresh();
        setSnapshot(null);
        setTestResult(null);
        setSelectedId(created.id);
        setNotice(t("preambles.created", { defaultValue: "Preamble created." }));
        return created.id;
      } catch (err) {
        setError(errorMessage(err));
        return null;
      } finally {
        end();
      }
    },
    [begin, end, readEntryContent, refresh, syncEntry, t],
  );

  const renameSelected = useCallback(
    async (title: string): Promise<boolean> => {
      const entry = entries.find((candidate) => candidate.id === selectedId);
      if (!entry || entry.kind !== "user") return false;
      const clean = title.trim();
      if (!clean) return false;
      if (clean === entry.label) return true;
      if (!begin("rename")) return false;
      try {
        await useDatabaseStore.getState().renameResource(entry.id, clean);
        window.dispatchEvent(new Event("datatex:preamble-catalog-changed"));
        await refresh();
        setNotice(t("preambles.renamed", { defaultValue: "Preamble renamed." }));
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        end();
      }
    },
    [entries, selectedId, refresh, begin, end, t],
  );

  const removeSelected = useCallback(async (): Promise<boolean> => {
    const entry = entries.find((candidate) => candidate.id === selectedId);
    if (!entry || entry.kind !== "user" || !begin("remove")) return false;
    try {
      if (!await invoke<boolean>("remove_preamble_resource_cmd", { id: entry.id })) {
        setError(t("preambles.removeBlocked", {
          defaultValue: "This preamble is in use or is no longer in the library. Refresh and check its assignments.",
        }));
        return false;
      }
      useDatabaseStore.getState().removeResourceLocal(entry.id);
      window.dispatchEvent(new Event("datatex:preamble-catalog-changed"));
      setFetchedResources((rows) => rows?.filter((resource) => resource.id !== entry.id) ?? null);
      if (defaultPreambleId === entry.id) {
        updateCompilationSetting("defaultFilePreamble", AUTO_PREAMBLE_ID);
      }
      setSelectedId(null);
      setSnapshot(null);
      setTestResult(null);
      await refresh();
      setNotice(t("preambles.removed", {
        defaultValue: "Preamble removed from the library. The .tex file was left on disk.",
      }));
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      end();
    }
  }, [entries, selectedId, defaultPreambleId, updateCompilationSetting, refresh, begin, end, t]);

  const assignToFile = useCallback(
    async (
      preambleId: string | null,
      filePath?: string | null,
    ): Promise<boolean> => {
      const file = filePath == null ? activeFileResource : resourcesRef.current.find(
        (resource) =>
          resource.path === filePath &&
          ["file", "document", "table", "figure"].includes(resource.kind) && /\.tex$/i.test(resource.path),
      ) ?? null;
      if (!file) {
        setError(t("preambles.targetUnavailable", { defaultValue: "Choose a LaTeX file in the library first." }));
        return false;
      }
      if (!begin("assign")) return false;
      try {
        const saved = await invoke<NonNullable<Resource["metadata"]>>("assign_file_preamble_cmd", {
          resourceId: file.id, preambleId,
        });
        useDatabaseStore.getState().setResourceMetadataLocal(file.id, saved);
        window.dispatchEvent(new CustomEvent("datatex:preamble-assigned", {
          detail: { resourceId: file.id, preambleId },
        }));
        setFetchedResources((rows) => rows?.map((row) => row.id === file.id ? { ...row, metadata: saved } : row) ?? null);
        await refresh();
        setNotice(t("preambles.assignmentUpdated", {
          defaultValue: "Preamble selection updated for {{file}}.",
          file: file.title || file.path.split(/[\\/]/).pop() || file.path,
        }));
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        end();
      }
    },
    [
      activeFileResource,
      refresh,
      begin,
      end,
      t,
    ],
  );

  return {
    entries,
    autoEntry: entries[0],
    builtinEntries: entries.filter((entry) => entry.kind === "builtin"),
    userEntries: entries.filter((entry) => entry.kind === "user"),
    missingReferences,
    catalogStatus,
    selectedId,
    selectedEntry,
    content,
    savedContent,
    dirty,
    readOnly: selectedKind !== "user" || operation === "save",
    loadingContent,
    contentError: loaded?.error,
    issue: loaded && !loaded.error ? firstPreambleError(content) : null,
    autoContent,
    autoLoading,
    autoError,
    defaultPreambleId,
    defaultEngine,
    operation,
    busy: operation !== null,
    error,
    notice,
    syncWarning: selectedEntryId && unsynced.has(selectedEntryId)
      ? t("preambles.syncWarning", { defaultValue: "Saved to disk. The library copy could not be refreshed." })
      : null,
    testPdf: testResult && testResult.key === selectedEntryId && testResult.content === content &&
      testResult.engine === defaultEngine ? testResult.pdf : null,
    activeFilePath,
    activeFileResource,
    targetHasDocumentClass,
    targetSourceStatus,
    selectEntry,
    setContent,
    discardDraft,
    clearFeedback,
    refresh,
    retryAuto,
    retryRead,
    retrySync,
    save,
    setAsDefault,
    testCompile,
    createPreamble,
    renameSelected,
    removeSelected,
    assignToFile,
  };
};
