import { expect, it } from "vitest";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { cleanMethod, currentMethod, newMethod, preferred, validAnswers, type AnswerOption } from "./answers";
import { whole } from "./questionParts";

const draft = createDocumentDraft("A", { scope: "db", items: [{ id: "q", kind: "file", path: "q.tex", collection: "math" }] });
const node = draft.root[0];
const sourceHash = "a".repeat(64);
const answer: AnswerOption = {
  id: "s", ownerId: "q", kind: "proof", path: "s.tex", number: 1, title: "Proof", preferred: true,
  archived: false, finalized: true, hash: "b".repeat(64), content: "Private",
  metadata: { estimatedMinutes: 0, requiredConcepts: [" Όρια ", "Όρια", ""] },
};
const catalog = { sourceHash, source: "Q", items: [answer] };
const questions = { fingerprint: sourceHash, parts: whole("Q") };

it("suggests only one eligible preferred answer, respecting explicit removal and ambiguous sources", () => {
  expect(preferred(node, catalog)).toBe(answer);
  for (const patch of [{ archived: true }, { finalized: false }, { preferred: false }, { content: "" },
    { hash: null }, { ownerId: "other" }]) {
    expect(preferred(node, { ...catalog, items: [{ ...answer, ...patch }] })).toBeUndefined();
  }
  expect(preferred(node, { ...catalog, items: [answer, { ...answer, id: "second" }] })).toBeUndefined();
  for (const patch of [{ latex: "Q" }, { questions }, { answers: { sourceHash, methods: [] } },
    { resource: { ...node.resource!, snapshotId: "c".repeat(64) } }]) {
    expect(preferred({ ...node, ...patch }, catalog)).toBeUndefined();
  }
});

it("keeps the approved identity across renames while rejecting stale versions and invalid fields", () => {
  const method = cleanMethod(newMethod(answer));
  expect(method.estimatedMinutes).toBe(0);
  expect(method.requiredConcepts).toEqual(["Όρια"]);
  expect(method).not.toHaveProperty("content");
  expect(currentMethod(method, [{ ...answer, path: "moved.tex", preferred: false }])).toBe(true);
  for (const patch of [{ archived: true }, { finalized: false }, { ownerId: "other" }, { hash: sourceHash }]) {
    expect(currentMethod(method, [{ ...answer, ...patch }])).toBe(false);
  }
  expect(validAnswers({ sourceHash, methods: [method] })).toBe(true);
  for (const methods of [[method, method], [newMethod()], [{ ...method, estimatedMinutes: 1.5 }],
    [{ ...method, partId: "unknown" }], [{ ...method, text: "invalid" }], [{ ...method, hash: "wrong" }]]) {
    expect(validAnswers({ sourceHash, methods }, questions)).toBe(false);
  }
});

it("remaps answer targets on copy and flags changed prompts without mutating earlier choices", () => {
  const partId = questions.parts[0].partId;
  const answers = { sourceHash, methods: [{ ...cleanMethod(newMethod(answer)), partId }] };
  const saved = parseDraft(serializeDraft({ ...draft, root: [{ ...node, questions, answers }] }));
  const nodeId = node.nodeId;
  const copy = applyDraftAction(startDraft(saved), { type: "duplicate", nodeId });
  const duplicate = copy.current.root[1];
  expect(duplicate.answers!.methods[0].partId).toBe(duplicate.questions!.parts[0].partId);
  expect(duplicate.answers!.methods[0].partId).not.toBe(partId);
  const edit = applyDraftAction(copy, { type: "edit", nodeId, changes: { questions: undefined } });
  expect(edit.current.root[0].answers?.review).toBe(true);
  expect(edit.current.root[0].answers?.methods[0].partId).toBeUndefined();
  expect(edit.current.root[1]).toBe(duplicate);
  expect(applyDraftAction(edit, { type: "undo" }).current.root[0].answers).toEqual(answers);
  for (const action of [{ type: "edit", nodeId, changes: { latex: "changed" } },
    { type: "relink", nodeId, resource: { ...node.resource!, id: "new" } }] as const) {
    expect(applyDraftAction(copy, action).current.root[0].answers?.review).toBe(true);
  }
});
