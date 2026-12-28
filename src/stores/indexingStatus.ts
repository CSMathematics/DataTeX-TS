import { useSyncExternalStore } from "react";

export interface IndexingStatusSnapshot {
  isIndexing: boolean;
  progress: number;
  total: number;
}

const EMPTY_STATUS: Readonly<IndexingStatusSnapshot> = Object.freeze({
  isIndexing: false,
  progress: 0,
  total: 0,
});

let snapshot = EMPTY_STATUS;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

export const publishIndexingStatus = (
  nextStatus: Partial<IndexingStatusSnapshot>,
) => {
  const merged = { ...snapshot, ...nextStatus };
  if (
    merged.isIndexing === snapshot.isIndexing &&
    merged.progress === snapshot.progress &&
    merged.total === snapshot.total
  ) {
    return;
  }
  snapshot = Object.freeze(merged);
  emit();
};

export const resetIndexingStatus = () => {
  if (snapshot === EMPTY_STATUS) return;
  snapshot = EMPTY_STATUS;
  emit();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => snapshot;

export const useIndexingStatus = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
