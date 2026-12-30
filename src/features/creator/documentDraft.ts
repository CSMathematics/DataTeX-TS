import { v4 as uuid } from "uuid";
import { validAssessment, type Assessment } from "./assessment";
import { questionTypes, validExamFields, type ExamFields } from "./examStructure";
import { gradeTree, isTopic, validPoints, type Score } from "./points";
import { validRules, type GradingRules } from "./gradingRules";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { validSettings, type Layout, type DocumentSettings } from "./documentSettings";
import { copyQuestions, sameQuestions, validQuestions, type Questions } from "./questionParts";
import { reviewAnswers, validAnswers, type Answers } from "./answers";
import { copyHints, reviewHints, validHintOutput, validHints, type HintOutput, type Hints } from "./hints";
import { copyMistakes, reviewMistakes, validMistakes, type Mistakes } from "./mistakes";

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

export interface DocumentNode extends ExamFields {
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
  readonly questions?: Questions;
  readonly answers?: Answers;
  readonly hints?: Hints;
  readonly mistakes?: Mistakes;
  readonly estimatedMinutes?: number;
  readonly pointHundredths?: number;
  readonly pointsLocked?: boolean;
  readonly targetHundredths?: number;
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
  readonly assessment?: Assessment;
  readonly gradingRules?: GradingRules;
  readonly hintOutput?: HintOutput;
  // Nesting and array order are the single source of truth for parent and position.
  readonly root: readonly DocumentNode[];
}

export type NewNode = Pick<DocumentNode, "kind"> & Partial<Omit<DocumentNode, "kind" | "nodeId" | "children">>;
export type NodeChanges = Omit<NewNode, "kind" | "resource">;
type Position = { parentId?: string; index?: number };
export interface ScoreChange {
  readonly nodeId: string;
  readonly pointHundredths?: number;
  readonly pointsLocked?: boolean;
  readonly parts?: readonly { readonly partId: string; readonly pointHundredths?: number; readonly pointsLocked?: boolean }[];
}
export type DraftAction =
  | { type: "configure"; title: string; layout: Layout; settings?: DocumentSettings;
      engine: DocumentDraft["engine"]; hintOutput?: HintOutput; assessment?: Assessment }
  | { type: "scores"; changes: readonly ScoreChange[]; scale?: { total: number; step: number } }
  | { type: "rules"; rules?: GradingRules }
  | { type: "append"; nodes: readonly DocumentNode[]; parentId?: string }
  | ({ type: "add"; node: NewNode } & Position)
  | ({ type: "move"; nodeId: string } & Position)
  | { type: "duplicate" | "remove"; nodeId: string }
  | { type: "relink"; nodeId: string; resource: ResourceRef }
  | { type: "replaceExercise"; nodeId: string; scope: string; item: ExerciseItem }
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

type ExerciseItem = InsertBasketItem & { content_hash?: string | null; metadata?: { questionType?: unknown } | null };

function exerciseSource(scope: string, item: ExerciseItem) {
  return {
    title: item.title || item.path.split(/[/\\]/).pop() || item.id,
    questionType: questionTypes.find(type => type === item.metadata?.questionType),
    resource: {
      database: scope, id: item.id, path: item.path,
      kind: item.kind ?? "file", fingerprint: item.content_hash ?? undefined,
    },
  };
}

export function createDocumentDraft(
  title: string,
  basket?: { scope: string; items: readonly ExerciseItem[] },
): DocumentDraft {
  if (basket?.items.length && !basket.scope) throw Error("Missing database for document resources");
  return {
    schemaVersion: 1, id: uuid(), revision: 0, savedAt: null, title,
    type: "worksheet", template: "worksheet", engine: "auto", preamble: "auto",
    root: basket?.items.map(item => createNode({
      kind: "exercise", ...exerciseSource(basket.scope, item),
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
  const questions = node.questions && copyQuestions(node.questions);
  return { ...node, nodeId: uuid(), questions,
    answers: node.answers && { ...node.answers, methods: node.answers.methods.map(method => {
      const index = node.questions?.parts.findIndex(p => p.partId === method.partId);
      return { ...method, partId: index === undefined ? undefined : questions?.parts[index]?.partId };
    }) },
    hints: copyHints(node.hints, node.questions, questions),
    mistakes: copyMistakes(node.mistakes, node.questions, questions),
    children: node.children.map(duplicate) };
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
    const hintOutput = action.layout === "exam" ? undefined : action.hintOutput;
    const assessment = action.assessment ?? current.assessment;
    if (assessment && !validAssessment(assessment)) throw Error("Invalid assessment");
    if (action.title === current.title && action.layout === current.type && action.engine === current.engine
      && action.settings === current.settings
      && JSON.stringify(assessment) === JSON.stringify(current.assessment)
      && JSON.stringify(hintOutput) === JSON.stringify(current.hintOutput)) return history;
    return commit({ ...current, title: action.title, type: action.layout, template: action.layout,
      engine: action.engine, settings: action.settings, hintOutput, assessment }, [...past, current]);
  }
  if (action.type === "rules") {
    if (action.rules !== undefined && !validRules(action.rules)) throw Error("Invalid grading rules");
    if (JSON.stringify(action.rules) === JSON.stringify(current.gradingRules)) return history;
    return commit({ ...current, gradingRules: action.rules }, [...past, current]);
  }
  const change = (next: Nodes) => commit({ ...current, root: next }, [...past, current]);
  if (action.type === "scores") {
    let assessment = current.assessment;
    if (action.scale) {
      const { total, step } = action.scale;
      if (!total || !step || !validPoints(total) || !validPoints(step) || total % step) {
        throw Error("Invalid grading scale");
      }
      if (assessment?.totalPoints !== total / 100 || assessment.step !== step / 100) {
        assessment = { ...assessment, totalPoints: total / 100, step: step / 100 };
      }
    }
    const updates = new Map(action.changes.map(update => [update.nodeId, update]));
    for (const update of action.changes) {
      if (!identifier(update.nodeId) || updates.size !== action.changes.length
        || update.pointHundredths !== undefined && !validPoints(update.pointHundredths)
        || update.pointsLocked !== undefined && typeof update.pointsLocked !== "boolean"
        || update.parts?.some(p => !identifier(p.partId) || p.pointHundredths !== undefined && !validPoints(p.pointHundredths)
          || p.pointsLocked !== undefined && typeof p.pointsLocked !== "boolean")
        || update.parts && new Set(update.parts.map(p => p.partId)).size !== update.parts.length) {
        throw Error("Invalid score update");
      }
    }
    const nextRoot = patchScores(current.root, updates, gradeTree(current.root, null).scores);
    if (updates.size) throw Error("Unknown or hidden score target");
    if (nextRoot === current.root && assessment === current.assessment) return history;
    return commit({ ...current, root: nextRoot, assessment }, [...past, current]);
  }
  if (action.type === "append") {
    if (!action.nodes.length) return history;
    const added = action.nodes.map(duplicate);
    if (!action.parentId) return change([...root, ...added]);
    const parent = find(root, action.parentId);
    if (!parent) throw Error("Missing document group");
    return change(replace(root, parent, { ...parent, children: [...parent.children, ...added] }));
  }
  if (action.type === "add") return change(insert(root, createNode(action.node), action));
  const node = find(root, action.nodeId);
  if (!node) throw Error("Unknown document node");
  switch (action.type) {
    case "replaceExercise": {
      if (node.kind !== "exercise" || !action.scope || !/\.tex$/i.test(action.item.path)
        || (node.resource && node.resource.database !== action.scope)) throw Error("Invalid exercise replacement");
      if (node.resource?.id === action.item.id) return history;
      // Keep the slot, layout, points and children. Never carry the previous answer into a new exercise.
      return change(replace(root, node, {
        ...node, ...exerciseSource(action.scope, action.item),
        latex: undefined, questions: undefined, answers: undefined, hints: undefined, mistakes: undefined, estimatedMinutes: undefined,
      }));
    }
    case "relink":
      return change(replace(root, node, { ...node, resource: { ...action.resource },
        mistakes: reviewMistakes(node.mistakes, node.questions),
        answers: reviewAnswers(node.answers, node.questions), hints: reviewHints(node.hints, node.questions) }));
    case "useSnapshot":
      if (!node.resource?.snapshotId || node.latex !== undefined) throw Error("No replaceable source");
      return change(replace(root, node, { ...node, resource: undefined, showTitle: node.showTitle ?? false,
        mistakes: reviewMistakes(node.mistakes, node.questions),
        latex: action.latex, answers: reviewAnswers(node.answers, node.questions),
        hints: reviewHints(node.hints, node.questions) }));
    case "edit": {
      const keys = Object.keys(action.changes) as (keyof NodeChanges)[];
      if (keys.every(key => node[key] === action.changes[key])) return history;
      const next = { ...node, ...action.changes };
      if (next.latex !== node.latex || !sameQuestions(next.questions, node.questions)
        || (next.questionType ?? "extended") !== (node.questionType ?? "extended")) {
        next.answers = reviewAnswers(node.answers, next.questions);
        next.mistakes = reviewMistakes(node.mistakes, next.questions);
        if (!("hints" in action.changes)) next.hints = reviewHints(node.hints, next.questions);
      }
      return change(replace(root, node, next));
    }
    case "remove":
      return change(replace(root, node));
    case "duplicate":
      return change(replace(root, node, node, duplicate(node)));
    case "move":
      return change(insert(replace(root, node), node, action));
  }
}

type ScoreValue = Pick<ScoreChange, "pointHundredths" | "pointsLocked">;

function patchValue<T extends ScoreValue>(original: T, update: ScoreValue): T {
  const points = update.pointHundredths ?? original.pointHundredths;
  const locked = update.pointsLocked ?? original.pointsLocked;
  if (original.pointsLocked && locked && points !== original.pointHundredths) throw Error("Locked score");
  if (locked && points === undefined) throw Error("Invalid score lock");
  if (points === original.pointHundredths && !!locked === !!original.pointsLocked) return original;
  return { ...original, pointHundredths: points, pointsLocked: locked || undefined };
}

function patchScores(nodes: Nodes, updates: Map<string, ScoreChange>, scores: ReadonlyMap<string, Score>): Nodes {
  let any = false;
  const next = nodes.map(node => {
    if (!node.visible || !updates.size) return node;
    let current = node;
    const update = updates.get(node.nodeId);
    if (update) {
      updates.delete(node.nodeId);
      if (update.pointHundredths !== undefined || "pointsLocked" in update) {
        if (!scores.get(node.nodeId)?.leaf) throw Error("Invalid score update");
        current = patchValue(node, update);
      }
      if (update.parts) {
        if (!node.questions) throw Error("Score update targets missing questions");
        const byId = new Map(update.parts.map(part => [part.partId, part]));
        let partChanged = false;
        const parts = node.questions.parts.map(part => {
          const change = byId.get(part.partId);
          if (!change || !part.included) return part;
          byId.delete(part.partId);
          const nextPart = patchValue(part, change);
          if (nextPart !== part) partChanged = true;
          return nextPart;
        });
        if (byId.size) throw Error("Unknown or excluded question part");
        if (partChanged) current = { ...current, questions: { ...node.questions, parts } };
      }
    }
    const children = patchScores(node.children, updates, scores);
    if (children !== node.children) current = { ...current, children };
    if (current !== node) any = true;
    return current;
  });
  return any ? next : nodes;
}

export function serializeDraft(draft: DocumentDraft, savedAt = Date.now()): string {
  return JSON.stringify({ ...draft, savedAt });
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const counter = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function parseDraft(json: string): DocumentDraft {
  const draft: unknown = JSON.parse(json);
  if (!record(draft) || draft.schemaVersion !== 1) throw Error("Unsupported document schema");
  const ids = new Set<string>();
  const validNode = (node: unknown): boolean => {
    if (!record(node) || !identifier(node.nodeId) || ids.has(node.nodeId)) return false;
    ids.add(node.nodeId);
    const ref = node.resource;
    return nodeKinds.some(kind => node.kind === kind) && typeof node.title === "string"
      && validExamFields(node, node.kind as string)
      && typeof node.numbered === "boolean" && typeof node.visible === "boolean"
      && ["showTitle", "newPage", "keepWithNext"].every(key => node[key] === undefined || typeof node[key] === "boolean")
      && (node.answerStyle === undefined || node.kind === "answerSpace" &&
        ["lines", "grid", "blank"].some(style => node.answerStyle === style))
      && (node.answerRows === undefined || node.kind === "answerSpace" && typeof node.answerRows === "number" &&
        Number.isInteger(node.answerRows) && node.answerRows >= 1 && node.answerRows <= 60)
      && (node.latex === undefined || typeof node.latex === "string")
      && (node.estimatedMinutes === undefined || node.kind === "exercise" && typeof node.estimatedMinutes === "number"
        && counter(node.estimatedMinutes) && node.estimatedMinutes <= 10080)
      && (node.pointHundredths === undefined || node.kind === "exercise" && validPoints(node.pointHundredths))
      && (node.pointsLocked === undefined || node.kind === "exercise" && typeof node.pointsLocked === "boolean"
        && (!node.pointsLocked || typeof node.pointHundredths === "number"))
      && (node.targetHundredths === undefined || isTopic(node.kind as string) && validPoints(node.targetHundredths))
      && (node.questions === undefined || node.kind === "exercise" && validQuestions(node.questions, ids))
      && (node.answers === undefined || (node.kind === "exercise" || node.kind === "theorem")
        && validAnswers(node.answers, node.questions as Questions | undefined))
      && (node.hints === undefined || node.kind === "exercise" && validHints(node.hints, node.questions as Questions | undefined))
      && (node.mistakes === undefined || node.kind === "exercise" && validMistakes(node.mistakes, node.questions as Questions | undefined))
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
    || (assessment !== undefined && !validAssessment(assessment))
    || (draft.gradingRules !== undefined && !validRules(draft.gradingRules))
    || (draft.hintOutput !== undefined && (!["worksheet", "notes", "exam"].includes(draft.type as string)
      || !validHintOutput(draft.hintOutput, draft.type as Layout, draft.template as string)))
    || !Array.isArray(draft.root) || !draft.root.every(validNode)) {
    throw Error("Invalid document draft");
  }
  return draft as unknown as DocumentDraft;
}
