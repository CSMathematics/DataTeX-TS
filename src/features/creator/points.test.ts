import { expect, it } from "vitest";
import { assessmentForm, presetAssessment, readAssessment, validAssessment } from "./assessment";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft, type DocumentNode } from "./documentDraft";
import { gradeTree, parsePoints, pointsText, scaleOf } from "./points";
import { mark, mergeNext, movePart, sameQuestions, whole } from "./questionParts";

const exercise = (nodeId: string, patch: Partial<DocumentNode> = {}): DocumentNode => ({
  nodeId, kind: "exercise", title: nodeId, numbered: true, visible: true, children: [], ...patch,
});
const questions = { fingerprint: "a".repeat(64), parts: [10, 20, 0, undefined, 900].map((pointHundredths, i) => ({
  partId: `p${i}`, start: i, end: i + 1, included: i !== 4, requires: [], pointHundredths,
})) };
const topic = exercise("A", { kind: "section", targetHundredths: 2500, children: [
  exercise("a", { pointHundredths: 1200, questions }),
  exercise("b", { pointHundredths: 2470, children: [exercise("space", { kind: "answerSpace" })] }),
  exercise("hidden", { visible: false, children: [exercise("x", { pointHundredths: 5000 })] }),
] });

it("parses exact hundredths and displays locale-specific decimal marks", () => {
  for (const n of [0, 1, 5, 10, 29, 100, 101, 3333, 999999, 1000000]) {
    for (const greek of [true, false]) expect(parsePoints(pointsText(n, greek))).toBe(n);
  }
  expect(parsePoints(" 03,50 ")).toBe(350);
  expect(pointsText(1000001)).toBe("10000,01");
  expect(pointsText(-105, false)).toBe("-1.05");
  for (const s of ["", "-1", "1.001", "10000,01", "1e2", "1,2.3", "1,"]) expect(parsePoints(s)).toBeNull();
});

it("requires a reachable scale and keeps incompatible old drafts readable", () => {
  const form = assessmentForm(presetAssessment("hourly", true), true);
  for (const points of ["10", "20", "100", "22,75"]) {
    const assessment = readAssessment({ ...form, points });
    expect(assessment).toBeDefined();
    expect(scaleOf(assessment)).toEqual({ total: parsePoints(points), step: 25 });
  }
  expect(readAssessment({ ...form, points: "0,87", step: "0.29" })).toMatchObject({ totalPoints: 0.87, step: 0.29 });
  for (const step of ["0", "0,001", "3", "21", "bad"]) expect(readAssessment({ ...form, step })).toBeUndefined();
  const old = { ...presetAssessment("hourly", true), totalPoints: 20.01 };
  expect(validAssessment(old)).toBe(true);
  expect(scaleOf(old)).toEqual({ total: 2001, step: 25 });
  expect(validAssessment({ ...old, step: 0.001 })).toBe(false);
});

it("sums only included leaves, distinguishes zero from blank and skips hidden branches", () => {
  const { overall, scores } = gradeTree([topic], 5);
  expect(scores.get("a")).toMatchObject({ total: 30, missing: 1, count: 4, leaf: false });
  expect(scores.get("b")?.leaf).toBe(true);
  expect(scores.get("A")).toEqual(overall);
  expect(overall).toEqual({ total: 2500, count: 5, missing: 1, offStep: 0, leaf: false });
  expect(gradeTree([topic], 25).overall.offStep).toBe(3);
  const nested = exercise("parent", { pointHundredths: 500, children: [
    exercise("prompt", { kind: "prompt", children: [{ ...topic, visible: false }] }),
  ] });
  expect(gradeTree([nested], 5).overall).toMatchObject({ total: 0, count: 0 });
});

it("counts a four-topic paper exactly once through copy, undo and reload", () => {
  const complete = { ...topic, children: [exercise("first", { pointHundredths: 725 }), exercise("second", { pointHundredths: 1775 })] };
  const paper = { ...createDocumentDraft("E"), type: "exam" as const, template: "exam",
    assessment: presetAssessment("panhellenic", true), root: [complete] };
  let history = startDraft(paper);
  for (let i = 0; i < 3; i++) history = applyDraftAction(history, { type: "duplicate", nodeId: "A" });
  const saved = parseDraft(serializeDraft(history.current));
  const grades = gradeTree(saved.root, 25);
  expect(grades.overall).toMatchObject({ total: 10000, missing: 0, offStep: 0, count: 8 });
  expect(saved.root.map(n => grades.scores.get(n.nodeId)?.total)).toEqual([2500, 2500, 2500, 2500]);
  expect(gradeTree(applyDraftAction(history, { type: "undo" }).current.root, 25).overall.total).toBe(7500);
  const moved = applyDraftAction(history, { type: "move", nodeId: "first", parentId: saved.root[1].nodeId });
  const changed = gradeTree(moved.current.root, 25);
  expect(changed.overall.total).toBe(10000);
  expect(changed.scores.get("A")?.total).toBe(1775);
  expect(changed.scores.get(saved.root[1].nodeId)?.total).toBe(3225);
  for (const patch of [{ targetHundredths: 1.1 }, { targetHundredths: -1 }, { kind: "exercise" }, { pointHundredths: 0 }]) {
    expect(() => parseDraft(serializeDraft({ ...paper, root: [{ ...topic, ...patch } as DocumentNode] }))).toThrow();
  }
});

it("keeps allocations with part IDs and never duplicates points on a split", () => {
  const parts = mark([{ ...whole("ab")[0], pointHundredths: 125 }], "ab", 1, 1, "split");
  expect(parts.map(p => p.pointHundredths)).toEqual([125, undefined]);
  const scored = [parts[0], { ...parts[1], pointHundredths: 375 }];
  expect(sameQuestions({ ...questions, parts }, { ...questions, parts: scored })).toBe(true);
  expect(movePart(scored, 1, -1)[0].pointHundredths).toBe(375);
  expect(mergeNext(scored, 0)[0].pointHundredths).toBe(500);
  const draft = createDocumentDraft("E");
  for (const pointHundredths of [0.2, -1, 1000001, NaN]) {
    const node = exercise("q", { questions: { ...questions, parts: [{ ...parts[0], pointHundredths }] } });
    expect(() => parseDraft(serializeDraft({ ...draft, root: [node] }))).toThrow();
  }
});
