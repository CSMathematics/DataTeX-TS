import { invoke } from "@tauri-apps/api/core";

const FLUSH_DEBOUNCE_MS = 50;

// Ephemeral benchmark/profiling keys stay scoped to the running webview.
const TRANSIENT_KEYS = new Set([
  "stoicheia-perf",
  "datatex-stoicheia-perf-capture",
  "datatex-stoicheia-runtime-performance-v1",
]);

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function isTransientKey(key: string): boolean {
  return TRANSIENT_KEYS.has(key);
}

interface PendingPatch {
  set: Map<string, string>;
  remove: Set<string>;
  clear: boolean;
}

let installed = false;
let originalSetItem: Storage["setItem"] | null = null;
let originalRemoveItem: Storage["removeItem"] | null = null;
let originalClear: Storage["clear"] | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushQueue: Promise<void> = Promise.resolve();
let cleanupListeners: (() => void) | null = null;

const pending: PendingPatch = {
  set: new Map(),
  remove: new Set(),
  clear: false,
};

function hasPendingPatch(): boolean {
  return pending.clear || pending.set.size > 0 || pending.remove.size > 0;
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushSharedPreferences();
  }, FLUSH_DEBOUNCE_MS);
}

export function flushSharedPreferences(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!hasPendingPatch()) return flushQueue;

  const setObj: Record<string, string> = {};
  for (const [key, value] of pending.set) {
    setObj[key] = value;
  }
  const removeList = Array.from(pending.remove);
  const clear = pending.clear;

  pending.set.clear();
  pending.remove.clear();
  pending.clear = false;

  flushQueue = flushQueue
    .then(() =>
      invoke("patch_shared_preferences_cmd", {
        set: setObj,
        remove: removeList,
        clear,
      }).then(() => undefined),
    )
    .catch((error) => {
      console.warn("[DataTeX] Failed to save shared preferences:", error);
    });

  return flushQueue;
}

function readLocalSnapshot(storage: Storage): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key || isTransientKey(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) {
      snapshot[key] = value;
    }
  }
  return snapshot;
}

function applySnapshotToLocalStorage(
  storage: Storage,
  snapshot: Record<string, string>,
  setItem: Storage["setItem"],
  removeItem: Storage["removeItem"],
): void {
  const toRemove: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (
      key &&
      !isTransientKey(key) &&
      !Object.prototype.hasOwnProperty.call(snapshot, key)
    ) {
      toRemove.push(key);
    }
  }
  for (const key of toRemove) {
    removeItem.call(storage, key);
  }
  for (const [key, value] of Object.entries(snapshot)) {
    if (isTransientKey(key) || typeof value !== "string") continue;
    if (storage.getItem(key) !== value) {
      setItem.call(storage, key, value);
    }
  }
}

function installStorageMirror(storage: Storage): void {
  if (installed) return;
  installed = true;

  originalSetItem = Storage.prototype.setItem;
  originalRemoveItem = Storage.prototype.removeItem;
  originalClear = Storage.prototype.clear;

  const origSet = originalSetItem;
  const origRemove = originalRemoveItem;
  const origClear = originalClear;

  Storage.prototype.setItem = function setItemWithSharedSync(
    this: Storage,
    key: string,
    value: string,
  ): void {
    const normalizedKey = String(key);
    const normalizedValue = String(value);
    origSet.call(this, normalizedKey, normalizedValue);
    if (this === storage && !isTransientKey(normalizedKey)) {
      pending.remove.delete(normalizedKey);
      pending.set.set(normalizedKey, normalizedValue);
      scheduleFlush();
    }
  };

  Storage.prototype.removeItem = function removeItemWithSharedSync(
    this: Storage,
    key: string,
  ): void {
    const normalizedKey = String(key);
    origRemove.call(this, normalizedKey);
    if (this === storage && !isTransientKey(normalizedKey)) {
      pending.set.delete(normalizedKey);
      pending.remove.add(normalizedKey);
      scheduleFlush();
    }
  };

  Storage.prototype.clear = function clearWithSharedSync(this: Storage): void {
    origClear.call(this);
    if (this === storage) {
      pending.set.clear();
      pending.remove.clear();
      pending.clear = true;
      scheduleFlush();
    }
  };

  const handleFlush = () => {
    void flushSharedPreferences();
  };
  const handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      void flushSharedPreferences();
    }
  };
  window.addEventListener("pagehide", handleFlush);
  window.addEventListener("beforeunload", handleFlush);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  cleanupListeners = () => {
    window.removeEventListener("pagehide", handleFlush);
    window.removeEventListener("beforeunload", handleFlush);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}

/**
 * Syncs `window.localStorage` with a Tauri backend preferences file so dev
 * (`http://localhost:1420`) and release (`tauri://localhost`) share settings,
 * recent project locations, and UI state instead of using isolated origins.
 */
export async function initSharedPreferences(): Promise<void> {
  if (!isTauriRuntime()) return;

  let storage: Storage;
  try {
    storage = window.localStorage;
  } catch {
    return;
  }

  try {
    const loaded = await invoke<Record<string, string> | null>(
      "load_shared_preferences_cmd",
    );
    if (loaded === null) {
      const snapshot = readLocalSnapshot(storage);
      await invoke("patch_shared_preferences_cmd", {
        set: snapshot,
        remove: [],
        clear: true,
      });
    } else {
      applySnapshotToLocalStorage(
        storage,
        loaded,
        Storage.prototype.setItem,
        Storage.prototype.removeItem,
      );
    }
    installStorageMirror(storage);
  } catch (error) {
    console.warn("[DataTeX] Failed to initialize shared preferences:", error);
  }
}

export function resetSharedPreferencesForTests(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (cleanupListeners) {
    cleanupListeners();
    cleanupListeners = null;
  }
  if (originalSetItem) {
    Storage.prototype.setItem = originalSetItem;
    originalSetItem = null;
  }
  if (originalRemoveItem) {
    Storage.prototype.removeItem = originalRemoveItem;
    originalRemoveItem = null;
  }
  if (originalClear) {
    Storage.prototype.clear = originalClear;
    originalClear = null;
  }
  pending.set.clear();
  pending.remove.clear();
  pending.clear = false;
  flushQueue = Promise.resolve();
  installed = false;
}
