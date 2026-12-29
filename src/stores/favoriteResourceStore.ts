import { create } from "zustand";

/**
 * Favorite resources belong to the open database, like the insert basket.
 * Only resource ids are stored; removals in the database store prune them.
 */
interface FavoriteResourceState {
  scope: string;
  ids: string[];
  storageError: boolean;
  restore: (scope: string) => void;
  toggle: (id: string) => void;
  remove: (id: string) => void;
  removeMany: (ids: Iterable<string>) => void;
  prune: (validIds: Iterable<string>) => void;
}

const key = (scope: string) => `datatex.favorites.v1:${scope}`;

function persist(scope: string, ids: string[]): boolean {
  if (!scope) return false;
  try {
    window.localStorage.setItem(key(scope), JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

export const useFavoriteResourceStore = create<FavoriteResourceState>((set, get) => ({
  scope: "",
  ids: [],
  storageError: false,

  restore(scope) {
    if (!scope) return set({ storageError: true });
    if (scope === get().scope) return;
    try {
      const raw = window.localStorage.getItem(key(scope));
      let ids: string[] = [];
      if (raw != null) {
        const parsed = JSON.parse(raw);
        if (
          !Array.isArray(parsed) ||
          !parsed.every((id) => typeof id === "string" && id)
        ) {
          throw new Error("Invalid favorites");
        }
        ids = [...new Set(parsed)];
      }
      set({ scope, ids, storageError: false });
    } catch {
      set({ scope, ids: [], storageError: true });
    }
  },

  toggle(id) {
    if (!id) return;
    const state = get();
    const ids = state.ids.includes(id)
      ? state.ids.filter((favoriteId) => favoriteId !== id)
      : [...state.ids, id];
    const storageError = !persist(state.scope, ids);
    set({ ids, storageError });
  },

  remove(id) {
    const state = get();
    if (!state.ids.includes(id)) return;
    const ids = state.ids.filter((favoriteId) => favoriteId !== id);
    const storageError = !persist(state.scope, ids);
    set({ ids, storageError });
  },

  removeMany(removedIds) {
    const removed = new Set(removedIds);
    const state = get();
    const ids = state.ids.filter((id) => !removed.has(id));
    if (ids.length === state.ids.length) return;
    const storageError = !persist(state.scope, ids);
    set({ ids, storageError });
  },

  prune(validIds) {
    const valid = new Set(validIds);
    const state = get();
    const ids = state.ids.filter((id) => valid.has(id));
    if (ids.length === state.ids.length) return;
    const storageError = !persist(state.scope, ids);
    set({ ids, storageError });
  },
}));
