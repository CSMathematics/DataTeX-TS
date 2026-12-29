import { afterEach, expect, it } from "vitest";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import { defaults, personalTemplates, saveTemplate } from "./documentSettings";
import {
  applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft,
  type DraftAction, type DraftHistory,
} from "./documentDraft";

const item = { id: "q", title: "Εξίσωση", path: "/Συλλογή 1/α.tex", content_hash: "v1" };
const fixture = () => createDocumentDraft("Φύλλο 1", { scope: "math", items: [item, item] });
const apply = (history: DraftHistory, ...actions: DraftAction[]) => actions.reduce(applyDraftAction, history);

afterEach(() => {
  useInsertBasketStore.setState(useInsertBasketStore.getInitialState());
  localStorage.clear();
});

it("starts empty or captures an ordered basket independently of its later changes", () => {
  expect(createDocumentDraft("").root).toEqual([]);
  const basket = useInsertBasketStore.getState;
  basket().restore("math");
  basket().addMany([item, { id: "q2", path: "/β.tex" }]);
  const draft = createDocumentDraft("Φύλλο", basket());
  basket().move("q2", -1);
  basket().clear();
  expect(draft.root.map(n => n.resource?.id)).toEqual(["q", "q2"]);
  expect(draft.root[0].resource).toMatchObject({ database: "math", path: item.path });
  expect(draft.root[1].title).toBe("β.tex");
  expect(() => createDocumentDraft("", { scope: "", items: [item] })).toThrow(/database/);
});

it("keeps local edits separate for repeated occurrences of one resource", () => {
  const draft = fixture();
  const [a, b] = draft.root;
  expect(a.nodeId).not.toBe(b.nodeId);
  expect(a.resource).toEqual(b.resource);
  expect(a.resource?.fingerprint).toBe("v1");
  const edited = apply(startDraft(draft), { type: "edit", nodeId: b.nodeId, changes: { latex: "x=2" } });
  expect(edited.current.root[0]).toBe(a);
  expect(edited.current.root[1].latex).toBe("x=2");
  expect(b.latex).toBeUndefined();
  expect(edited.current.revision).toBe(1);
});

it("replaces only the exercise content and rejects invalid points and cross-database replacements", () => {
  const draft = fixture();
  const nodeId = draft.root[0].nodeId;
  const initial = apply(startDraft(draft),
    { type: "add", node: { kind: "answerSpace" }, parentId: nodeId },
    { type: "edit", nodeId, changes: { latex: "Local", pointHundredths: 0, visible: false } },
    { type: "edit", nodeId, changes: { answers: { sourceHash: "a".repeat(64), methods: [] },
      hints: { fingerprint: "a".repeat(64), groups: [{ origin: "manual", levels: ["Idea"] }] } } });
  const action = { type: "replaceExercise" as const, scope: "math", nodeId, item: { id: "b", path: "β.tex" } };
  expect(() => apply(initial, { ...action, scope: "other" })).toThrow();
  const next = apply(initial, action);
  const [first, second] = next.current.root;
  expect(first).toMatchObject({ nodeId, title: "β.tex", pointHundredths: 0, visible: false, children: initial.current.root[0].children });
  expect([first.answers, first.latex, first.hints]).toEqual([undefined, undefined, undefined]);
  expect(second).toBe(draft.root[1]);
  expect(apply(next, { type: "undo" }).current.root).toEqual(initial.current.root);
  for (const pointHundredths of [-1, 0.5, 1_000_001]) {
    expect(() => parseDraft(serializeDraft({ ...draft, root: [{ ...first, pointHundredths }] }))).toThrow();
  }
});

it("moves into a section, duplicates its subtree and restores every ID and position from storage", () => {
  const initial = startDraft(fixture());
  const [a, b] = initial.current.root;
  const added = apply(initial, { type: "add", node: { kind: "section", title: "Θέμα Α" }, index: 0 });
  const parentId = added.current.root[0].nodeId;
  const result = apply(added,
    { type: "move", nodeId: a.nodeId, parentId },
    { type: "move", nodeId: b.nodeId, parentId, index: 0 },
    { type: "duplicate", nodeId: parentId },
  );
  const [original, copy] = result.current.root;
  expect(original.children).toEqual([b, a]);
  expect(copy.children.map(node => node.resource)).toEqual([b.resource, a.resource]);
  const ids = result.current.root.flatMap(node => [node.nodeId, ...node.children.map(n => n.nodeId)]);
  expect(new Set(ids).size).toBe(6);
  const saved = { ...result.current, assessment: { totalPoints: 20, step: 0.25 } };
  localStorage.setItem("roundtrip", serializeDraft(saved, 123));
  const restored = startDraft(parseDraft(localStorage.getItem("roundtrip")!));
  expect(restored.current).toEqual({ ...saved, revision: 4, savedAt: 123 });
  expect(restored.past).toEqual([]);
  const moved = apply(restored, { type: "move", nodeId: parentId, index: 1 });
  expect(moved.current.root).toEqual([copy, original]);
  expect(moved.current.savedAt).toBeNull();
  expect(moved.current.revision).toBe(5);
});

it("undo and redo preserve node identity, advance revisions and discard abandoned branches", () => {
  const initial = startDraft(fixture());
  const nodeId = initial.current.root[0].nodeId;
  const copy = apply(initial, { type: "duplicate", nodeId });
  const removed = apply(copy, { type: "remove", nodeId });
  const undone = apply(removed, { type: "undo" });
  expect(undone.current.root).toEqual(copy.current.root);
  const redone = apply(undone, { type: "redo" });
  expect(redone.current.root).toEqual(removed.current.root);
  expect(redone.current.revision).toBe(4);
  const branched = apply(undone, { type: "edit", nodeId, changes: { title: "Νέα εκδοχή" } });
  expect(apply(branched, { type: "redo" })).toBe(branched);
  expect(apply(initial, { type: "undo" })).toBe(initial);
});

it("limits edit history and can revert an override without detaching the original source", () => {
  let state = startDraft(fixture());
  const { nodeId, resource } = state.current.root[0];
  for (let i = 0; i < 105; i++) {
    state = apply(state, { type: "edit", nodeId, changes: { latex: String(i) } });
  }
  expect(state.past).toHaveLength(100);
  expect(apply(state, { type: "edit", nodeId, changes: { latex: "104" } })).toBe(state);
  const reset = apply(state, { type: "edit", nodeId, changes: { latex: undefined } });
  const restored = parseDraft(serializeDraft(reset.current));
  expect(restored.root[0].resource).toEqual(resource);
  expect(restored.root[0].latex).toBeUndefined();
});

it("rejects orphaning, cycles and invalid indices without changing the prior snapshot", () => {
  const initial = startDraft(fixture());
  const [a, b] = initial.current.root;
  const nested = apply(initial, { type: "move", nodeId: b.nodeId, parentId: a.nodeId });
  for (const parentId of [a.nodeId, b.nodeId, "missing"]) {
    expect(() => apply(nested, { type: "move", nodeId: a.nodeId, parentId })).toThrow(/parent/);
  }
  for (const index of [-1, 0.5, 2]) {
    expect(() => apply(initial, { type: "move", nodeId: a.nodeId, index })).toThrow(/position/);
  }
  expect(() => apply(initial, { type: "remove", nodeId: "unknown" })).toThrow(/node/);
  expect(nested.current.root[0].children).toEqual([b]);
  expect(apply(nested, { type: "remove", nodeId: a.nodeId }).current.root).toEqual([]);
});

it("rejects damaged data, duplicate IDs across levels and unsupported schemas", () => {
  const draft = fixture();
  const node = draft.root[0];
  for (const data of [
    { schemaVersion: 2 }, { revision: -1 }, { engine: "custom" }, { root: {} },
    { root: [{ ...node, children: [node] }] }, { root: [{ ...node, resource: { id: "q" } }] },
    { root: [{ ...node, visible: "false" }] }, { assessment: { totalPoints: 20, step: 0 } },
  ]) {
    expect(() => parseDraft(JSON.stringify({ ...draft, savedAt: 123, ...data }))).toThrow();
  }
  expect(() => parseDraft("{")).toThrow();
});

it("round-trips layout settings and rejects malformed answer spaces", () => {
  const added = apply(startDraft(fixture()), { type: "add", node: {
    kind: "answerSpace", answerRows: 60, answerStyle: "grid", newPage: true,
  } });
  const { nodeId } = added.current.root[2];
  const updated = apply(added, { type: "edit", nodeId, changes: { answerRows: 3, answerStyle: "lines" } });
  const restored = parseDraft(serializeDraft(updated.current));
  expect(restored.root[2]).toMatchObject({ nodeId, answerRows: 3, answerStyle: "lines", newPage: true });
  expect(apply(updated, { type: "undo" }).current.root).toEqual(added.current.root);
  for (const changes of [{ answerRows: 0 }, { answerRows: 61 }, { answerRows: 1.2 }, { answerStyle: "bad" },
    { kind: "exercise" }, { showTitle: "false" }, { newPage: null }, { keepWithNext: 1 }]) {
    expect(() => parseDraft(JSON.stringify({ ...restored, root: [{ ...restored.root[2], ...changes }] }))).toThrow();
  }
});

it("preserves document settings and tree identity across edits, history and reload", () => {
  const initial = startDraft(fixture());
  const settings = { ...defaults("exam", "Όνομα"), subject: "Άλγεβρα", logoId: "logo" };
  const configured = apply(initial, { type: "configure", layout: "exam", title: "Τεστ", settings, engine: "xelatex" });
  expect(configured.current.root).toBe(initial.current.root);
  expect(parseDraft(serializeDraft(configured.current))).toMatchObject({
    type: "exam", template: "exam", settings, title: "Τεστ", revision: 1,
  });
  const undone = apply(configured, { type: "remove", nodeId: initial.current.root[0].nodeId }, { type: "undo" }, { type: "undo" });
  expect(undone.current).toEqual({ ...initial.current, revision: 4 });
  expect(apply(undone, { type: "redo" }).current).toEqual({ ...configured.current, revision: 5 });
  for (const bad of [{ font: "\\input{external}" }, { paper: "A0" }, { margins: { ...settings.margins, left: 3 } },
    { logoId: 5 }, { fontSize: 91 }, { pageNumbers: "true" }]) {
    expect(() => parseDraft(JSON.stringify({ ...configured.current, savedAt: 123, settings: { ...settings, ...bad } }))).toThrow();
  }
});

it("keeps personal templates database-local and independent of exercises and titles", () => {
  const template = { ...fixture(), name: "Τμήμα Β", layout: "notes" as const, settings: defaults("notes", "") };
  expect(saveTemplate("math", template)).toBe(true);
  expect(saveTemplate("math", { ...template, name: " Τμήμα Β " })).toBe(false);
  template.settings.subject = "Changed";
  expect(personalTemplates("math")).toEqual([{ name: "Τμήμα Β", layout: "notes", settings: defaults("notes", ""), engine: "auto" }]);
  expect(personalTemplates("different")).toEqual([]);
});
