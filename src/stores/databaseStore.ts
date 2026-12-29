import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import i18n from "../i18n";
import { useSettingsStore } from "./settingsStore";
import { useFavoriteResourceStore } from "./favoriteResourceStore";
import { markPerf } from "../services/perfMarks";
import type { SolutionLink } from "../components/database/solutionLinks";
import type { ExerciseProfile } from "../types/exerciseProfile";

// Sentinel returned by `import_file_cmd` when the file already lives inside the
// target collection, followed by the collection name.
const IMPORT_ALREADY_IN_COLLECTION = "ALREADY_IN_COLLECTION:";

// Perf diagnostic: each fetch gets its own mark name, so the harness sees every
// one instead of only the first (the panel also fetches at startup). Inert
// outside probe builds.
let resourcesFetchSeq = 0;

export interface Collection {
  name: string;
  description?: string;
  icon?: string;
  kind: string;
  path?: string;
  created_at?: string;
}

export interface LatexFileMetadata extends ExerciseProfile {
  description?: string;
  field?: string;
  chapters?: string[];
  sections?: string[];
  solved_prooved?: boolean;
  bibliography?: string[]; // Citation keys
  label?: string; // LaTeX Label
  requiredPackages?: string[];
  requiredImages?: string[];
  contentType?: string;
  preamble?: string; // Reference to preamble resource ID or 'builtin:...'
  buildCommand?: "pdflatex" | "xelatex" | "lualatex";
}

export interface Resource {
  solutionLinks?: SolutionLink[];
  id: string;
  path: string;
  kind: string;
  collection: string;
  title?: string;
  content_hash?: string;
  metadata?: LatexFileMetadata | any; // Use specific type for LaTeX files
  created_at?: string;
  updated_at?: string;
}

export interface LatexFileResource extends Resource {
  kind: "file";
  metadata: LatexFileMetadata;
}

export interface CollectionStats {
  collection: string;
  fileCount: number;
  chapterCount: number;
  sectionCount: number;
  subsectionCount: number;
  tagCount: number;
  imageCount: number;
  lastModified?: string | null;
}

export type DatabaseConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected";

export interface DatabaseState {
  collections: Collection[];
  resources: Resource[];
  activeCollection: string | null;
  activeResourceId: string | null;
  isLoading: boolean;
  error: string | null;
  loadedCollections: string[];
  connectionStatus: DatabaseConnectionStatus;
  dbPath: string | null;
  lastConnectionError: string | null;
  refreshConnectionStatus: () => Promise<void>;

  allLoadedResources: Resource[];
  /** Aggregates per loaded collection, keyed by collection name. They are read
   *  from the junction tables on the backend; never derived from the legacy
   *  `metadata` JSON column, which is empty for typed resources. */
  collectionStats: Record<string, CollectionStats>;
  fetchCollectionStats: () => Promise<void>;

  fetchCollections: () => Promise<void>;
  selectCollection: (name: string) => Promise<void>;
  importFolder: (path: string, name: string) => Promise<void>;
  addFolderToCollection: (
    collectionName: string,
    path: string,
  ) => Promise<void>;
  createCollection: (name: string, path: string) => Promise<void>;
  createDatabase: (input: {
    name: string;
    description?: string;
    parentPath: string;
    folderName: string;
  }) => Promise<void>;
  selectResource: (id: string | null) => void;
  toggleCollectionLoaded: (name: string) => Promise<void>;
  setLoadedCollections: (collections: string[]) => Promise<void>;
  fetchResourcesForLoadedCollections: () => Promise<void>;
  deleteCollection: (name: string) => Promise<void>;
  deleteResource: (id: string) => Promise<void>;
  removeResourceLocal: (id: string) => void;
  createResource: (
    path: string,
    collection: string,
    content: string,
    metadata?: LatexFileMetadata,
    createNew?: boolean,
  ) => Promise<void>;
  createFolder: (path: string, collection: string) => Promise<void>;
  importFile: (path: string, collection: string) => Promise<void>;
  updateResourceMetadata: (
    id: string,
    metadata: LatexFileMetadata,
  ) => Promise<void>;
  setResourceMetadataLocal: (
    id: string,
    metadata: LatexFileMetadata,
  ) => void;
  linkResources: (
    sourceId: string,
    targetId: string,
    relationType: string,
  ) => Promise<void>;
  getLinkedResources: (
    sourceId: string,
    relationType?: string,
  ) => Promise<Resource[]>;
  updateResourceKind: (id: string, kind: string) => Promise<void>;
  renameResource: (id: string, title: string) => Promise<void>;
  moveResource: (id: string, newCollection: string) => Promise<void>;
  compileResource: (
    id: string,
    preambleOverride?: string,
    shellEscape?: boolean,
  ) => Promise<string>; // Returns PDF path
  getResourceById: (id: string) => Promise<Resource | null>;

  // Graph
  graphLinks: GraphLink[];
  solutionRevision: number;
  fetchGraphLinks: () => Promise<void>;

}

export interface GraphLink {
  source: string;
  target: string;
  type: string;
}

// Only the newest request in each loading lane may commit its response.
let selectedCollectionRequest = 0;
let loadedResourcesRequest = 0;

/**
 * One-shot resource cache for the first collection click.
 *
 * The database panel mounts at startup (Sidebar keeps it alive), but the rows
 * only arrive when the user picks a collection: `get_resources_by_collections_cmd`
 * costs ~90 ms for 17 rows (PERF.md, 2026-12-09). The prefetch fills this at
 * idle, `setLoadedCollections` serves it once and refreshes in the background.
 * The entry is deleted on use, so a stale list can never serve two clicks.
 */
const resourcesCache = new Map<string, Resource[]>();
const resourcesCacheKey = (collections: string[]) =>
  [...collections].sort().join("\u0000");

// Bumped by every invalidation. A prefetch that started before a write must not
// re-add its now-stale list after the write cleared the cache.
let resourcesCacheGeneration = 0;

/** Drops the prefetched rows. Call it before anything that changes the rows. */
const invalidateResourcesCache = () => {
  resourcesCacheGeneration += 1;
  resourcesCache.clear();
};

/**
 * Same invalidation for code outside this store (for example the generic table
 * editor, which can write any column of `resources` through `update_cell_cmd`).
 */
export const invalidateResourcesPrefetch = () => invalidateResourcesCache();

const prefetchResources = async (collections: string[]) => {
  const key = resourcesCacheKey(collections);
  if (resourcesCache.has(key)) return;
  const generation = resourcesCacheGeneration;
  const startedAt = performance.now();
  try {
    const rows = await invoke<Resource[]>("get_resources_by_collections_cmd", {
      collections,
    });
    // A write (import, delete, edit, move) ran meanwhile: the answer is old.
    if (generation !== resourcesCacheGeneration) return;
    // Only one list is ever worth keeping: the next collection switch refetches.
    resourcesCache.clear();
    resourcesCache.set(key, rows);
    markPerf("db:rows:prefetch", {
      ms: Math.round(performance.now() - startedAt),
      rows: rows.length,
    });
  } catch {
    // A failed prefetch only means the click pays the query, as before.
  }
};

export const useDatabaseStore = create<DatabaseState>((set, get) => ({
  collections: [],
  resources: [],
  activeCollection: null,
  isLoading: false,
  error: null,
  loadedCollections: [],
  allLoadedResources: [],
  collectionStats: {},
  connectionStatus: "connecting",
  dbPath: null,
  lastConnectionError: null,

  refreshConnectionStatus: async () => {
    if (get().connectionStatus !== "connected") {
      set({ connectionStatus: "connecting", lastConnectionError: null });
    }
    try {
      const dbPath = await invoke<string>("get_db_path");
      set({ dbPath });
    } catch {
      // The path probe is best-effort; the collections query below is the
      // actual connectivity check.
    }
    await get().fetchCollections();
  },

  fetchCollections: async () => {
    set({ isLoading: true, error: null });
    try {
      const collections = await invoke<Collection[]>("get_collections_cmd");
      const dbPath = await invoke<string>("get_db_path").catch(() => null);
      set((state) => ({
        collections,
        isLoading: false,
        connectionStatus: "connected",
        dbPath: dbPath ?? state.dbPath,
        lastConnectionError: null,
      }));
      // Warm the rows of the first collection so its first click does not pay
      // the query. Runs after the set, so it never delays this render.
      const firstCollection = collections[0]?.name;
      if (firstCollection) void prefetchResources([firstCollection]);
    } catch (err: any) {
      const message = typeof err === "string" ? err : err?.toString?.() ?? String(err);
      set({
        error: message,
        isLoading: false,
        connectionStatus: "disconnected",
        lastConnectionError: message,
      });
    }
  },

  selectCollection: async (name: string) => {
    const requestId = ++selectedCollectionRequest;
    set({ activeCollection: name, isLoading: true, error: null });
    try {
      const resources = await invoke<Resource[]>(
        "get_resources_by_collection_cmd",
        { collection: name },
      );
      if (
        requestId === selectedCollectionRequest &&
        get().activeCollection === name
      ) {
        set({ resources, isLoading: false });
      }
    } catch (err: any) {
      if (requestId === selectedCollectionRequest) {
        set({ error: err.toString(), isLoading: false });
      }
    }
  },

  toggleCollectionLoaded: async (name: string) => {
    const { loadedCollections } = get();
    let newLoadedCollections: string[];

    if (loadedCollections.includes(name)) {
      // Remove from loaded collections
      newLoadedCollections = loadedCollections.filter((c) => c !== name);
    } else {
      // Add to loaded collections
      newLoadedCollections = [...loadedCollections, name];
    }

    set({ loadedCollections: newLoadedCollections, isLoading: true });
    const requestId = ++loadedResourcesRequest;

    // Fetch resources for all loaded collections
    try {
      const fetchSeq = (resourcesFetchSeq += 1);
      const fetchStartedAt = performance.now();
      const allResources = await invoke<Resource[]>(
        "get_resources_by_collections_cmd",
        {
          collections: newLoadedCollections,
        },
      );
      markPerf(`db:rows:fetch:${fetchSeq}`, {
        ms: Math.round(performance.now() - fetchStartedAt),
        rows: allResources.length,
        path: "toggle",
      });

      if (requestId === loadedResourcesRequest) {
        set({ allLoadedResources: allResources, isLoading: false });
      }
    } catch (err: any) {
      if (requestId === loadedResourcesRequest) {
        set({ error: err.toString(), isLoading: false });
      }
    }
  },

  setLoadedCollections: async (collections: string[]) => {
    const requestId = ++loadedResourcesRequest;
    set({ loadedCollections: collections, isLoading: true });

    if (collections.length === 0) {
      if (requestId === loadedResourcesRequest) {
        set({ allLoadedResources: [], isLoading: false });
      }
      return;
    }

    // Serve the prefetched rows at once and refresh behind the click. The
    // entry is consumed here so the same list can never be served twice.
    const cacheKey = resourcesCacheKey(collections);
    const cached = resourcesCache.get(cacheKey);
    if (cached) {
      resourcesCache.delete(cacheKey);
      set({ allLoadedResources: cached, isLoading: false });
      markPerf("db:rows:cache-hit", { rows: cached.length });
      // No refresh here: any call to `fetchResourcesForLoadedCollections` or a
      // cache-miss `setLoadedCollections` means the rows were re-read, so both
      // clear the cache. A second render right after the click delayed the
      // first rows by ~200 ms (measured).
      return;
    }

    try {
      const fetchSeq = (resourcesFetchSeq += 1);
      const fetchStartedAt = performance.now();
      const allResources = await invoke<Resource[]>(
        "get_resources_by_collections_cmd",
        {
          collections,
        },
      );
      markPerf(`db:rows:fetch:${fetchSeq}`, {
        ms: Math.round(performance.now() - fetchStartedAt),
        rows: allResources.length,
        path: "setLoaded",
      });
      // Fresh read: the prefetched list is replaced from now on.
      invalidateResourcesCache();

      if (requestId === loadedResourcesRequest) {
        set({ allLoadedResources: allResources, isLoading: false });
      }
    } catch (err: any) {
      if (requestId === loadedResourcesRequest) {
        set({ error: err.toString(), isLoading: false });
      }
    }
  },

  fetchResourcesForLoadedCollections: async () => {
    const { loadedCollections } = get();
    const requestId = ++loadedResourcesRequest;
    // Called after every write, with or without a loaded collection: the rows
    // may have changed either way, so the prefetched list always goes.
    invalidateResourcesCache();
    if (loadedCollections.length === 0) {
      set({ allLoadedResources: [], isLoading: false });
      return;
    }

    set({ isLoading: true });
    try {
      // Fetch all collections using batch command (single IPC call)
      const fetchSeq = (resourcesFetchSeq += 1);
      const fetchStartedAt = performance.now();
      const allResources = await invoke<Resource[]>(
        "get_resources_by_collections_cmd",
        {
          collections: loadedCollections,
        },
      );
      markPerf(`db:rows:fetch:${fetchSeq}`, {
        ms: Math.round(performance.now() - fetchStartedAt),
        rows: allResources.length,
        collections: loadedCollections.length,
      });

      // A re-read (after an import, a delete or a project switch) makes the
      // prefetched list stale, so drop it.
      invalidateResourcesCache();
      if (requestId === loadedResourcesRequest) {
        set({ allLoadedResources: allResources, isLoading: false });
      }
    } catch (err: any) {
      if (requestId === loadedResourcesRequest) {
        set({ error: err.toString(), isLoading: false });
      }
    }
  },

  fetchCollectionStats: async () => {
    const { loadedCollections } = get();
    if (loadedCollections.length === 0) {
      set({ collectionStats: {} });
      return;
    }

    try {
      // One IPC call for every loaded collection; the sidebar reads these
      // instead of folding `allLoadedResources.metadata`, which holds no
      // hierarchy for resources saved through the typed editors.
      const stats = await invoke<CollectionStats[]>(
        "get_collection_stats_cmd",
        { collections: loadedCollections },
      );
      set({
        collectionStats: Object.fromEntries(
          stats.map((entry) => [entry.collection, entry]),
        ),
      });
    } catch (err) {
      console.error("Failed to load collection stats:", err);
    }
  },

  importFolder: async (path: string, name: string) => {
    invalidateResourcesCache();
    set({ isLoading: true });
    try {
      await invoke("import_folder_cmd", { path, collectionName: name });
      // Refresh collections
      await get().fetchCollections();
      // Auto-load without toggling an already loaded collection off.
      const loadedCollections = get().loadedCollections;
      if (loadedCollections.includes(name)) {
        await get().fetchResourcesForLoadedCollections();
      } else {
        await get().setLoadedCollections([...loadedCollections, name]);
      }
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  addFolderToCollection: async (collectionName: string, path: string) => {
    invalidateResourcesCache();
    set({ isLoading: true });
    try {
      await invoke("import_folder_cmd", { path, collectionName });
      // Refresh if currently loaded
      if (get().loadedCollections.includes(collectionName)) {
        await get().fetchResourcesForLoadedCollections();
      }
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  createCollection: async (name: string, path: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("create_collection_cmd", { name, path });
      await get().fetchCollections();
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  createDatabase: async ({ name, description, parentPath, folderName }) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("create_database_cmd", {
        name,
        description,
        parentPath,
        folderName,
      });
      await get().fetchCollections();
      set({ isLoading: false });
    } catch (err: any) {
      set({
        error: typeof err === "string" ? err : err?.toString?.() ?? String(err),
        isLoading: false,
      });
    }
  },

  deleteCollection: async (name: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      // Clean up favorites of the collection's resources, even if it was not loaded.
      try {
        const rows = await invoke<Resource[]>("get_resources_by_collection_cmd", {
          collection: name,
        });
        useFavoriteResourceStore
          .getState()
          .removeMany(rows.map((row) => row.id));
      } catch {
        // Best effort: deleting the collection must still proceed.
      }
      // Call the backend command to delete the collection
      await invoke("delete_collection_cmd", { collectionName: name });

      // If the collection was loaded, remove it from loadedCollections
      const { loadedCollections } = get();
      if (loadedCollections.includes(name)) {
        const newLoadedCollections = loadedCollections.filter(
          (c) => c !== name,
        );
        set({ loadedCollections: newLoadedCollections });

        // Refresh resources for remaining loaded collections
        await get().fetchResourcesForLoadedCollections();
      }

      // Refresh the collections list
      await get().fetchCollections();

      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  activeResourceId: null as string | null,
  selectResource: (id: string | null) => set({ activeResourceId: id }),

  deleteResource: async (id: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("delete_resource_cmd", { id });
      get().removeResourceLocal(id);
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  removeResourceLocal: (id) => {
    invalidateResourcesCache();
    useFavoriteResourceStore.getState().remove(id);
    ++loadedResourcesRequest;
    set(({ resources, allLoadedResources, activeResourceId }) => ({
      resources: resources.filter((row) => row.id !== id),
      allLoadedResources: allLoadedResources.filter((row) => row.id !== id),
      activeResourceId: activeResourceId === id ? null : activeResourceId,
      isLoading: false,
    }));
  },

  createResource: async (
    path: string,
    collection: string,
    content: string,
    metadata?: LatexFileMetadata,
    createNew = false,
  ) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("create_resource_cmd", {
        path,
        collectionName: collection,
        content,
        metadata,
        createNew,
      });
      // Refresh to show new file
      await get().fetchResourcesForLoadedCollections();
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
      if (createNew) throw err;
    }
  },

  createFolder: async (path: string, collection: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("create_folder_cmd", {
        path,
        collectionName: collection,
      });
      // Refresh to show new folder
      await get().fetchResourcesForLoadedCollections();
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
    }
  },

  importFile: async (path: string, collection: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("import_file_cmd", { path, collectionName: collection });
      // Refresh to show the new file. A collection that is not loaded in the
      // workspace yet must be added to the loaded set first; otherwise the new
      // resource stays invisible and the editor toolbar keeps offering "Add".
      invalidateResourcesCache();
      const { loadedCollections } = get();
      if (loadedCollections.includes(collection)) {
        await get().fetchResourcesForLoadedCollections();
      } else {
        await get().setLoadedCollections([...loadedCollections, collection]);
      }
      set({ isLoading: false });
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false });
      // Callers must be able to tell a real import from a cancelled one: a file
      // that is already in the target collection surfaces a dedicated marker
      // from the backend, which becomes a human-readable message here.
      if (message.startsWith(IMPORT_ALREADY_IN_COLLECTION)) {
        const target = message
          .slice(IMPORT_ALREADY_IN_COLLECTION.length)
          .replace(/^:/, "");
        throw new Error(
          i18n.t("editorActionBar.alreadyInCollection", {
            collection: target,
          }),
        );
      }
      throw new Error(message);
    }
  },

  updateResourceMetadata: async (id: string, metadata: LatexFileMetadata) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("update_cell_cmd", {
        tableName: "resources",
        id,
        column: "metadata",
        value: JSON.stringify(metadata),
      });

      // Update local state to reflect changes immediately without refetching everything
      get().setResourceMetadataLocal(id, metadata);
      set({ isLoading: false });
    } catch (err: any) {
      set({ error: err.toString(), isLoading: false });
      throw err;
    }
  },

  setResourceMetadataLocal: (id, metadata) => {
    invalidateResourcesCache();
    const updateResource = (resource: Resource) =>
      resource.id === id ? { ...resource, metadata } : resource;

    set((state) => ({
      resources: state.resources.map(updateResource),
      allLoadedResources: state.allLoadedResources.map(updateResource),
    }));
  },

  linkResources: async (
    sourceId: string,
    targetId: string,
    relationType: string,
  ) => {
    invalidateResourcesCache();
    try {
      await invoke("link_resources_cmd", { sourceId, targetId, relationType });
    } catch (err: any) {
      console.error("Failed to link resources", err);
      throw err;
    }
  },

  getLinkedResources: async (sourceId: string, relationType?: string) => {
    try {
      return await invoke("get_linked_resources_cmd", {
        sourceId,
        relationType,
      });
    } catch (err: any) {
      // Failed to get linked resources
      return [];
    }
  },

  updateResourceKind: async (id: string, kind: string) => {
    invalidateResourcesCache();
    try {
      await invoke("update_cell_cmd", {
        tableName: "resources",
        id,
        column: "type", // DB column is 'type', struct field is 'kind'
        value: kind,
      });

      // Update local state
      const { resources, allLoadedResources } = get();
      const update = (r: Resource) => (r.id === id ? { ...r, kind } : r);
      set({
        resources: resources.map(update),
        allLoadedResources: allLoadedResources.map(update),
      });
    } catch (err: any) {
      set({ error: err.toString() });
    }
  },

  renameResource: async (id: string, title: string) => {
    invalidateResourcesCache();
    const clean = title.trim();
    try {
      await invoke("update_cell_cmd", {
        tableName: "resources",
        id,
        column: "title",
        value: clean,
      });

      const { resources, allLoadedResources } = get();
      const update = (r: Resource) =>
        r.id === id ? { ...r, title: clean || undefined } : r;
      set({
        resources: resources.map(update),
        allLoadedResources: allLoadedResources.map(update),
      });
    } catch (err: any) {
      set({ error: err.toString() });
      throw err;
    }
  },

  moveResource: async (id: string, newCollection: string) => {
    invalidateResourcesCache();
    set({ isLoading: true, error: null });
    try {
      await invoke("update_cell_cmd", {
        tableName: "resources",
        id,
        column: "collection",
        value: newCollection,
      });

      invalidateResourcesCache();
      // Update local state
      const { resources, allLoadedResources, loadedCollections } = get();
      const update = (r: Resource) =>
        r.id === id ? { ...r, collection: newCollection } : r;

      set({
        resources: resources.map(update),
        allLoadedResources: allLoadedResources.map(update),
        isLoading: false,
      });

      // Load the destination collection so the moved file is visible there
      // without a manual refresh.
      if (!loadedCollections.includes(newCollection)) {
        await get().setLoadedCollections([...loadedCollections, newCollection]);
      }
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false });
      throw new Error(message);
    }
  },

  compileResource: async (id: string, preambleOverride?: string, shellEscape?: boolean) => {
    try {
      return await invoke("compile_resource_cmd", {
        id,
        preambleOverride: preambleOverride ?? null,
        defaultPreamble:
          useSettingsStore.getState().settings.compilation
            .defaultFilePreamble || "auto",
        shellEscape: shellEscape ?? useSettingsStore.getState().settings.texEngine.shellEscape,
      });
    } catch (err: any) {
      console.error("Failed to compile resource", err);
      throw err;
    }
  },

  getResourceById: async (id: string) => {
    try {
      return await invoke<Resource | null>("get_resource_cmd", { id });
    } catch (err) {
      console.error("Failed to get resource by id:", err);
      return null;
    }
  },

  graphLinks: [],
  solutionRevision: 0,
  fetchGraphLinks: async () => {
    try {
      const rawLinks = await invoke<[string, string, string][]>(
        "get_all_dependencies_cmd",
      );
      const links = rawLinks.map(([source, target, type]) => ({
        source,
        target,
        type,
      }));
      set({ graphLinks: links });
    } catch (err) {
      console.error("Failed to fetch graph links", err);
    }
  },

}));
