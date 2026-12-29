import { invoke } from "@tauri-apps/api/core";
import { v4 as uuid } from "uuid";
import type { ExerciseProfile } from "../../types/exerciseProfile";
import { parseDraft, serializeDraft, type DocumentDraft, type DocumentNode, type ResourceRef } from "./documentDraft";

export type DraftSummary = Pick<DocumentDraft, "id" | "title" | "revision"> & { savedAt: number };
type Source = Pick<ResourceRef, "id" | "path" | "kind"> & { metadata?: ExerciseProfile };

export function flattenDraft(nodes: DocumentDraft["root"]): DocumentNode[] {
  return nodes.flatMap(node => [node, ...flattenDraft(node.children)]);
}

export function listDrafts(scope: string, id?: string) {
  return invoke<DraftSummary[]>("list_drafts_cmd", { scope, id: id ?? null });
}

function decode(scope: string, id: string, revision: number | undefined, json: string) {
  const draft = parseDraft(json);
  if (draft.id !== id || (revision !== undefined && draft.revision !== revision)
    || flattenDraft(draft.root).some(node => node.resource && node.resource.database !== scope)) {
    throw Error("invalid_draft");
  }
  return draft;
}

export async function loadDraft(scope: string, id: string, revision?: number) {
  const json = await invoke<string>("load_draft_cmd", { scope, id, revision: revision ?? null });
  return decode(scope, id, revision, json);
}

/** Expected is the last acknowledged revision. null is create-only, even for revision zero. */
export async function saveDraft(scope: string, draft: DocumentDraft, expected: number | null) {
  const payload = serializeDraft(draft);
  decode(scope, draft.id, draft.revision, payload);
  const json = await invoke<string>("save_draft_cmd", { scope, payload, expected });
  return decode(scope, draft.id, draft.revision, json);
}

export function copyDraft(scope: string, draft: DocumentDraft, title: string) {
  return saveDraft(scope, { ...draft, title, id: uuid(), revision: 0, savedAt: null }, null);
}

export async function restoreDraft(scope: string, current: DocumentDraft, revision: number) {
  const previous = await loadDraft(scope, current.id, revision);
  return saveDraft(scope, { ...previous, revision: current.revision + 1, savedAt: null }, current.revision);
}

export async function draftSources(scope: string, ids: string[]) {
  const sources = ids.length ? await invoke<Source[]>("draft_sources_cmd", { scope, ids }) : [];
  return new Map(sources.map(source => [source.id, source]));
}

export function readSnapshot(scope: string, hash: string) {
  return invoke<string>("draft_snapshot_cmd", { scope, hash });
}
