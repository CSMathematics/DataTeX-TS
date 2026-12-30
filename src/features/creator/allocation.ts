import type { ExerciseProfile } from "../../types/exerciseProfile";
import type { DocumentNode, ScoreChange } from "./documentDraft";
import { savedMinutes, type GradingRules } from "./gradingRules";
import { gradeTree, isTopic, validPoints } from "./points";

export type WeightMode = "equal" | "time" | "difficulty";
export type PlanKind = "allocate" | "convert";

export interface FinalQuestion {
  readonly key: string;
  readonly nodeId: string;
  readonly partId?: string;
  readonly label: string;
  readonly current?: number;
  readonly locked: boolean;
  readonly profile?: ExerciseProfile;
}

export interface ProposalItem extends FinalQuestion {
  readonly next?: number;
  readonly changed: boolean;
}

export type PlanIssue =
  | { code: "noQuestions" | "targetMissing" | "noUnlocked" | "noPositiveScores" }
  | { code: "targetNotMultiple"; target: number; step: number }
  | { code: "lockedExceeds"; locked: number; target: number }
  | { code: "lockedNotMultiple"; items: string[]; step: number }
  | { code: "missingWeights" | "invalidWeights"; items: string[]; mode: WeightMode }
  | { code: "missingScores"; items: string[] };

export interface Proposal {
  readonly items: ProposalItem[];
  readonly issue?: PlanIssue;
  readonly before: number;
  readonly after?: number;
  readonly locked: number;
}

export interface TargetScope {
  readonly nodeId: string;
  readonly target: number;
  readonly label: string;
}

// A choice contributes exactly K identical scores. Keep alternatives and
// bonus outside the ordinary distribution so rounding cannot break equality.
export function reserveChoices(all: FinalQuestion[], rules: GradingRules | undefined,
  target: number, step: number, whole: boolean) {
  const optional = new Set([...(rules?.bonus ?? []), ...(rules?.groups.flatMap(g => g.ids) ?? [])]);
  const items = all.filter(item => !optional.has(item.nodeId)).map(item => {
    const minutes = rules?.groups.length ? savedMinutes(rules, item.nodeId) : undefined;
    return minutes === undefined ? item : { ...item, profile: { ...item.profile, estimatedMinutes: minutes } };
  });
  const sums = new Map<string, number>();
  let incompatible = false;
  for (const item of all) {
    if (!optional.has(item.nodeId)) continue;
    if (item.current === undefined || item.current % step) incompatible = true;
    sums.set(item.nodeId, (sums.get(item.nodeId) ?? 0) + (item.current ?? 0));
  }
  let reserved = 0;
  for (const group of rules?.groups ?? []) {
    const values = group.ids.filter(id => sums.has(id)).map(id => sums.get(id)!);
    if (!values.length) continue;
    if (values.length !== group.ids.length || values.some(n => n !== values[0])) incompatible = true;
    reserved += group.take * values[0];
  }
  if (whole && rules) {
    const bonus = rules.bonus.reduce((sum, id) => sum + (sums.get(id) ?? 0), 0);
    if (sums.size !== optional.size || (rules.cap !== undefined && (rules.cap < target || rules.cap > target + bonus))
      || [rules.help, rules.wrong, rules.floor, rules.cap].some(n => n !== undefined && n % step)) incompatible = true;
  }
  const fixed = sums.size > 0;
  return { items, fixed, reserved, incompatible: incompatible || (fixed && (!items.length || reserved >= target)) };
}

type Sources = ReadonlyMap<string, { metadata?: ExerciseProfile }>;

function findNode(nodes: readonly DocumentNode[], nodeId: string): DocumentNode | undefined {
  for (const node of nodes) {
    if (!node.visible) continue;
    if (node.nodeId === nodeId) return node;
    const child = findNode(node.children, nodeId);
    if (child) return child;
  }
}

const cleanLabel = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

// Traversal and structural leaf status match gradeTree, including hidden branches.
export function collectQuestions(
  root: readonly DocumentNode[],
  labels: ReadonlyMap<string, string>,
  sources?: Sources,
  scopeId?: string,
  kindLabel: (kind: string) => string = kind => kind,
): FinalQuestion[] {
  const leaf = gradeTree(root, null).scores;
  const scope = scopeId ? findNode(root, scopeId) : undefined;
  const start = scopeId ? (scope && isTopic(scope.kind) ? [scope] : []) : root;
  const questions: FinalQuestion[] = [];
  function visit(nodes: readonly DocumentNode[]) {
    for (const node of nodes) {
      if (!node.visible) continue;
      if (node.kind === "exercise") {
        const source = node.resource ? sources?.get(node.resource.id)?.metadata : undefined;
        const profile = node.estimatedMinutes === undefined ? source : { ...source, estimatedMinutes: node.estimatedMinutes };
        const title = node.title || kindLabel(node.kind);
        const nodeCode = labels.get(node.nodeId);
        if (node.questions) {
          let index = 0;
          for (const part of node.questions.parts) {
            if (!part.included) continue;
            index++;
            const partCode = labels.get(part.partId) || `#${index}`;
            questions.push({
              key: `part:${part.partId}`, nodeId: node.nodeId, partId: part.partId,
              label: cleanLabel([nodeCode, partCode, title]) || kindLabel(node.kind),
              current: part.pointHundredths, locked: part.pointsLocked === true, profile,
            });
          }
        } else if (leaf.get(node.nodeId)?.leaf) {
          questions.push({
            key: `node:${node.nodeId}`, nodeId: node.nodeId,
            label: cleanLabel([nodeCode, title]) || kindLabel(node.kind),
            current: node.pointHundredths, locked: node.pointsLocked === true, profile,
          });
        }
      }
      visit(node.children);
    }
  }
  visit(start);
  return questions;
}

export function targetScopes(
  root: readonly DocumentNode[],
  labels: ReadonlyMap<string, string>,
  kindLabel: (kind: string) => string = kind => kind,
): TargetScope[] {
  const scopes: TargetScope[] = [];
  function visit(nodes: readonly DocumentNode[], parentVisible: boolean) {
    for (const node of nodes) {
      const visible = parentVisible && node.visible;
      if (!visible) continue;
      if (isTopic(node.kind) && node.targetHundredths !== undefined) {
        scopes.push({
          nodeId: node.nodeId, target: node.targetHundredths,
          label: cleanLabel([labels.get(node.nodeId), node.title || kindLabel(node.kind)]) || kindLabel(node.kind),
        });
      }
      visit(node.children, visible);
    }
  }
  visit(root, true);
  return scopes;
}

export function weightValue(item: FinalQuestion, mode: WeightMode) {
  if (mode === "equal") return { ok: true as const, value: 1 };
  const raw = mode === "time" ? item.profile?.estimatedMinutes : item.profile?.difficulty;
  if (raw === undefined || raw === null) return { ok: false as const, reason: "missing" as const };
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw <= 0
    || mode === "difficulty" && raw > 5) return { ok: false as const, reason: "invalid" as const };
  return { ok: true as const, value: raw };
}

const sumCurrent = (items: readonly FinalQuestion[]) => items.reduce((sum, item) => sum + (item.current ?? 0), 0);

function blocked(items: readonly FinalQuestion[], issue: PlanIssue): Proposal {
  const locked = items.filter(item => item.locked);
  return {
    items: items.map(item => ({ ...item, next: item.locked ? item.current : undefined, changed: false })),
    issue, before: sumCurrent(items), locked: locked.reduce((sum, item) => sum + (item.current ?? 0), 0),
  };
}

// Largest remainder with print-order tie-breaking. Values are integer increment units.
function distribute(units: bigint, weights: readonly bigint[]): bigint[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0n);
  const bases = weights.map(weight => (units * weight) / total);
  const remainders = weights.map(weight => (units * weight) % total);
  const left = Number(units - bases.reduce((sum, base) => sum + base, 0n));
  const order = weights.map((_, index) => index)
    .sort((a, b) => remainders[b] > remainders[a] ? 1 : remainders[b] < remainders[a] ? -1 : a - b);
  for (let i = 0; i < left; i++) bases[order[i]] += 1n;
  return bases;
}

function validate(items: readonly FinalQuestion[], target: number, step: number): PlanIssue | undefined {
  if (!items.length) return { code: "noQuestions" };
  if (!validPoints(target) || !target) return { code: "targetMissing" };
  if (!validPoints(step) || !step || target % step) return { code: "targetNotMultiple", target, step };
}

function baseLocked(items: readonly FinalQuestion[], target: number, step: number) {
  const lockedItems = items.filter(item => item.locked);
  const missing = lockedItems.filter(item => item.current === undefined);
  if (missing.length) return { issue: { code: "missingScores" as const, items: missing.map(item => item.label) } };
  const locked = lockedItems.reduce((sum, item) => sum + (item.current ?? 0), 0);
  if (locked > target) return { issue: { code: "lockedExceeds" as const, locked, target } };
  const offStep = lockedItems.filter(item => item.current! % step);
  if (offStep.length) return { issue: { code: "lockedNotMultiple" as const, items: offStep.map(item => item.label), step } };
  return { locked, remaining: target - locked };
}

export function proposeAllocation(
  items: readonly FinalQuestion[], target: number, step: number, mode: WeightMode,
): Proposal {
  return propose(items, target, step, mode);
}

export function proposeConversion(
  items: readonly FinalQuestion[], target: number, step: number,
): Proposal {
  return propose(items, target, step, "convert");
}

function propose(
  items: readonly FinalQuestion[], target: number, step: number, mode: WeightMode | "convert",
): Proposal {
  const invalid = validate(items, target, step);
  if (invalid) return blocked(items, invalid);
  if (mode === "convert") {
    const missing = items.filter(item => item.current === undefined);
    if (missing.length) return blocked(items, { code: "missingScores", items: missing.map(item => item.label) });
  }
  const base = baseLocked(items, target, step);
  if ("issue" in base) return blocked(items, base.issue!);
  const unlocked = items.filter(item => !item.locked);
  const units = base.remaining / step;
  if (units === 0) {
    const proposed = items.map(item => {
      const next = item.locked ? item.current : 0;
      return { ...item, next, changed: next !== item.current };
    });
    return { items: proposed, before: sumCurrent(items), after: target, locked: base.locked };
  }
  if (!unlocked.length) return blocked(items, { code: "noUnlocked" });
  const weights: bigint[] = [];
  if (mode === "convert") {
    for (const item of unlocked) weights.push(BigInt(item.current!));
    if (weights.every(weight => weight === 0n)) return blocked(items, { code: "noPositiveScores" });
  } else {
    const missing: string[] = [];
    const invalidWeights: string[] = [];
    for (const item of unlocked) {
      const weight = weightValue(item, mode);
      if (!weight.ok) (weight.reason === "missing" ? missing : invalidWeights).push(item.label);
      else weights.push(BigInt(weight.value));
    }
    if (missing.length) return blocked(items, { code: "missingWeights", items: missing, mode });
    if (invalidWeights.length) return blocked(items, { code: "invalidWeights", items: invalidWeights, mode });
  }
  const allocated = distribute(BigInt(units), weights);
  let unlockedIndex = 0;
  const proposed = items.map(item => {
    const next = item.locked ? item.current : Number(allocated[unlockedIndex++] * BigInt(step));
    return { ...item, next, changed: next !== item.current };
  });
  return { items: proposed, before: sumCurrent(items), after: target, locked: base.locked };
}

export function scoreUpdates(items: readonly ProposalItem[]): ScoreChange[] {
  const updates = new Map<string, {
    pointHundredths?: number; pointsLocked?: boolean;
    parts: { partId: string; pointHundredths?: number; pointsLocked?: boolean }[];
  }>();
  for (const item of items) {
    if (item.next === undefined) throw Error("Incomplete point plan");
    const entry = updates.get(item.nodeId) ?? { parts: [] };
    updates.set(item.nodeId, entry);
    if (item.partId) entry.parts.push({ partId: item.partId, pointHundredths: item.next, pointsLocked: item.locked });
    else {
      entry.pointHundredths = item.next;
      entry.pointsLocked = item.locked;
    }
  }
  return [...updates].map(([nodeId, entry]) => entry.parts.length
    ? { nodeId, parts: entry.parts }
    : { nodeId, pointHundredths: entry.pointHundredths, pointsLocked: entry.pointsLocked });
}
