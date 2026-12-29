import { invoke } from "@tauri-apps/api/core";
import { v4 as uuid } from "uuid";
import type { SolutionFile, SolutionMetadata } from "../../components/workspace/useSolutionLibrary";
import { lines, prepareProfile, profileErrors } from "../../types/exerciseProfile";
import type { DocumentDraft, DocumentNode } from "./documentDraft";
import type { Questions } from "./questionParts";

type Details = {
  id: string;
  partId?: string;
  solutionMethod: string;
  solutionGrade: string;
  solutionExtent: string;
  requiredConcepts: string[];
  estimatedMinutes?: number | null;
};
export type AnswerMethod = Details & (
  | { kind: "short"; text: string }
  | { kind: "solution" | "proof"; ownerId: string; hash: string }
);
export type Answers = { sourceHash: string; methods: AnswerMethod[]; review?: boolean };
export type AnswerOption = Pick<SolutionFile, "id" | "path" | "title" | "kind" | "number" | "finalized"
  | "preferred" | "archived" | "content"> & { ownerId: string; hash: string | null; metadata: SolutionMetadata };
export type AnswerCatalog = { sourceHash: string | null; source: string | null; items: AnswerOption[] };

export function loadAnswers(scope: string, node: DocumentNode, methods: AnswerMethod[], ownerId?: string) {
  return invoke<AnswerCatalog>("creator_answers_cmd", {
    scope, resourceId: node.resource?.id, latex: node.latex, ownerId,
    selected: methods.filter(m => m.kind !== "short").map(m => m.id),
  });
}

export function answerReviews(scope: string, draft: DocumentDraft) {
  return invoke<string[]>("creator_answer_reviews_cmd", { scope, id: draft.id, revision: draft.revision });
}

const hash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const identifier = (value: unknown) => typeof value === "string" && !!value.trim();
export function validAnswers(value: unknown, questions?: Questions) {
  const answers = value as Answers | null;
  if (!answers || !hash(answers.sourceHash) || !Array.isArray(answers.methods) || answers.methods.length > 32
    || (answers.review !== undefined && typeof answers.review !== "boolean")) return false;
  const ids = new Set<string>();
  return answers.methods.every(m => {
    if (!m || !identifier(m.id) || new TextEncoder().encode(m.id).length > 128 || ids.has(m.id)
      || (m.partId !== undefined && !questions?.parts.some(p => p.partId === m.partId))
      || ![m.solutionMethod, m.solutionGrade, m.solutionExtent].every(s => typeof s === "string" && [...s].length <= 200)
      || (m.estimatedMinutes !== undefined && (!Number.isSafeInteger(m.estimatedMinutes) || m.estimatedMinutes! < 0))
      || !Array.isArray(m.requiredConcepts) || m.requiredConcepts.length > 100
      || !m.requiredConcepts.every(s => identifier(s) && [...s].length <= 500)) return false;
    ids.add(m.id);
    return m.kind === "short"
      ? identifier(m.text) && [...m.text].length <= 4000 && !("hash" in m) && !("ownerId" in m)
      : (m.kind === "proof" || m.kind === "solution") && identifier(m.ownerId) && hash(m.hash) && !("text" in m);
  });
}

export function available(item: AnswerOption) {
  return item.finalized && !item.archived && !!item.content?.trim() && hash(item.hash);
}

export function preferred(node: DocumentNode, catalog: AnswerCatalog) {
  if (node.answers || node.questions || node.latex !== undefined || !catalog.sourceHash
    || (node.resource?.snapshotId && node.resource.snapshotId !== catalog.sourceHash)) return;
  const matches = catalog.items.filter(item => item.ownerId === node.resource?.id
    && item.preferred && item.finalized && !item.archived);
  if (matches.length === 1 && available(matches[0])) return matches[0];
}

export function currentMethod(m: AnswerMethod, items: AnswerOption[]) {
  return m.kind === "short" || items.some(item => item.id === m.id && item.ownerId === m.ownerId
    && item.kind === m.kind && item.hash === m.hash && available(item));
}

const field = (value: unknown) => typeof value === "string" ? value : "";
export function newMethod(item?: AnswerOption): AnswerMethod {
  const meta = item?.metadata;
  const details = {
    solutionMethod: field(meta?.solutionMethod),
    solutionGrade: field(meta?.solutionGrade),
    solutionExtent: field(meta?.solutionExtent),
    requiredConcepts: lines(meta?.requiredConcepts),
    estimatedMinutes: typeof meta?.estimatedMinutes === "number" ? meta.estimatedMinutes : undefined,
  };
  if (!item) return { ...details, id: uuid(), kind: "short", text: "" };
  if (!available(item)) throw Error("unavailable_answer");
  return { ...details, id: item.id, kind: item.kind, ownerId: item.ownerId, hash: item.hash! };
}

export function cleanMethod(method: AnswerMethod): AnswerMethod {
  const { requiredConcepts } = prepareProfile(method);
  return { ...method, requiredConcepts: requiredConcepts ?? [], estimatedMinutes: method.estimatedMinutes ?? undefined };
}

export function methodError(method: AnswerMethod) {
  return Object.keys(profileErrors(method)).length > 0 || (method.kind === "short" && !method.text.trim());
}

export function reviewAnswers(answers: Answers | undefined, questions?: Questions): Answers | undefined {
  if (!answers?.methods.length) return answers;
  return { ...answers, review: true, methods: answers.methods.map(m =>
    m.partId && !questions?.parts.some(p => p.partId === m.partId) ? { ...m, partId: undefined } : m) };
}
