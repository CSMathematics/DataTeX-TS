import type { ExerciseProfile } from "../../types/exerciseProfile";
import type { DocumentDraft, DocumentNode } from "./documentDraft";
import { gradeTree, scaleOf, validPoints } from "./points";

export type ChoiceGroup = { take: number; ids: string[] };
export type GradingRules = {
  groups: ChoiceGroup[];
  bonus: string[];
  minutes: Record<string, number>;
  wrong?: number;
  help?: number;
  floor?: number;
  cap?: number;
};

const id = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const object = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
const duration = (v: number) => Number.isInteger(v) && v > 0 && v <= 10080;
export const savedMinutes = (rules: GradingRules, key: string) =>
  Object.prototype.hasOwnProperty.call(rules.minutes, key) ? rules.minutes[key] : undefined;
export function validRules(value: unknown): value is GradingRules {
  const r = value as GradingRules;
  if (!object(r) || Object.keys(r).some(k => !["groups", "bonus", "minutes", "wrong", "help", "floor", "cap"].includes(k))
    || !Array.isArray(r.groups) || !Array.isArray(r.bonus) || !object(r.minutes)
    || !Object.entries(r.minutes).every(([key, n]) => id(key) && duration(n))
    || ![r.wrong, r.help, r.cap].every(n => n === undefined || validPoints(n) && !!n)
    || r.floor !== undefined && (!Number.isInteger(r.floor) || r.floor > 0 || r.floor < -1_000_000)) return false;
  const ids = new Set<string>();
  const unique = (key: string) => {
    if (!id(key) || ids.has(key)) return false;
    ids.add(key);
    return true;
  };
  return r.bonus.every(unique) && r.groups.every(g => object(g) && Object.keys(g).length === 2
    && Array.isArray(g.ids) && Number.isInteger(g.take) && g.take > 0 && g.take < g.ids.length
    && g.ids.every(unique));
}

export type RuleItem = {
  id: string; label: string; code?: string; points: number; missing: boolean; minutes?: number; parents: string[];
};
export function ruleItems(root: readonly DocumentNode[], grades: ReturnType<typeof gradeTree>,
  labels: ReadonlyMap<string, string>, sources?: ReadonlyMap<string, { metadata?: ExerciseProfile }>) {
  const items: RuleItem[] = [];
  function visit(nodes: readonly DocumentNode[], parents: string[]) {
    for (const n of nodes) {
      if (!n.visible) continue;
      const code = labels.get(n.nodeId);
      const score = grades.scores.get(n.nodeId)!;
      if (score.leaf || n.questions) {
        const parts = n.questions?.parts.filter(p => p.included) ?? [n];
        const points = parts.reduce((sum, p) => sum + (p.pointHundredths ?? 0), 0);
        const missing = parts.some(p => p.pointHundredths === undefined);
        const minutes = n.estimatedMinutes ?? (n.resource && sources?.get(n.resource.id)?.metadata?.estimatedMinutes);
        items.push({ id: n.nodeId, label: [code, n.title].filter(Boolean).join(" · ") || `#${items.length + 1}`,
          code, points, missing, parents, minutes: minutes === 0 || minutes && duration(minutes) ? minutes : undefined });
      }
      visit(n.children, [...parents, n.nodeId]);
    }
  }
  visit(root, []);
  return items;
}

// For independent choices, the k smallest and k largest values bound every subset exactly.
function range(values: number[], take: number) {
  values.sort((a, b) => a - b);
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  return { min: sum(values.slice(0, take)), max: sum(values.slice(-take)) };
}

export function analyzeRules(draft: DocumentDraft, grades: ReturnType<typeof gradeTree>, items: RuleItem[], rules: GradingRules) {
  const { step, total } = scaleOf(draft.assessment);
  const issues = new Set<string>();
  const byId = new Map(items.map(item => [item.id, item]));
  const optional = new Set([...rules.bonus, ...rules.groups.flatMap(g => g.ids)]);
  const codes = new Map<string, number>();
  for (const { code } of items) if (code) codes.set(code, (codes.get(code) ?? 0) + 1);
  for (const id of optional) {
    const item = byId.get(id);
    if (!item) issues.add("stale");
    else if (!item.code || codes.get(item.code) !== 1) issues.add("labels");
  }
  if (!step || !total || total % step || grades.overall.missing || grades.overall.offStep
    || [rules.wrong, rules.help, rules.floor, rules.cap].some(n => n !== undefined && n % step)) issues.add("scores");
  const extras = new Set(rules.bonus);
  const bonus = rules.bonus.reduce((sum, id) => sum + (byId.get(id)?.points ?? 0), 0);
  if (rules.bonus.some(id => !byId.get(id)?.points)) issues.add("bonus");
  const required = items.filter(item => !optional.has(item.id));
  const minutes = (item: RuleItem) => savedMinutes(rules, item.id) ?? 0;
  const missingTime = items.filter(i => !extras.has(i.id) && !minutes(i));
  if (rules.groups.length && missingTime.length) issues.add("time");
  let min = required.reduce((sum, item) => sum + item.points, 0), max = min;
  let shortest = required.reduce((sum, item) => sum + minutes(item), 0), longest = shortest;
  let count = required.length;
  const groups = rules.groups.map(group => {
    const members = group.ids.flatMap(id => byId.get(id) ?? []);
    const points = range(members.map(i => i.points), group.take);
    const time = range(members.map(minutes), group.take);
    if (points.min !== points.max) issues.add("unequal");
    min += points.min;
    max += points.max;
    shortest += time.min;
    longest += time.max;
    count += group.take;
    return { ...group, members, points, time };
  });
  if (min !== total || max !== total) issues.add("target");
  const limit = draft.assessment?.profile?.minutes;
  if (rules.groups.length && limit && longest > limit) issues.add("duration");
  if (rules.cap !== undefined && total && (rules.cap < total || rules.cap > total + bonus)) issues.add("cap");
  const minimum = Math.max(rules.floor ?? -Infinity, -count * ((rules.wrong ?? 0) + (rules.help ?? 0)));
  const maximum = Math.min(rules.cap ?? Infinity, max + bonus);
  return { min, max, bonus, minimum, maximum, shortest, longest, missingTime, groups, issues: [...issues] };
}

export type RuleReport = ReturnType<typeof analyzeRules>;

// Adjust container subtotals without changing the editable values on individual exercises.
export function effectiveGrades(grades: ReturnType<typeof gradeTree>, items: RuleItem[], rules: GradingRules, report: RuleReport) {
  const scores = new Map(grades.scores);
  const adjust = (parent: string, delta: number) => {
    const score = scores.get(parent)!;
    scores.set(parent, { ...score, total: score.total + delta });
  };
  const bonus = new Set(rules.bonus);
  for (const item of items) {
    if (bonus.has(item.id)) for (const parent of item.parents) adjust(parent, -item.points);
  }
  for (const { members, take } of report.groups) {
    const parents = new Map<string, number[]>();
    for (const item of members) for (const parent of item.parents) {
      const values = parents.get(parent) ?? [];
      values.push(item.points);
      parents.set(parent, values);
    }
    for (const [parent, values] of parents) {
      if (values.length > take) adjust(parent, range(values, take).max - values.reduce((a, b) => a + b, 0));
    }
  }
  return { scores, overall: { ...grades.overall, total: report.max } };
}
