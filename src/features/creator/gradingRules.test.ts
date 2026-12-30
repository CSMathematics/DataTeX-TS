import { expect, it } from "vitest";
import { presetAssessment } from "./assessment";
import { collectQuestions, reserveChoices } from "./allocation";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft, type DocumentNode } from "./documentDraft";
import { examLabels } from "./examStructure";
import { examStats } from "./ExamSummary";
import { analyzeRules, effectiveGrades, ruleItems, validRules, type GradingRules } from "./gradingRules";
import { gradeTree } from "./points";

const exercise = (nodeId: string, pointHundredths = 500): DocumentNode => ({
  nodeId, kind: "exercise", numbered: true, visible: true, title: nodeId, pointHundredths, children: [],
});
const ids = ["a", "b", "c", "d", "e"];
const root = [exercise("required"), ...ids.map(id => exercise(id)), exercise("extra", 225)];
const policy: GradingRules = {
  groups: [{ take: 3, ids }], bonus: ["extra"], wrong: 25, help: 50, floor: 0, cap: 2100,
  minutes: { required: 10, a: 12, b: 4, c: 8, d: 6, e: 10 },
};
const draft = { ...createDocumentDraft("T07"), root, assessment: presetAssessment("hourly", true),
  type: "exam" as const, template: "exam" };
function check(rules = policy, nodes = root) {
  const grades = gradeTree(nodes, 25);
  const items = ruleItems(nodes, grades, examLabels(nodes, true));
  const report = analyzeRules(draft, grades, items, rules);
  const adjusted = effectiveGrades(grades, items, rules, report);
  const stats = examStats({ ...draft, gradingRules: rules }, nodes.filter(n => n.visible), adjusted, items, report);
  return { ...report, grades: adjusted, stats };
}

it("T07 bounds all ten choices of three of five and keeps bonus and penalties separate", () => {
  const report = check();
  expect(report).toMatchObject({ min: 2000, max: 2000, bonus: 225, minimum: 0, maximum: 2100,
    shortest: 28, longest: 40, issues: [] });
  expect(report.grades.overall.total).toBe(2000);
  expect(report.stats).toMatchObject({ gap: 0, shortest: 28, longest: 40, unknownTime: 0, count: 0 });
  const choices = ids.flatMap((a, i) => ids.slice(i + 1).flatMap((b, j) =>
    ids.slice(i + j + 2).map(c => [a, b, c])));
  expect(choices).toHaveLength(10);
  const times = choices.map(choice => choice.reduce((sum, id) => sum + policy.minutes[id], 10));
  expect([report.shortest, report.longest]).toEqual([Math.min(...times), Math.max(...times)]);
  expect(check({ ...policy, floor: undefined, cap: undefined })).toMatchObject({ minimum: -300, maximum: 2225 });
  expect(check({ ...policy, floor: -50 }).minimum).toBe(-50);
});

it("detects unequal maxima, stale options, incompatible limits, missing time and overlong choices", () => {
  const changed = [root[0], exercise("a", 525), ...root.slice(2)];
  expect(check(policy, changed)).toMatchObject({ min: 2000, max: 2025, issues: ["unequal", "target"] });
  expect(check(policy, root.slice(1, -1)).issues).toContain("stale");
  expect(check(policy, [root[0], { ...root[1], numbered: false }, ...root.slice(2)]).issues).toContain("labels");
  expect(check(policy, [root[0], { ...root[1], visible: false }, ...root.slice(2)]).issues).toContain("stale");
  expect(check({ ...policy, minutes: { ...policy.minutes, a: 18 } }).issues).toEqual(["duration"]);
  expect(check({ ...policy, minutes: {} }).issues).toEqual(["time"]);
  expect(check({ ...policy, minutes: {} }).stats).toMatchObject({ shortest: undefined, longest: undefined, unknownTime: 6 });
  expect(check({ ...policy, cap: 1900 }).issues).toEqual(["cap"]);
  expect(check({ ...policy, cap: 2250 }).issues).toEqual(["cap"]);
  expect(check({ ...policy, help: 20 }).issues).toEqual(["scores"]);
});

it("summarises only visible occurrences, keeps zero and flags a partial time or an exceeded duration", () => {
  const zero = { ...exercise("zero", 0), estimatedMinutes: 0 };
  const missing = { ...exercise("missing"), pointHundredths: undefined };
  const timed = { ...exercise("timed", 2010), estimatedMinutes: 46 };
  const hidden = { ...exercise("hidden"), visible: false, children: [missing] };
  const nodes = [zero, timed, missing, { ...hidden, children: [exercise("child")] }];
  const grades = gradeTree(nodes, 25);
  const items = ruleItems(nodes, grades, new Map());
  const stats = examStats(draft, nodes.slice(0, 3), grades, items);
  expect(stats).toMatchObject({ gap: -10, shortest: undefined, longest: undefined, lowerBound: 46, unknownTime: 1,
    missing: [{ kind: "score", nodeId: "missing" }], firstTime: { kind: "minutes", nodeId: "missing" }, overTime: true });
  expect(stats.findings.map(f => f.key)).toEqual(["rules.issue.duration", "examSummary.offStep"]);
  expect(parseDraft(serializeDraft({ ...draft, root: [zero] })).root[0].estimatedMinutes).toBe(0);
  for (const estimatedMinutes of [-1, 0.1, 10081]) {
    expect(() => parseDraft(serializeDraft({ ...draft, root: [{ ...zero, estimatedMinutes }] }))).toThrow();
  }
});

it("reserves only K equal options, excludes bonus and protects cross-topic choices during allocation", () => {
  const all = collectQuestions(root, new Map());
  expect(reserveChoices(all, policy, 2000, 25, true)).toEqual({
    items: [{ ...all[0], profile: { estimatedMinutes: 10 } }], fixed: true, reserved: 1500, incompatible: false,
  });
  expect(reserveChoices(all.slice(0, 3), policy, 2000, 25, false).incompatible).toBe(true);
  expect(reserveChoices(all, policy, 10000, 25, true).incompatible).toBe(true);
  expect(reserveChoices(all, policy, 2000, 50, true).incompatible).toBe(true);
  expect(reserveChoices(all.slice(0, -1), policy, 2000, 25, true).incompatible).toBe(true);
});

it("combines independent groups and counts split exercises once in topic totals", () => {
  const split = { ...exercise("a", 750), questions: { fingerprint: "a".repeat(64), parts:
    [125, 375, 700].map((pointHundredths, i) => ({ partId: `p${i}`, start: i, end: i + 1,
      requires: [], included: i !== 2, pointHundredths })) } };
  const topic: DocumentNode = { ...exercise("topic"), kind: "section", pointHundredths: undefined,
    children: [root[0], split, ...root.slice(2)] };
  const report = check({ ...policy, groups: [{ take: 1, ids: ["a", "b"] }, { take: 2, ids: ["c", "d", "e"] }] }, [topic]);
  expect(report).toMatchObject({ min: 2000, max: 2000, shortest: 28, longest: 40, issues: [] });
  expect(report.grades.scores.get("topic")?.total).toBe(2000);
  expect(report.grades.scores.get("a")?.total).toBe(500);
  const partial = { ...split, estimatedMinutes: 9, questions: { ...split.questions, parts:
    split.questions.parts.map((p, i) => i ? { ...p, pointHundredths: undefined } : p) } };
  const grades = gradeTree([partial], 25);
  const stats = examStats(draft, [partial], grades, ruleItems([partial], grades, new Map()));
  expect(stats).toMatchObject({ shortest: 9, longest: 9, unknownTime: 0,
    missing: [{ kind: "score", nodeId: "a", partId: "p1" }] });
});

it("round-trips rules in one revision and rejects malformed or overlapping policies", () => {
  const saved = applyDraftAction(startDraft(draft), { type: "rules", rules: policy });
  expect(parseDraft(serializeDraft(saved.current)).gradingRules).toEqual(policy);
  expect(applyDraftAction(saved, { type: "undo" }).current.gradingRules).toBeUndefined();
  expect(applyDraftAction(saved, { type: "rules" }).current.gradingRules).toBeUndefined();
  for (const patch of [{ groups: [{ take: 0, ids }] }, { groups: [{ take: 5, ids }] },
    { groups: [{ take: 2, ids }, { take: 1, ids }] }, { bonus: ["a"] }, { bonus: ["x", "x"] },
    { minutes: { a: 0 } }, { minutes: { a: 2.5 } }, { floor: 5 }, { cap: -1 }, { help: null }, { wrong: 0 }]) {
    const gradingRules = { ...policy, ...patch };
    expect(validRules(gradingRules)).toBe(false);
    expect(() => parseDraft(serializeDraft({ ...draft, gradingRules: gradingRules as GradingRules }))).toThrow();
  }
});
