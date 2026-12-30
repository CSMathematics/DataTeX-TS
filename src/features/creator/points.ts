import type { Assessment } from "./assessment";
import type { DocumentNode } from "./documentDraft";

// Convert decimal text directly to integer hundredths, including comma input.
export function parsePoints(value: string) {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const points = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return points <= 1_000_000 ? points : null;
}

export function pointsText(hundredths: number | null | undefined, greek = true) {
  if (hundredths == null) return "";
  const amount = Math.abs(hundredths);
  const fraction = String(amount % 100).padStart(2, "0").replace(/0+$/, "");
  return `${hundredths < 0 ? "-" : ""}${Math.floor(amount / 100)}${fraction ? (greek ? "," : ".") + fraction : ""}`;
}

export function validPoints(value: unknown) {
  return value === undefined || typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000;
}

export function scaleOf(assessment?: Assessment) {
  const total = parsePoints(String(assessment?.totalPoints ?? 20));
  const step = parsePoints(String(assessment?.step ?? 0.25));
  return { total, step };
}

export const isTopic = (kind: string) => kind === "section" || kind === "subsection";

export interface Score {
  leaf: boolean;
  total: number;
  missing: number;
  offStep: number;
  count: number;
}

// Leaf status is structural. Hiding the last child must not reactivate an old score.
export function gradeTree(root: readonly DocumentNode[], step: number | null) {
  const scores = new Map<string, Score>();
  const empty = (): Score => ({ leaf: false, total: 0, missing: 0, offStep: 0, count: 0 });
  function visit(nodes: readonly DocumentNode[], parent: Score): boolean {
    let hasExercise = false;
    for (const node of nodes) {
      const score = empty();
      const nested = visit(node.children, score);
      const exercise = node.kind === "exercise";
      hasExercise ||= exercise || nested;
      score.leaf = exercise && !nested && !node.questions;
      function add(points?: number) {
        score.count++;
        if (points === undefined) score.missing++;
        else {
          score.total += points;
          if (step && points % step) score.offStep++;
        }
      }
      if (score.leaf) add(node.pointHundredths);
      for (const part of node.questions?.parts ?? []) {
        if (part.included) add(part.pointHundredths);
      }
      scores.set(node.nodeId, score);
      if (node.visible) {
        parent.total += score.total;
        parent.missing += score.missing;
        parent.offStep += score.offStep;
        parent.count += score.count;
      }
    }
    return hasExercise;
  }
  const overall = empty();
  visit(root, overall);
  return { scores, overall };
}
