import { invoke } from "@tauri-apps/api/core";
import type { DocumentDraft } from "./documentDraft";
import type { Layout } from "./documentSettings";
import type { Questions } from "./questionParts";
import { parsePoints } from "./points";
export { pointsText as deductionText } from "./points";

export const hintLevelKeys = ["idea", "tool", "step"] as const;
export const hintModes = ["none", "guided", "booklet"] as const;
export const hintLanguages = ["el", "en"] as const;
export type HintOrigin = "manual" | "library";
export type HintGroup = {
  readonly partId?: string;
  readonly origin: HintOrigin;
  readonly levels: readonly string[];
};
/** Private reusable hints or a copy attached to one draft occurrence. */
export type Hints = {
  readonly fingerprint: string;
  readonly review?: boolean;
  readonly groups: readonly HintGroup[];
};
/** Printable policy. Exams are rejected and never emit hints. */
export type HintOutput = {
  readonly mode: "guided" | "booklet";
  readonly layout: Exclude<Layout, "exam">;
  readonly language: typeof hintLanguages[number];
  readonly deduction?: number | null;
};
export type HintLibrary = { revision: number; fingerprint: string; levels: string[] };
export type HintSource = { fingerprint: string; body: string; library?: HintLibrary };
export type HintTarget = { key: string; partId?: string; levels: readonly string[]; origin: HintOrigin };

const hash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const size = (value: string) => [...value].length;

export function validLevels(levels: unknown): levels is string[] {
  return Array.isArray(levels) && levels.length >= 1 && levels.length <= 3
    && levels.every(level => typeof level === "string" && !!level.trim() && size(level) <= 2000);
}

/** Fill levels in order. Empty trailing fields are omitted, interior gaps fail. */
export function cleanLevels(input: readonly string[]): string[] | null {
  const trimmed = input.slice(0, 3).map(level => level.trim());
  while (trimmed.length && !trimmed[trimmed.length - 1]) trimmed.pop();
  if (!trimmed.length || trimmed.some(level => !level || size(level) > 2000)) return null;
  return trimmed;
}

export function validHints(value: unknown, questions?: Questions) {
  const hints = value as Hints | null;
  if (!hints || !hash(hints.fingerprint) || !Array.isArray(hints.groups)
    || hints.groups.length < 1 || hints.groups.length > 201
    || (hints.review !== undefined && typeof hints.review !== "boolean")) return false;
  const targets = new Set<string | undefined>();
  return hints.groups.every(group => {
    if (!group || !validLevels(group.levels) || !["manual", "library"].includes(group.origin)
      || (group.partId !== undefined && (typeof group.partId !== "string" || !group.partId.trim()
        || !questions?.parts.some(part => part.partId === group.partId)))) return false;
    if (targets.has(group.partId)) return false;
    targets.add(group.partId);
    return true;
  });
}

export function validHintOutput(value: unknown, type: Layout, template: string): value is HintOutput {
  if (!value || typeof value !== "object") return false;
  const policy = value as HintOutput;
  return type !== "exam" && template === type && policy.layout === type
    && (policy.mode === "guided" || policy.mode === "booklet")
    && hintLanguages.includes(policy.language)
    && (policy.deduction == null || Number.isInteger(policy.deduction)
      && policy.deduction >= 1 && policy.deduction <= 1_000_000);
}

export function reviewHints(hints: Hints | undefined, questions?: Questions): Hints | undefined {
  if (!hints?.groups.length) return hints;
  const groups = hints.groups.filter(group => !group.partId
    || questions?.parts.some(part => part.partId === group.partId));
  return groups.length ? { ...hints, review: true, groups } : undefined;
}

export function copyHints(hints: Hints | undefined, before: Questions | undefined, after: Questions | undefined) {
  if (!hints) return undefined;
  const ids = new Map<string, string>();
  before?.parts.forEach((part, index) => {
    const next = after?.parts[index];
    if (next) ids.set(part.partId, next.partId);
  });
  return {
    ...hints,
    groups: hints.groups.flatMap(group => {
      if (!group.partId) return [group];
      const partId = ids.get(group.partId);
      return partId ? [{ ...group, partId }] : [];
    }),
  };
}

export function hintTargets(hints: Hints | undefined, questions?: Questions): HintTarget[] {
  const root = hints?.groups.find(group => !group.partId);
  const targets: HintTarget[] = [{ key: "", levels: root?.levels ?? [], origin: root?.origin ?? "manual" }];
  let number = 0;
  questions?.parts.forEach(part => {
    if (!part.included) return;
    number += 1;
    const group = hints?.groups.find(item => item.partId === part.partId);
    targets.push({ key: part.partId, partId: part.partId, levels: group?.levels ?? [], origin: group?.origin ?? "manual" });
  });
  return targets;
}

export function buildHints(fingerprint: string, groups: readonly { partId?: string; origin: HintOrigin; levels: readonly string[] }[]): Hints | undefined {
  if (!hash(fingerprint)) throw Error("invalid_hints");
  const clean = groups.flatMap(group => {
    const hasText = group.levels.some(level => level.trim());
    if (!hasText) return [];
    const levels = cleanLevels(group.levels);
    if (!levels) throw Error("invalid_hints");
    return [{ ...(group.partId ? { partId: group.partId } : {}), origin: group.origin, levels }];
  });
  if (!clean.length) return undefined;
  return { fingerprint, groups: clean };
}

export function parseDeduction(value: string) {
  return parsePoints(value) || null;
}

export function hintReviews(scope: string, draft: DocumentDraft) {
  return invoke<string[]>("creator_hint_reviews_cmd", { scope, id: draft.id, revision: draft.revision });
}
