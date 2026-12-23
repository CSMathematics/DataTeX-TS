import { create } from "zustand";
import { useTabsStore } from "./useTabsStore";

/**
 * One file that the user picked in the database table for insertion into a
 * document. The basket keeps the order in which the files were added, because
 * that order is the order of the inserted text.
 */
export interface InsertBasketItem {
  id: string;
  path: string;
  title?: string;
  kind?: string;
  /** Collection of the file, used for a new document from the basket. */
  collection?: string;
}

interface InsertBasketState {
  scope: string;
  target: string | null;
  storageError: boolean;
  restore: (scope: string) => void;
  previous: Pick<InsertBasketState, "items" | "target"> | null;
  undo: () => void;
  replace: (items: InsertBasketItem[]) => void;
  consume: (items: InsertBasketItem[]) => void;
  items: InsertBasketItem[];
  add: (item: InsertBasketItem) => void;
  addMany: (items: InsertBasketItem[]) => void;
  remove: (id: string) => void;
  toggle: (item: InsertBasketItem) => void;
  /** Moves an item by `offset` places. The order is the insert order. */
  move: (id: string, offset: number) => void;
  clear: () => void;
}

export function validBasketItems(value: unknown): value is InsertBasketItem[] {
  return Array.isArray(value) && value.every(item =>
    item && typeof item.id === "string" && item.id &&
    typeof item.path === "string" && /\.tex$/i.test(item.path) &&
    [item.title, item.kind, item.collection].every(field => field == null || typeof field === "string"));
}

const key = (scope: string) => `datatex.insertBasket.current.v1:${scope}`;

export const useInsertBasketStore = create<InsertBasketState>((set, get) => {
  function commit(items: InsertBasketItem[], undoable = true, target = get().target) {
    const state = get();
    const next = {
      items,
      target: items.length ? target ?? useTabsStore.getState().activeTabId : null,
    };
    let storageError = !state.scope;
    if (state.scope) {
      try {
        window.localStorage.setItem(key(state.scope), JSON.stringify(next));
      } catch {
        storageError = true;
      }
    }
    set({ ...next, storageError, previous: undoable ? { items: state.items, target: state.target } : null });
  }

  function reference({ id, title, path, collection, kind }: InsertBasketItem) {
    return { id, title, path, collection, kind };
  }
  function unique(items: InsertBasketItem[]) {
    return [...new Map(items.map(item => [item.id, reference(item)])).values()];
  }

  return {
    items: [], target: null, previous: null, scope: "", storageError: false,
    restore(scope) {
      if (!scope) return set({ storageError: true });
      if (scope === get().scope) return;
      const initial = get();
      try {
        const saved = JSON.parse(window.localStorage.getItem(key(scope)) ?? "null");
        if (saved && (!validBasketItems(saved.items) ||
          (saved.target != null && typeof saved.target !== "string"))) throw Error("Invalid basket");
        set({ scope, previous: null, storageError: false, items: unique(saved?.items ?? []), target: saved?.target ?? null });
        if (!initial.scope && initial.items.length) get().addMany(initial.items);
      } catch {
        set({ scope, items: initial.scope ? [] : initial.items, target: null, previous: null, storageError: true });
      }
    },
    undo() {
      const prev = get().previous;
      if (prev) commit(prev.items, false, prev.target);
    },
    replace(items) {
      commit(unique(items));
    },
    add: item => get().addMany([item]),
    addMany(items) {
      const known = new Set(get().items.map(item => item.id));
      const additions = items.filter(item => !known.has(item.id) && known.add(item.id)).map(reference);
      if (additions.length) commit([...get().items, ...additions]);
    },
    consume(items) {
      // A pending Package Studio review must not remove a later selection with the same id.
      const inserted = new Set(items);
      const remaining = get().items.filter(item => !inserted.has(item));
      if (remaining.length !== get().items.length) commit(remaining, false);
    },
    remove(id) {
      const remaining = get().items.filter(item => item.id !== id);
      if (remaining.length !== get().items.length) commit(remaining);
    },
    toggle(item) {
      if (get().items.some(existing => existing.id === item.id)) get().remove(item.id);
      else get().add(item);
    },
    move(id, offset) {
      const items = [...get().items];
      const index = items.findIndex(item => item.id === id);
      const target = index + offset;
      if (index < 0 || !Number.isInteger(target) || !offset || target < 0 || target >= items.length) return;
      items.splice(target, 0, ...items.splice(index, 1));
      commit(items);
    },
    clear: () => commit([]),
  };
});
