import { validBasketItems, useInsertBasketStore, type InsertBasketItem } from "../stores/insertBasketStore";

const STORAGE_KEY = "datatex.insertBasket.sets.v1";

export interface BasketSet {
  name: string;
  items: InsertBasketItem[];
  savedAt: number;
}

const storageKey = () => {
  const { scope } = useInsertBasketStore.getState();
  if (!scope) throw Error("No database");
  return `${STORAGE_KEY}:${scope}`;
};

const readAll = (): BasketSet[] => {
  const key = storageKey();
  const scoped = window.localStorage.getItem(key);
  // Legacy sets have no project ID. Only the first project to open them inherits them.
  const ownerKey = `${STORAGE_KEY}.owner`;
  const owner = window.localStorage.getItem(ownerKey);
  const raw = scoped ?? (!owner || owner === key ? window.localStorage.getItem(STORAGE_KEY) : null);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(entry =>
    entry && typeof entry.name === "string" && validBasketItems(entry.items)
  )) throw Error("Invalid selection data");
  if (!scoped && !owner) window.localStorage.setItem(ownerKey, key);
  return parsed;
};

const writeAll = (sets: BasketSet[]) => {
  window.localStorage.setItem(storageKey(), JSON.stringify(sets));
};

export const loadBasketSets = (): BasketSet[] =>
  readAll().sort((a, b) => a.name.localeCompare(b.name, "el"));

/** Adds or replaces a set with the same name. */
export const saveBasketSet = (name: string, items: InsertBasketItem[]) => {
  const trimmed = name.trim();
  if (!trimmed) return;
  const sets = readAll().filter((set) => set.name !== trimmed);
  sets.push({ name: trimmed, items, savedAt: Date.now() });
  writeAll(sets);
};

export const deleteBasketSet = (name: string) => {
  writeAll(readAll().filter((set) => set.name !== name));
};
