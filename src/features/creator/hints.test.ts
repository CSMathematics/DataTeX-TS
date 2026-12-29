import { expect, it } from "vitest";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import {
  buildHints, cleanLevels, copyHints, deductionText, hintTargets, parseDeduction, reviewHints, validHintOutput, validHints,
  type Hints,
} from "./hints";

const hash = (char: string) => char.repeat(64);
const draft = createDocumentDraft("A", { scope: "db", items: [{ id: "q", kind: "file", path: "q.tex", collection: "math" }] });
const node = draft.root[0];
const questions = { fingerprint: hash("b"), parts: [
  { partId: "a", start: 0, end: 1, included: true, requires: [] },
  { partId: "b", start: 1, end: 2, included: true, requires: [] },
] };

it("normalizes ordered levels and rejects gaps, oversize text and empty hints", () => {
  expect(cleanLevels(["  Idea ", " Tool ", " Step "])).toEqual(["Idea", "Tool", "Step"]);
  expect(cleanLevels(["Idea", "Tool", "  "])).toEqual(["Idea", "Tool"]);
  expect(cleanLevels(["Idea", "", "Step"])).toBeNull();
  expect(cleanLevels(["Idea", "x".repeat(2001)])).toBeNull();
  expect(cleanLevels(["", " "])).toBeNull();
  expect(() => buildHints(hash("a"), [{ origin: "manual", levels: ["Idea", "", "Step"] }])).toThrow("invalid_hints");
  expect(buildHints(hash("a"), [{ origin: "manual", levels: ["  "] }])).toBeUndefined();
});

it("validates target uniqueness and remaps hints on copy and source changes", () => {
  const hints: Hints = { fingerprint: hash("a"), groups: [
    { origin: "manual", levels: ["Root"] }, { partId: "b", origin: "library", levels: ["Idea", "Tool"] },
  ] };
  expect(validHints(hints, questions)).toBe(true);
  expect(validHints({ ...hints, groups: [...hints.groups, { origin: "manual", levels: ["Again"] }] }, questions)).toBe(false);
  expect(validHints({ ...hints, groups: [{ partId: "missing", origin: "manual", levels: ["Idea"] }] }, questions)).toBe(false);
  expect(validHints({ ...hints, groups: [{ partId: "a", origin: "manual", levels: ["Idea"] }] }, undefined)).toBe(false);

  expect(hintTargets(hints, questions).map(target => target.key)).toEqual(["", "a", "b"]);
  const changedQuestions = { ...questions, parts: questions.parts.map((p, i) => ({ ...p, partId: i ? "next-b" : "next-a" })) };
  expect(copyHints(hints, questions, changedQuestions)?.groups[1].partId).toBe("next-b");
  const reviewed = reviewHints(hints, { ...questions, parts: [questions.parts[0]] });
  expect(reviewed?.review).toBe(true);
  expect(reviewed?.groups).toEqual([hints.groups[0]]);
  expect(reviewHints({ ...hints, groups: [hints.groups[1]] }, undefined)).toBeUndefined();
});

it("applies hints and hint output as independent draft edits with one undo", () => {
  const hints: Hints = { fingerprint: hash("b"), groups: [{ origin: "manual", levels: ["Idea", "Tool"] }] };
  const base = parseDraft(serializeDraft({ ...draft, root: [{ ...node, kind: "exercise", questions, hints }] }));
  expect(base.root[0].hints).toEqual(hints);
  const start = startDraft(base);
  const duplicate = applyDraftAction(start, { type: "duplicate", nodeId: node.nodeId });
  expect(duplicate.current.root[1].hints).toEqual(hints);
  const removed = applyDraftAction(start, { type: "edit", nodeId: node.nodeId, changes: { questions: undefined } });
  expect(removed.current.root[0].hints?.review).toBe(true);
  expect(removed.current.root[0].questions).toBeUndefined();
  expect(applyDraftAction(removed, { type: "undo" }).current.root[0].hints).toEqual(hints);

  const configured = applyDraftAction(start, { type: "configure", title: "A", layout: "worksheet", engine: "auto",
    hintOutput: { mode: "booklet", layout: "worksheet", language: "en", deduction: 125 } });
  expect(configured.current.hintOutput).toEqual({ mode: "booklet", layout: "worksheet", language: "en", deduction: 125 });
  expect(parseDraft(serializeDraft(configured.current)).hintOutput?.deduction).toBe(125);
  const exam = applyDraftAction(configured, { type: "configure", title: "A", layout: "exam", engine: "auto",
    hintOutput: { mode: "guided", layout: "worksheet", language: "el" } });
  expect(exam.current.type).toBe("exam");
  expect(exam.current.hintOutput).toBeUndefined();
  expect(JSON.stringify(exam.current)).not.toContain("hintOutput");
  expect(() => parseDraft(JSON.stringify({ ...base, type: "exam", template: "exam",
    hintOutput: { mode: "guided", layout: "exam", language: "el" } }))).toThrow("Invalid document draft");
  expect(validHintOutput({ mode: "guided", layout: "exam", language: "el" }, "exam", "exam")).toBe(false);
  expect(validHintOutput({ mode: "guided", layout: "worksheet", language: "el" }, "worksheet", "exam")).toBe(false);
});

it("parses precise point deductions and keeps unknown separate from zero", () => {
  expect(parseDeduction("1,25")).toBe(125);
  expect(parseDeduction("10")).toBe(1000);
  expect(parseDeduction("0")).toBeNull();
  expect(parseDeduction("1.234")).toBeNull();
  expect(parseDeduction("10001")).toBeNull();
  expect(parseDeduction("-1")).toBeNull();
  expect(deductionText(125, true)).toBe("1,25");
  expect(deductionText(1000, false)).toBe("10");
  expect(deductionText(undefined)).toBe("");
  const parsed = parseDraft(serializeDraft({ ...draft, type: "worksheet", template: "worksheet",
    hintOutput: { mode: "guided", layout: "worksheet", language: "el" } }));
  expect(parsed.hintOutput?.deduction).toBeUndefined();
});
