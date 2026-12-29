import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { invalidateResourcesPrefetch, useDatabaseStore } from "../../stores/databaseStore";
import type { AppTab } from "../../stores/useTabsStore";
import { pending, read, recoveryKey, selectedKey } from "../../services/solutionRecovery";
import { solutionLinks } from "../database/solutionLinks";

export type SolutionKind = "solution" | "proof";
export interface SolutionMetadata {
  date?: string | null;
  solutionMethod?: string;
  solutionGrade?: string;
  solutionExtent?: string;
  estimatedMinutes?: number | null;
  requiredConcepts?: string[];
  fileDescription?: string;
  buildCommand?: string | null;
  preambleId?: string | null;
  fieldId?: string | null;
  chapters?: string[];
  sections?: string[];
  subsections?: string[];
  customTags?: string[];
}
export interface SolutionDetails {
  title: string;
  metadata: SolutionMetadata;
}
export interface SolutionFile {
  id: string;
  path: string | null;
  title: string;
  kind: SolutionKind;
  number: number;
  content: string | null;
  finalized: boolean;
  archived: boolean;
  preferred?: boolean;
  linked?: boolean;
  createdAt?: string;
  collection?: string | null;
  resourceId?: string | null;
  metadata?: SolutionMetadata;
}

interface Catalog {
  items: SolutionFile[];
  registered?: boolean;
  defaultKind: SolutionKind;
  defaults?: SolutionMetadata;
  collection?: string | null;
}

interface Library extends Catalog {
  revision?: number;
  selected: string;
  busy?: boolean;
  failed?: boolean;
}

type Action =
  | { type: "create"; kind: SolutionKind; title: string; content: string; finalized: boolean; metadata?: SolutionMetadata }
  | { type: "link"; kind: SolutionKind; title: string; path: string }
  | { type: "details"; title: string; metadata: SolutionMetadata; expected: SolutionMetadata }
  | { type: "prefer"; preferred: boolean }
  | { type: "move"; up: boolean }
  | { type: "save"; expected: string; content: string; finalized: boolean }
  | { type: "rename"; title: string }
  | { type: "archive" | "restore" | "reopen" | "unlink" };

const newId = () => globalThis.crypto?.randomUUID?.() ?? `draft-${Date.now()}-${Math.random()}`;

function remember(source: string, item: SolutionFile) {
  // An unsaved draft gets a fresh UUID on restart. Remember its role instead.
  try { localStorage.setItem(selectedKey(source), item.path ? item.id : "local"); }
  catch { /* session only */ }
}

function select(source: string, catalog: Catalog, previous?: Library, preferred?: string): Library {
  const items = [...catalog.items];
  const local = previous?.items.find((item) => !item.path);
  const legacy = read(recoveryKey(source));
  if ((!items.some((item) => !item.archived) || legacy) &&
      !items.some((item) => item.id === local?.id)) {
    items.push(local ?? {
      id: newId(), kind: catalog.defaultKind, path: null, number: 0, title: "",
      content: "", finalized: false, archived: false,
      collection: catalog.collection, metadata: { ...catalog.defaults, customTags: [] },
    });
  }
  const wanted = preferred ?? read(selectedKey(source));
  const selected = items.find((item) => !item.archived && (wanted === "local" ? !item.path : item.id === wanted))
    ?? items.find((item) => !item.archived && item.preferred && item.content !== null)
    ?? items.find((item) => !item.archived && item.content !== null)
    ?? items.find((item) => !item.archived)!;
  remember(source, selected);
  return { ...catalog, items, selected: selected.id };
}

export function useSolutionLibrary(
  source: string | null, enabled: boolean, tabs: AppTab[], onCreated: () => void, copyTags = false,
) {
  const { t } = useTranslation();
  const cache = useRef(new Map<string, Library>());
  const [libraries, setLibraries] = useState(() => new Map<string, Library>());
  const publish = useCallback((path: string, next: Library) => {
    cache.current.set(path, next);
    setLibraries(new Map(cache.current));
  }, []);
  const library = source ? libraries.get(source) : undefined;
  const current = library?.items.find((item) => item.id === library.selected);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    for (const id of cache.current.keys()) {
      if (!tabs.some((tab) => tab.id === id)) cache.current.delete(id);
    }
    if (cache.current.size !== libraries.size) setLibraries(new Map(cache.current));
  }, [tabs, libraries.size]);

  useEffect(() => {
    if (!enabled || !source || cache.current.has(source)) return;
    let active = true;
    void invoke<Catalog>("list_solutions_cmd", { sourcePath: source }).then((catalog) => {
      if (catalog.registered && catalog.collection) {
        useDatabaseStore.setState((state) => ({ solutionRevision: state.solutionRevision + 1 }));
        void useDatabaseStore.getState().fetchResourcesForLoadedCollections();
      }
      if (active) publish(source, select(source, catalog));
    }).catch(() => {
      if (active) publish(source, {
        ...select(source, { items: [], defaultKind: "solution" }), failed: true,
      });
    });
    return () => { active = false; };
  }, [source, enabled, publish, retry]);

  function choose(id: string) {
    const item = library?.items.find((row) => row.id === id && !row.archived);
    if (!source || !item || !library || library.busy || cache.current.get(source) !== library) return;
    remember(source, item);
    publish(source, { ...library, selected: id });
  }

  async function change(action: Action, id = current?.id) {
    if (!source || !id || !library || cache.current.get(source) !== library || library.busy) return false;
    if (library.failed) {
      notifications.show({ color: "red", message: t("solution.retry") });
      return false;
    }
    const saving = action.type === "create" || action.type === "save";
    if (saving && action.finalized && !action.content.trim()) {
      notifications.show({ color: "yellow", message: t("solution.emptyDraft") });
      return false;
    }
    const busy = { ...library, busy: true };
    const key = current && recoveryKey(source, current);
    const snapshot = key && read(key);
    publish(source, busy);
    try {
      const catalog = await invoke<Catalog>("change_solution_cmd", { sourcePath: source, id, action });
      if (saving && current?.id === id && key && read(key) === snapshot) {
        pending.delete(key);
        try { localStorage.removeItem(key); } catch { /* best effort */ }
      }
      if (cache.current.get(source) === busy) {
        const keepSelection = action.type === "prefer" || action.type === "move";
        publish(source, {
          ...select(source, catalog, library, keepSelection ? library.selected : id),
          revision: (library.revision ?? 0) + 1,
        });
      }
      const solved = catalog.items.some((item) => item.finalized && !item.archived);
      const links = solutionLinks(source, catalog.items);
      const byPath = new Map(links.map((link) => [link.path, link]));
      const graphChanged = action.type !== "save" || action.finalized;
      if (graphChanged) invalidateResourcesPrefetch();
      useDatabaseStore.setState((state) => {
        const update = (rows: typeof state.resources) => rows.map((row) => {
          if (row.path === source && row.kind === "file") {
            return { ...row, solutionLinks: links, metadata: { ...row.metadata, solvedProoved: solved, solutionManaged: links.length > 0 } };
          }
          const link = byPath.get(row.path);
          if (link) return { ...row, solutionLinks: [link] };
          if (action.type === "unlink" && row.solutionLinks?.some((link) => link.id === id)) {
            return { ...row, solutionLinks: row.solutionLinks.filter((link) => link.id !== id) };
          }
          return row;
        });
        return graphChanged ? {
          resources: update(state.resources), allLoadedResources: update(state.allLoadedResources),
          solutionRevision: state.solutionRevision + 1,
        } : state;
      });
      if (action.type === "create") onCreated();
      if (graphChanged && (catalog.collection || current?.resourceId)) {
        const db = useDatabaseStore.getState();
        const metadataChanged = ["create", "details", "rename", "link", "unlink"].includes(action.type);
        // Supersede a pending read that could overwrite the new links with stale rows.
        if (metadataChanged || db.isLoading) void db.fetchResourcesForLoadedCollections();
        if (metadataChanged) void import("../../stores/tagStore").then(({ useTagStore }) => useTagStore.getState().refresh());
      }
      if (saving) notifications.show({ color: "teal", message: t("solution.saved") });
      return true;
    } catch (error) {
      if (cache.current.get(source) === busy) publish(source, library);
      const message = String(error);
      notifications.show({ color: "red", title: t("solution.changeError"),
        message: message === "SOLUTION_CONFLICT" ? t("solution.conflict")
          : message === "SOLUTION_LINK_INVALID" ? t("solution.linkInvalid")
          : message === "SOLUTION_METADATA_CONFLICT" ? t("solution.metadataConflict")
          : message === "SOLUTION_SOURCE_REQUIRED" ? t("solution.sourceRequired") : message });
      return false;
    }
  }

  const inheritedTags = copyTags ? library?.defaults?.customTags : undefined;
  return {
    current: current && !current.path && inheritedTags?.length
      ? { ...current, metadata: { ...current.metadata, customTags: inheritedTags } }
      : current,
    copyTags, items: library?.items ?? [], busy: !library || !!library.busy, failed: library?.failed,
    defaults: library?.defaults, collection: library?.collection, defaultKind: library?.defaultKind,
    revision: library?.revision ?? 0,
    choose, change,
    retry() {
      if (!source) return;
      cache.current.delete(source);
      setLibraries(new Map(cache.current));
      setRetry((n) => n + 1);
    },
    link(kind: SolutionKind, title: string, path: string) {
      return change({ type: "link", kind, title, path }, newId());
    },
    create(kind: SolutionKind, title: string, content: string, metadata?: SolutionMetadata) {
      return change({ type: "create", kind, title, content, metadata, finalized: false }, newId());
    },
    save(content: string, expected: string, finalized = false, details?: SolutionDetails) {
      if (!current) return Promise.resolve(false);
      return change(current.path
        ? { type: "save", expected, content, finalized }
        : { type: "create", kind: current.kind, title: current.title, content, finalized,
            metadata: inheritedTags?.length ? { customTags: inheritedTags } : undefined, ...details });
    },
  };
}

export type SolutionLibrary = ReturnType<typeof useSolutionLibrary>;
