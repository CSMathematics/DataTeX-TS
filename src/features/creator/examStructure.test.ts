import { expect, it } from "vitest";
import {
  applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft, type DocumentNode,
} from "./documentDraft";
import { examLabels, questionTypes } from "./examStructure";
import { mark, sameQuestions, whole } from "./questionParts";

function exercise(nodeId: string, changes: Partial<DocumentNode> = {}): DocumentNode {
  return { nodeId, title: nodeId, kind: "exercise", numbered: true, visible: true, children: [], ...changes };
}
const questions = {
  numberParts: true, fingerprint: "a".repeat(64),
  parts: ["1", "2", "3"].map((partId, i) => ({ partId, start: i, end: i + 1, included: i !== 1, requires: [] })),
};
const topic = exercise("group", { kind: "section", latex: "Shared", children: [
  exercise("hidden", { visible: false, children: [exercise("skipped")] }),
  exercise("prompt", { kind: "prompt", children: [exercise("one", { questions })] }),
  exercise("manual", { examLabel: "X" }), exercise("end"),
] });

it("numbers topics, grouped exercises and visible parts in print order", () => {
  const root = [topic, exercise("b"), exercise("c"), exercise("d")];
  expect(Object.fromEntries(examLabels(root, true))).toEqual({
    group: "Α", one: "Α1", "1": "α)", "3": "β)", manual: "X", end: "Α3", b: "Β", c: "Γ", d: "Δ",
  });
  expect(examLabels(root, false).get("3")).toBe("b)");
  expect(examLabels(Array.from({ length: 25 }, (_, i) => exercise(`n${i}`)), true).get("n24")).toBe("ΑΑ");
  expect(examLabels([{ ...topic, examLabel: "Q" }], true).get("one")).toBe("Q1");
  const unnumbered = [exercise("a"), exercise("skip", { numbered: false, questions }), exercise("b")];
  expect(Object.fromEntries(examLabels(unnumbered, true))).toEqual({ a: "Α", "1": "α)", "3": "β)", b: "Β" });
});

it("copies supported source suggestions once and drops the previous type on replacement", () => {
  const item = { id: "s", path: "s.tex", metadata: { questionType: "matching" } };
  const draft = createDocumentDraft("E", { scope: "db", items: [item] });
  item.metadata.questionType = "short";
  expect(draft.root[0].questionType).toBe("matching");
  const next = applyDraftAction(startDraft(draft), { type: "replaceExercise", nodeId: draft.root[0].nodeId,
    scope: "db", item: { id: "t", path: "t.tex", metadata: { questionType: "other" } } });
  expect(next.current.root[0].questionType).toBeUndefined();
  expect(applyDraftAction(next, { type: "undo" }).current.root[0].questionType).toBe("matching");
});

it("moves and appends into a group in one edit, preserving manual labels and source identity", () => {
  const draft = { ...createDocumentDraft("E"), root: [topic, exercise("second")] };
  const moved = applyDraftAction(startDraft(draft), { type: "move", nodeId: "second", parentId: "group", index: 0 });
  const labels = examLabels(moved.current.root, true);
  expect(labels.get("one")).toBe("Α2");
  expect(labels.get("manual")).toBe("X");
  expect(moved.current.root[0].children[0]).toBe(draft.root[1]);
  const basket = createDocumentDraft("", { scope: "db", items: ["a", "b"].map(id => ({ id, path: `${id}.tex`, collection: "x" })) });
  const added = applyDraftAction(moved, { type: "append", parentId: "group", nodes: basket.root });
  expect(added.current.root[0].children.slice(-2).map(n => n.resource?.id)).toEqual(["a", "b"]);
  expect(applyDraftAction(added, { type: "undo" }).current.root).toBe(moved.current.root);
  expect(applyDraftAction(moved, { type: "undo" }).current.root).toBe(draft.root);
});

it("keeps all six types and rejects invalid exam metadata on reload", () => {
  const draft = createDocumentDraft("Exam");
  const load = (node: DocumentNode) => parseDraft(serializeDraft({ ...draft, root: [node] })).root[0];
  for (const questionType of questionTypes) {
    const node = exercise("q", { questionType, examLabel: "A1", questions: { ...questions,
      parts: questions.parts.map(p => ({ ...p, questionType, examLabel: `${p.partId})` })) } });
    expect(load(node)).toEqual(node);
  }
  for (const change of [{ examLabel: "   " }, { examLabel: "A\n1" }, { examLabel: "x".repeat(41) },
    { questionType: "bad" }, { kind: "prompt", questionType: "short" }, { questions: { ...questions, numberParts: 1 } },
    { questions: { ...questions, parts: [{ ...questions.parts[0], questionType: "bad" }] } }]) {
    expect(() => load(exercise("q", change as Partial<DocumentNode>))).toThrow();
  }
});

it("keeps labels on the original part only and distinguishes relabeling from changed content", () => {
  const value = { ...whole("ab")[0], examLabel: "manual", questionType: "short" as const };
  const parts = mark([value], "ab", 1, 1, "split");
  expect(parts.map(p => p.examLabel)).toEqual(["manual", undefined]);
  expect(parts[1].questionType).toBe("short");
  expect(sameQuestions(questions, { ...questions, numberParts: false,
    parts: questions.parts.map(p => ({ ...p, examLabel: "α)" })) })).toBe(true);
  expect(sameQuestions(questions, { ...questions, parts: [...questions.parts].reverse() })).toBe(false);
});
