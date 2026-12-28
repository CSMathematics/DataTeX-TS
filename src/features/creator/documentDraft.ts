import { v4 as uuid } from "uuid";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { validSettings, type Layout, type DocumentSettings } from "./documentSettings";

export interface ResourceRef {
  readonly database: string;
  readonly id: string;
  readonly path: string;
  readonly kind: string;
  readonly fingerprint?: string;
  readonly snapshotId?: string;
}

export const nodeKinds = [
  "section", "subsection", "prompt", "exercise", "latex", "theory", "definition",
  "theorem", "proof", "example", "figure", "table", "pageBreak", "answerSpace",
] as const;

export interface DocumentNode {
  readonly nodeId: string;
  readonly kind: typeof nodeKinds[number];
  readonly title: string;
  readonly numbered: boolean;
  readonly showTitle?: boolean;
  readonly newPage?: boolean;
  readonly keepWithNext?: boolean;
  readonly answerStyle?: "lines" | "grid" | "blank";
  readonly answerRows?: number;
  readonly visible: boolean;
  readonly resource?: ResourceRef;
  /** Local override; absence means use the saved resource. */
  readonly latex?: string;
  readonly children: readonly DocumentNode[];
}

export interface DocumentDraft {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly savedAt: number | null;
  readonly title: string;
  readonly type: Layout;
  readonly settings?: DocumentSettings;
  readonly template: string;
  readonly engine: "auto" | "pdflatex" | "xelatex" | "lualatex";
  readonly preamble: string;
  readonly assessment?: { readonly totalPoints: number; readonly step: number };
  // Nesting and array order are the single source of truth for parent and position.
  readonly root: readonly DocumentNode[];
}

export type NewNode = Pick<DocumentNode, "kind"> & Partial<Omit<DocumentNode, "kind" | "nodeId" | "children">>;
export type NodeChanges = Omit<NewNode, "kind" | "resource">;
type Position = { parentId?: string; index?: number };
export type DraftAction =
  | { type: "configure"; title: string; layout: Layout; settings?: DocumentSettings; engine: DocumentDraft["engine"] }
  | { type: "append"; nodes: readonly DocumentNode[] }
  | ({ type: "add"; node: NewNode } & Position)
  | ({ type: "move"; nodeId: string } & Position)
  | { type: "duplicate" | "remove"; nodeId: string }
  | { type: "relink"; nodeId: string; resource: ResourceRef }
  | { type: "useSnapshot"; nodeId: string; latex: string }
  | { type: "edit"; nodeId: string; changes: NodeChanges }
  | { type: "undo" }
  | { type: "redo" };

function createNode(input: NewNode): DocumentNode {
  return {
    title: "", visible: true, numbered: input.kind === "exercise",
    ...input, resource: input.resource && { ...input.resource }, nodeId: uuid(), children: [],
  };
}

export function createDocumentDraft(
  title: string,
  basket?: { scope: string; items: readonly (InsertBasketItem & { content_hash?: string | null })[] },
): DocumentDraft {
  if (basket?.items.length && !basket.scope) throw Error("Missing database for document resources");
  return {
    schemaVersion: 1, id: uuid(), revision: 0, savedAt: null, title,
    type: "worksheet", template: "worksheet", engine: "auto", preamble: "auto",
    root: basket?.items.map(item => createNode({
      kind: "exercise",
      title: item.title || item.path.split(/[/\\]/).pop() || item.id,
      resource: {
        database: basket.scope, id: item.id, path: item.path,
        kind: item.kind ?? "file", fingerprint: item.content_hash ?? undefined,
      },
    })) ?? [],
  };
}

type Nodes = DocumentDraft["root"];
function find(nodes: Nodes, id: string): DocumentNode | undefined {
  for (const node of nodes) {
    if (node.nodeId === id) return node;
    const child = find(node.children, id);
    if (child) return child;
  }
}

// Only copy the edited branch. Other content is shared between undo snapshots.
function replace(nodes: Nodes, target: DocumentNode, ...replacement: DocumentNode[]): Nodes {
  for (const [index, node] of nodes.entries()) {
    if (node === target) return [...nodes.slice(0, index), ...replacement, ...nodes.slice(index + 1)];
    if (!node.children.length) continue;
    const children = replace(node.children, target, ...replacement);
    if (children !== node.children) {
      const next = [...nodes];
      next[index] = { ...node, children };
      return next;
    }
  }
  return nodes;
}

function duplicate(node: DocumentNode): DocumentNode {
  return { ...node, nodeId: uuid(), children: node.children.map(duplicate) };
}

/** Index in the destination after removal, or append when omitted. */
function insert(root: Nodes, node: DocumentNode, { parentId, index }: Position): Nodes {
  const parent = parentId === undefined ? undefined : find(root, parentId);
  if (parentId !== undefined && !parent) throw Error("Missing or circular document parent");
  const children = [...(parent?.children ?? root)];
  const at = index ?? children.length;
  if (!Number.isInteger(at) || at < 0 || at > children.length) throw RangeError("Invalid document position");
  children.splice(at, 0, node);
  return parent ? replace(root, parent, { ...parent, children }) : children;
}

export interface DraftHistory {
  readonly current: DocumentDraft;
  readonly past: readonly DocumentDraft[];
  readonly future: readonly DocumentDraft[];
}

export function startDraft(current: DocumentDraft): DraftHistory {
  return { current, past: [], future: [] };
}

export function applyDraftAction(history: DraftHistory, action: DraftAction): DraftHistory {
  const { current, past, future } = history;
  const { root } = current;
  const commit = (next: DocumentDraft, previous: readonly DocumentDraft[], following: readonly DocumentDraft[] = []): DraftHistory => ({
    current: { ...next, revision: current.revision + 1, savedAt: null },
    past: previous.slice(-100),
    future: following,
  });
  if (action.type === "undo") {
    return past.length ? commit(past[past.length - 1], past.slice(0, -1), [current, ...future]) : history;
  }
  if (action.type === "redo") {
    return future.length ? commit(future[0], [...past, current], future.slice(1)) : history;
  }
  if (action.type === "configure") {
    if (action.title === current.title && action.layout === current.type && action.engine === current.engine
      && action.settings === current.settings) return history;
    return commit({ ...current, title: action.title, type: action.layout, template: action.layout,
      engine: action.engine, settings: action.settings }, [...past, current]);
  }
  const change = (next: Nodes) => commit({ ...current, root: next }, [...past, current]);
  if (action.type === "append") return action.nodes.length ? change([...root, ...action.nodes.map(duplicate)]) : history;
  if (action.type === "add") return change(insert(root, createNode(action.node), action));
  const node = find(root, action.nodeId);
  if (!node) throw Error("Unknown document node");
  switch (action.type) {
    case "relink":
      return change(replace(root, node, { ...node, resource: { ...action.resource } }));
    case "useSnapshot":
      if (!node.resource?.snapshotId || node.latex !== undefined) throw Error("No replaceable source");
      return change(replace(root, node, { ...node, resource: undefined, showTitle: node.showTitle ?? false, latex: action.latex }));
    case "edit": {
      const keys = Object.keys(action.changes) as (keyof NodeChanges)[];
      if (keys.every(key => node[key] === action.changes[key])) return history;
      return change(replace(root, node, { ...node, ...action.changes }));
    }
    case "remove":
      return change(replace(root, node));
    case "duplicate":
      return change(replace(root, node, node, duplicate(node)));
    case "move":
      return change(insert(replace(root, node), node, action));
  }
}

export function serializeDraft(draft: DocumentDraft, savedAt = Date.now()): string {
  return JSON.stringify({ ...draft, savedAt });
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const counter = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const positive = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0;

export function parseDraft(json: string): DocumentDraft {
  const draft: unknown = JSON.parse(json);
  if (!record(draft) || draft.schemaVersion !== 1) throw Error("Unsupported document schema");
  const ids = new Set<string>();
  const validNode = (node: unknown): boolean => {
    if (!record(node) || !identifier(node.nodeId) || ids.has(node.nodeId)) return false;
    ids.add(node.nodeId);
    const ref = node.resource;
    return nodeKinds.some(kind => node.kind === kind) && typeof node.title === "string"
      && typeof node.numbered === "boolean" && typeof node.visible === "boolean"
      && ["showTitle", "newPage", "keepWithNext"].every(key => node[key] === undefined || typeof node[key] === "boolean")
      && (node.answerStyle === undefined || node.kind === "answerSpace" &&
        ["lines", "grid", "blank"].some(style => node.answerStyle === style))
      && (node.answerRows === undefined || node.kind === "answerSpace" && typeof node.answerRows === "number" &&
        Number.isInteger(node.answerRows) && node.answerRows >= 1 && node.answerRows <= 60)
      && (node.latex === undefined || typeof node.latex === "string")
      && (ref === undefined || (record(ref) && identifier(ref.database) && identifier(ref.id)
        && identifier(ref.path) && identifier(ref.kind)
        && (ref.fingerprint === undefined || typeof ref.fingerprint === "string")
        && (ref.snapshotId === undefined || identifier(ref.snapshotId))))
      && Array.isArray(node.children) && node.children.every(validNode);
  };
  const assessment = draft.assessment;
  if (!identifier(draft.id) || !counter(draft.revision) || !counter(draft.savedAt)
    || typeof draft.title !== "string" || !identifier(draft.template) || !identifier(draft.preamble)
    || (draft.settings !== undefined && (!validSettings(draft.settings) || draft.type !== draft.template || !identifier(draft.title)))
    || !["worksheet", "notes", "exam"].some(type => draft.type === type)
    || !["auto", "pdflatex", "xelatex", "lualatex"].some(engine => draft.engine === engine)
    || (assessment !== undefined && (!record(assessment) || !positive(assessment.totalPoints) || !positive(assessment.step)))
    || !Array.isArray(draft.root) || !draft.root.every(validNode)) {
    throw Error("Invalid document draft");
  }
  return draft as unknown as DocumentDraft;
}
