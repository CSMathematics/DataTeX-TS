import { expect, it } from "vitest";
import {
  collectQuestions, proposeAllocation, proposeConversion, scoreUpdates, targetScopes,
  type FinalQuestion,
} from "./allocation";
import {
  applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft, type DocumentNode,
} from "./documentDraft";
import { mark, mergeNext, whole } from "./questionParts";

const node = (nodeId: string, patch: Partial<DocumentNode> = {}): DocumentNode => ({
  nodeId, kind: "exercise", title: nodeId, numbered: true, visible: true, children: [], ...patch,
});
const part = (partId: string, patch: Record<string, unknown> = {}) => ({
  partId, start: 0, end: 1, included: true, requires: [], ...patch,
});
const q = (key: string, current?: number, locked = false, estimatedMinutes?: number, difficulty?: number): FinalQuestion => ({
  key, nodeId: key, label: key, current, locked,
  profile: estimatedMinutes === undefined && difficulty === undefined ? undefined : { estimatedMinutes, difficulty },
});
const weights = (items: readonly { next?: number }[]) => items.map(item => item.next ?? -1);

it("collects visible final questions in print order and lists only visible topic targets", () => {
  const tree = [
    node("topic", { kind: "section", targetHundredths: 2500, children: [
      node("q1", { pointHundredths: 500, pointsLocked: true, resource: { database: "db", id: "s1", path: "1.tex", kind: "file" } }),
      node("q2", { resource: { database: "db", id: "s2", path: "2.tex", kind: "file" }, questions: {
        fingerprint: "a".repeat(64), parts: [
          part("p1", { pointHundredths: 300, pointsLocked: true }),
          part("p2"), part("p3", { included: false }),
        ],
      } }),
      node("hidden", { visible: false, pointHundredths: 100 }),
      node("prompt", { kind: "prompt", children: [node("q4")] }),
    ] }),
    node("hiddenTopic", { kind: "section", visible: false, targetHundredths: 1000 }),
  ];
  const labels = new Map([
    ["topic", "Α"], ["q1", "Α1"], ["q2", "Α2"], ["p1", "α)"], ["p2", "β)"],
    ["p3", "γ)"], ["hidden", "Α3"], ["q4", "Α4"],
  ]);
  const sources = new Map([
    ["s1", { metadata: { estimatedMinutes: 10, difficulty: 2 } }],
    ["s2", { metadata: { estimatedMinutes: 20, difficulty: 4 } }],
  ]);
  const all = collectQuestions(tree, labels, sources);
  expect(all.map(item => [item.key, item.current, item.locked, item.label])).toEqual([
    ["node:q1", 500, true, "Α1 · q1"],
    ["part:p1", 300, true, "Α2 · α) · q2"],
    ["part:p2", undefined, false, "Α2 · β) · q2"],
    ["node:q4", undefined, false, "Α4 · q4"],
  ]);
  expect(all[0].profile?.estimatedMinutes).toBe(10);
  expect(collectQuestions(tree, labels, sources, "topic")).toEqual(all);
  expect(collectQuestions(tree, labels, sources, "hiddenTopic")).toEqual([]);
  expect(collectQuestions([node("parent", { visible: false, children: tree })], labels, sources, "topic")).toEqual([]);
  expect(collectQuestions(tree, new Map()).slice(1, 3).map(item => item.label)).toEqual(["#1 · q2", "#2 · q2"]);
  expect(targetScopes(tree, labels)).toEqual([{ nodeId: "topic", target: 2500, label: "Α · topic" }]);
});

it("distributes equal units deterministically by print order and includes a floor remainder", () => {
  const items = [q("a"), q("b"), q("c")];
  const plan = proposeAllocation(items, 2000, 25, "equal");
  expect(plan.issue).toBeUndefined();
  expect(weights(plan.items)).toEqual([675, 675, 650]);
  expect(plan).toMatchObject({ before: 0, after: 2000, locked: 0 });
  expect(weights(proposeAllocation([q("c"), q("b"), q("a")], 1000, 1, "equal").items)).toEqual([334, 333, 333]);
});

it("uses integer time and difficulty weights and ignores missing weights on locked values", () => {
  const timed = [q("a", undefined, false, 10), q("b", undefined, false, 20), q("c", undefined, false, 30)];
  expect(weights(proposeAllocation(timed, 2000, 25, "time").items)).toEqual([325, 675, 1000]);
  const difficult = [q("a", undefined, false, undefined, 1), q("b", undefined, false, undefined, 3)];
  expect(weights(proposeAllocation(difficult, 2000, 25, "difficulty").items)).toEqual([500, 1500]);
  const lockedMissing = proposeAllocation([q("a", undefined, false, 10), q("fixed", 500, true)], 1000, 25, "time");
  expect(lockedMissing.issue).toBeUndefined();
  expect(weights(lockedMissing.items)).toEqual([500, 500]);
  const missing = proposeAllocation([q("a", undefined, false, 10), q("b")], 2000, 25, "time");
  expect(missing.issue).toEqual({ code: "missingWeights", items: ["b"], mode: "time" });
  expect(missing.items.every(item => item.next === undefined)).toBe(true);
  expect(proposeAllocation([q("a", undefined, false, 0)], 2000, 25, "time").issue)
    .toEqual({ code: "invalidWeights", items: ["a"], mode: "time" });
  expect(proposeAllocation([q("a", undefined, false, undefined, 6)], 2000, 25, "difficulty").issue)
    .toEqual({ code: "invalidWeights", items: ["a"], mode: "difficulty" });
});

it("keeps locked values unchanged and explains infeasible targets or locks", () => {
  const items = [q("a", 725, true), q("b"), q("c")];
  const plan = proposeAllocation(items, 2000, 25, "equal");
  expect(plan.issue).toBeUndefined();
  expect(weights(plan.items)).toEqual([725, 650, 625]);
  expect(plan.items[0].changed).toBe(false);
  expect(proposeAllocation([q("a", 710, true), q("b"), q("c")], 2000, 25, "equal").issue)
    .toEqual({ code: "lockedNotMultiple", items: ["a"], step: 25 });
  expect(proposeAllocation([q("a", 810, true), q("b", 515, true), q("c")], 2000, 25, "equal").issue)
    .toEqual({ code: "lockedNotMultiple", items: ["a", "b"], step: 25 });
  expect(proposeAllocation([q("a", 2500, true), q("b")], 2000, 25, "equal").issue)
    .toEqual({ code: "lockedExceeds", locked: 2500, target: 2000 });
  expect(proposeAllocation([q("a", 500, true), q("b", 500, true)], 2000, 25, "equal").issue)
    .toEqual({ code: "noUnlocked" });
  const exact = proposeAllocation([q("a", 500, true), q("b", 1500, true)], 2000, 25, "equal");
  expect(exact.issue).toBeUndefined();
  expect(exact.items.map(item => item.changed)).toEqual([false, false]);
  expect(proposeAllocation([q("a")], 2000, 30, "equal").issue).toEqual({ code: "targetNotMultiple", target: 2000, step: 30 });
  expect(proposeAllocation([q("a")], 0, 25, "equal").issue).toEqual({ code: "targetMissing" });
  expect(proposeAllocation([], 2000, 25, "equal").issue).toEqual({ code: "noQuestions" });
  expect(proposeAllocation([q("a", 500, true)], 1000, 25, "equal").issue).toEqual({ code: "noUnlocked" });
});

it("converts proportionally with declared largest-remainder rounding and locked values", () => {
  const equal = proposeConversion([q("a", 500), q("b", 500), q("c", 500), q("d", 500)], 10000, 25);
  expect(equal.issue).toBeUndefined();
  expect(weights(equal.items)).toEqual([2500, 2500, 2500, 2500]);
  expect(equal).toMatchObject({ before: 2000, after: 10000 });
  const rounded = proposeConversion([q("a", 100), q("b", 100), q("c", 100)], 10000, 25);
  expect(weights(rounded.items)).toEqual([3350, 3325, 3325]);
  const locked = proposeConversion([q("a", 500, true), q("b", 500), q("c", 500)], 10000, 25);
  expect(weights(locked.items)).toEqual([500, 4750, 4750]);
  expect(locked.after).toBe(10000);
  const zeros = proposeConversion([q("a", 1000), q("b", 0)], 2000, 25);
  expect(weights(zeros.items)).toEqual([2000, 0]);
  const missing = proposeConversion([q("a", 500), q("b")], 2000, 25);
  expect(missing.issue).toEqual({ code: "missingScores", items: ["b"] });
  expect(proposeConversion([q("a", 0), q("b", 0)], 2000, 25).issue).toEqual({ code: "noPositiveScores" });
  expect(proposeConversion([q("a", 310, true), q("b", 100)], 2000, 25).issue)
    .toMatchObject({ code: "lockedNotMultiple" });
  expect(proposeConversion([q("a", 5000, true), q("b", 100)], 2000, 25).issue)
    .toEqual({ code: "lockedExceeds", locked: 5000, target: 2000 });
  const same = proposeConversion([q("a", 500), q("b", 500)], 1000, 25);
  expect(same.items.every(item => !item.changed)).toBe(true);
});

it("applies a bulk score plan as one revision with persistent locks and one undo", () => {
  const draft = { ...createDocumentDraft("E"), type: "exam" as const, template: "exam", root: [
    node("topic", { kind: "section", targetHundredths: 2000, children: [
      node("one", { pointHundredths: 500, pointsLocked: true }),
      node("two", { questions: { fingerprint: "a".repeat(64), parts: [
        part("p1", { start: 0, end: 1, pointHundredths: 300 }), part("p2", { start: 1, end: 2, pointHundredths: 700 }),
      ] } }),
    ] }),
    node("untouched", { pointHundredths: 25 }),
  ] };
  const initial = startDraft(draft);
  const items = [
    q("one", 500, true), { ...q("p1", 300), nodeId: "two", partId: "p1" },
    { ...q("p2", 700), nodeId: "two", partId: "p2" },
  ];
  const plan = proposeAllocation(items, 2000, 25, "equal");
  expect(plan.issue).toBeUndefined();
  expect(weights(plan.items)).toEqual([500, 750, 750]);
  const updates = scoreUpdates(plan.items);
  expect(updates).toEqual([
    { nodeId: "one", pointHundredths: 500, pointsLocked: true },
    { nodeId: "two", parts: [
      { partId: "p1", pointHundredths: 750, pointsLocked: false },
      { partId: "p2", pointHundredths: 750, pointsLocked: false },
    ] },
  ]);
  const saved = applyDraftAction(initial, { type: "scores", changes: updates });
  expect(saved.current.revision).toBe(1);
  expect(saved.past).toEqual([initial.current]);
  expect(saved.future).toEqual([]);
  expect(saved.current.root[1]).toBe(initial.current.root[1]);
  const stored = parseDraft(serializeDraft(saved.current));
  expect(stored.root[1]).toEqual(initial.current.root[1]);
  expect(stored.root[0].children[0]).toMatchObject({ pointHundredths: 500, pointsLocked: true });
  expect(stored.root[0].children[1].questions?.parts.map(p => p.pointHundredths)).toEqual([750, 750]);
  expect(applyDraftAction(saved, { type: "undo" }).current.root).toBe(initial.current.root);
  expect(applyDraftAction(saved, { type: "undo" }).current.root).toEqual(draft.root);
  const redone = applyDraftAction(applyDraftAction(saved, { type: "undo" }), { type: "redo" });
  expect(redone.current.root).toEqual(saved.current.root);
  expect(applyDraftAction(saved, { type: "scores", changes: [] })).toBe(saved);
  expect(applyDraftAction(saved, { type: "scores", changes: updates })).toBe(saved);
  for (const invalid of [
    [{ nodeId: "unknown", pointHundredths: 100 }],
    [{ nodeId: "one", pointHundredths: 600, pointsLocked: true }],
    [{ nodeId: "one", pointHundredths: 600 }],
    [{ nodeId: "two", pointHundredths: 100 }],
    [{ nodeId: "one", pointHundredths: -1 }],
    [{ nodeId: "one", pointHundredths: 500, pointsLocked: true }, { nodeId: "one", pointsLocked: false }],
    [{ nodeId: "topic", pointsLocked: true }],
    [{ nodeId: "two", parts: [{ partId: "unknown", pointHundredths: 10 }] }],
    [{ nodeId: "topic", pointHundredths: 10 }],
  ]) {
    expect(() => applyDraftAction(initial, { type: "scores", changes: invalid })).toThrow();
  }
});

it("rejects stale score plans and requires explicit unlocking of a part", () => {
  const history = startDraft({ ...createDocumentDraft("E"), root: [
    node("hidden", { visible: false, children: [node("child")] }),
    node("q", { questions: { fingerprint: "a".repeat(64), parts: [
      part("locked", { pointsLocked: true, pointHundredths: 125 }),
      part("excluded", { included: false, start: 1, end: 2 }),
    ] } }),
  ] });
  const change = { partId: "locked", pointHundredths: 250 };
  for (const invalid of [
    { nodeId: "child", pointHundredths: 500 },
    { nodeId: "q", parts: [change] },
    { nodeId: "q", parts: [{ ...change, partId: "excluded" }] },
  ]) expect(() => applyDraftAction(history, { type: "scores", changes: [invalid] })).toThrow();
  const updated = applyDraftAction(history, { type: "scores", changes: [
    { nodeId: "q", parts: [{ ...change, pointsLocked: false }] },
  ] });
  expect(updated.current.root[1].questions?.parts[0]).toMatchObject({ pointHundredths: 250, pointsLocked: undefined });
  expect(() => applyDraftAction(history, { type: "scores", changes: [], scale: { total: 2000, step: 30 } })).toThrow();
});

it("keeps locks when splitting or merging and rejects locks without a score", () => {
  const original = { ...whole("ab")[0], pointHundredths: 125, pointsLocked: true };
  const split = mark([original], "ab", 1, 1, "split");
  expect(split.map(p => [p.pointHundredths, p.pointsLocked])).toEqual([[125, true], [undefined, undefined]]);
  const merged = mergeNext([split[0], { ...split[1], pointHundredths: 375 }], 0);
  expect(merged[0]).toMatchObject({ pointHundredths: 500, pointsLocked: true });
  const base = createDocumentDraft("E");
  for (const patch of [
    { ...node("q", { pointsLocked: true }) },
    { ...node("q", { pointHundredths: 100, pointsLocked: "yes" as unknown as boolean }) },
    { ...node("q", { questions: { fingerprint: "a".repeat(64), parts: [part("p", { pointsLocked: true })] } }) },
    { ...node("q", { questions: { fingerprint: "a".repeat(64), parts: [part("p", { pointHundredths: 100, pointsLocked: 1 as unknown as boolean })] } }) },
  ]) expect(() => parseDraft(serializeDraft({ ...base, root: [patch] }))).toThrow();
});
