import { invoke } from "@tauri-apps/api/core";
import type { DocumentDraft } from "./documentDraft";
import type { Questions, QuestionSource } from "./questionParts";

export const mistakeKinds = ["conceptual", "procedural", "notation"] as const;
export const activityModes = ["spot", "revision", "choice"] as const;
export const mistakeFields = ["wrong", "correct", "explanation", "concept", "criterion"] as const;
export type Mistake = Record<typeof mistakeFields[number], string> & {
  id: string;
  origin: "manual" | "library";
  kind: typeof mistakeKinds[number];
  reviewed: boolean;
};
export type Activity = {
  mode: typeof activityModes[number];
  language: "el" | "en";
  partId?: string;
  ids: string[];
  answer?: string;
  position?: number;
};
export type Mistakes = {
  fingerprint: string;
  entries: Mistake[];
  activity?: Activity;
  review?: boolean;
};
export type MistakeSource = QuestionSource & {
  library?: { revision: number; fingerprint: string; entries: Mistake[] };
};

export function mistakeReviews(scope: string, draft: DocumentDraft) {
  return invoke<string[]>("creator_mistake_reviews_cmd", { scope, id: draft.id, revision: draft.revision });
}

const text = (value: unknown, limit: number) =>
  typeof value === "string" && !!value.trim() && [...value].length <= limit;

export function validEntry(entry: Mistake) {
  return !!entry && text(entry.id, 100) && mistakeKinds.includes(entry.kind)
    && ["manual", "library"].includes(entry.origin) && typeof entry.reviewed === "boolean"
    && text(entry.concept, 500) && text(entry.criterion, 500)
    && text(entry.wrong, 2000) && text(entry.correct, 2000) && text(entry.explanation, 2000)
    && entry.wrong.trim() !== entry.correct.trim();
}

export function validMistakes(value: unknown, questions?: Questions): value is Mistakes {
  const data = value as Mistakes | null;
  if (!data || typeof data.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(data.fingerprint)
    || (data.review !== undefined && typeof data.review !== "boolean")
    || !Array.isArray(data.entries) || !data.entries.length || data.entries.length > 32
    || !data.entries.every(validEntry) || new Set(data.entries.map(e => e.id)).size !== data.entries.length) return false;
  const a = data.activity;
  if (a === undefined) return true;
  if (!a || !activityModes.includes(a.mode) || !["el", "en"].includes(a.language)
    || (a.partId !== undefined && !questions?.parts.some(p => p.included && p.partId === a.partId))
    || !Array.isArray(a.ids) || !a.ids.length || a.ids.length > data.entries.length
    || new Set(a.ids).size !== a.ids.length) return false;
  const selected = data.entries.filter(e => e.reviewed && a.ids.includes(e.id));
  if (selected.length !== a.ids.length) return false;
  if (a.mode !== "choice") return a.answer === undefined && a.position === undefined;
  return text(a.answer, 2000) && a.position !== undefined && Number.isInteger(a.position)
    && a.position >= 0 && a.position <= selected.length
    && new Set([a.answer?.trim(), ...selected.map(e => e.wrong.trim())]).size === selected.length + 1;
}

export function reviewMistakes(data?: Mistakes, questions?: Questions): Mistakes | undefined {
  if (!data) return;
  const target = data.activity?.partId;
  const removed = target && !questions?.parts.some(p => p.included && p.partId === target);
  return { ...data, review: true, activity: removed ? undefined : data.activity };
}

export function copyMistakes(data?: Mistakes, before?: Questions, after?: Questions): Mistakes | undefined {
  if (!data?.activity?.partId || !before || !after) return data;
  const activity = data.activity;
  const index = before.parts.findIndex(p => p.partId === activity.partId);
  return { ...data, activity: { ...activity, partId: after.parts[index].partId } };
}
