import { expect, it } from "vitest";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { canToggle, mark, mergeNext, movePart, validQuestions, whole } from "./questionParts";

const body = "Κ😀\nΑ\nΒ\nΓ\nΩ";
const fingerprint = "a".repeat(64);
function partition() {
  const prompt = mark(whole(body), body, 0, 4, "prompt");
  const questions = mark(prompt, body, 10, 11, "ending");
  return mark(questions, body, 6, 8, "split");
}

it("isolates an excerpt, keeps the shared edges and handles UTF-16 boundaries", () => {
  const one = whole(body);
  expect(mark(one, body, 2, 2, "split")).toBe(one);
  expect(mark(one, body, 0, body.length, "prompt")).toBe(one);
  const parts = partition();
  expect(parts.map(p => body.slice(p.start, p.end))).toEqual(["Α\n", "Β\n", "Γ\n"]);
  const merged = mergeNext(parts, 0);
  expect(merged).toEqual([{ ...parts[0], end: 8 }, parts[2]]);
  const moved = movePart(parts, 0, 1);
  expect(moved).toEqual([parts[1], parts[0], parts[2]]);
  expect(mergeNext(moved, 0)).toBe(moved);
  const fullDocumentBody = "\nΚ\nΑ\nΩ\n";
  const prompt = mark(whole(fullDocumentBody), fullDocumentBody, 1, 3, "prompt");
  expect(mark(prompt, fullDocumentBody, 5, 6, "ending")[0]).toMatchObject({ start: 3, end: 5 });
});

it("prevents separating linked parts, skipping prerequisites and moving them after dependants", () => {
  const [a, b, c] = partition();
  const parts = [a, { ...b, requires: [a.partId] }, c];
  expect(canToggle(parts, a)).toBe(false);
  expect(canToggle(parts, parts[1])).toBe(true);
  expect(movePart(parts, 1, -1)).toBe(parts);
  expect(movePart(parts, 0, 1)).toBe(parts);
  expect(mergeNext(parts, 1)).toBe(parts);
  expect(mark(parts, body, 0, 5, "prompt")).toBe(parts);
  const pair = [{ ...a, end: 8 }, { ...c, requires: [a.partId] }];
  expect(mark(pair, body, 6, 6, "split")).toBe(pair);
  const off = parts.map(p => ({ ...p, included: p === c }));
  expect(canToggle(off, off[1])).toBe(false);
  expect(canToggle(off, off[2])).toBe(false);
  expect(validQuestions({ fingerprint, parts: off }, new Set())).toBe(true);
});

it("round-trips an occurrence, remaps duplicates and rejects malformed persisted ranges and cycles", () => {
  const [a, b, c] = partition();
  const questions = { fingerprint, parts: [a, { ...b, requires: [a.partId] }, c] };
  const initial = startDraft(createDocumentDraft("Θέματα"));
  const added = applyDraftAction(initial, { type: "add", node: { kind: "exercise", latex: body, questions } });
  const copied = applyDraftAction(added, { type: "duplicate", nodeId: added.current.root[0].nodeId });
  const restored = parseDraft(serializeDraft(copied.current));
  const [first, second] = restored.root;
  expect(first.questions).toEqual(questions);
  const parts = second.questions!.parts;
  expect(parts[0].partId).not.toBe(a.partId);
  expect(parts[1].requires).toEqual([parts[0].partId]);
  expect(applyDraftAction(copied, { type: "undo" }).current.root).toEqual(added.current.root);
  for (const bad of [{ start: 5 }, { start: 7 }, { start: -1 }, { included: 1 }, { requires: [c.partId] },
    { requires: [a.partId, a.partId] }, { partId: a.partId }, { partId: first.nodeId }]) {
    const invalid = { ...questions, parts: [a, { ...b, ...bad }, c] };
    expect(() => parseDraft(JSON.stringify({ ...restored, root: [{ ...first, questions: invalid }] }))).toThrow();
  }
});
