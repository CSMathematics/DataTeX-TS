import { useSyncExternalStore } from "react";

export interface SpellcheckStatusSnapshot {
  isChecking: boolean;
  issueCount: number;
}

const EMPTY_STATUS: Readonly<SpellcheckStatusSnapshot> = Object.freeze({
  isChecking: false,
  issueCount: 0,
});

let snapshot = EMPTY_STATUS;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

export const publishSpellcheckStatus = (
  nextStatus: Partial<SpellcheckStatusSnapshot>,
) => {
  const merged = { ...snapshot, ...nextStatus };
  if (
    merged.isChecking === snapshot.isChecking &&
    merged.issueCount === snapshot.issueCount
  ) {
    return;
  }
  snapshot = Object.freeze(merged);
  emit();
};

export const resetSpellcheckStatus = () => {
  if (snapshot === EMPTY_STATUS) return;
  snapshot = EMPTY_STATUS;
  emit();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => snapshot;

export const useSpellcheckStatus = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
