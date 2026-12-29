import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { MistakeEditor } from "./MistakeEditor";
import { validMistakes, type Mistake, type Mistakes } from "./mistakes";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "el" } }),
}));

const resource = { id: "q", kind: "file", collection: "math", path: "q.tex" };
const draft = createDocumentDraft("A", { scope: "db", items: [resource] });
const node = draft.root[0];
const fingerprint = "b".repeat(64);
const entry: Mistake = { id: "one", kind: "procedural", origin: "manual", reviewed: true,
  wrong: "$x=3$", correct: "$x=1$", explanation: "Subtract", concept: "Equation", criterion: "K1" };
const catalog = { body: "AB", fingerprint, library: { fingerprint, revision: 3, entries: [entry] } };
const questions = { fingerprint, parts: [
  { partId: "a", start: 0, end: 1, included: true, requires: [] },
  { partId: "b", start: 1, end: 2, included: true, requires: [] },
] };
const activity = { mode: "choice", answer: "$x=1$", position: 1, language: "el", ids: ["one"] } as const;
const mistakes: Mistakes = { fingerprint, entries: [entry], activity: { ...activity, ids: ["one"] } };
const ipc = vi.mocked(invoke);
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("accepts private proposals but only selects reviewed and distinct answers", () => {
  const proposal = { ...entry, reviewed: false };
  expect(validMistakes({ fingerprint, entries: [proposal] })).toBe(true);
  expect(validMistakes({ ...mistakes, entries: [proposal] })).toBe(false);
  expect(validMistakes(mistakes)).toBe(true);
  for (const change of [{ ids: ["absent"] }, { ids: ["one", "one"] }, { answer: " $x=3$ " },
    { position: 2 }, { position: -1 }, { mode: "spot" }, { partId: "missing" }]) {
    expect(validMistakes({ ...mistakes, activity: { ...activity, ...change } })).toBe(false);
  }
  for (const change of [{ concept: " " }, { criterion: "X".repeat(501) }, { kind: "bad" },
    { explanation: "x".repeat(2001) }, { correct: "$x=3$" }]) {
    expect(validMistakes({ ...mistakes, entries: [{ ...entry, ...change }] })).toBe(false);
  }
  expect(validMistakes({ ...mistakes, entries: [entry, entry] })).toBe(false);
  expect(validMistakes({ ...mistakes, entries: Array.from({ length: 33 }, (_, i) => ({ ...entry, id: `${i}` })) })).toBe(false);
});

it("remaps question links on copy and keeps entries after editing or removing the target", () => {
  const targeted = { ...mistakes, activity: { ...mistakes.activity!, partId: "b" } };
  const base = parseDraft(serializeDraft({ ...draft, root: [{ ...node, questions, mistakes: targeted }] }));
  const start = startDraft(base);
  const copy = applyDraftAction(start, { type: "duplicate", nodeId: node.nodeId });
  const clone = parseDraft(serializeDraft(copy.current)).root[1];
  expect(clone.mistakes?.activity?.partId).toBe(clone.questions?.parts[1].partId);
  expect(clone.mistakes?.activity?.partId).not.toBe("b");
  const removed = applyDraftAction(start, { type: "edit", nodeId: node.nodeId, changes: { questions: undefined } });
  expect(removed.current.root[0].mistakes).toEqual({ fingerprint, review: true, entries: [entry] });
  expect(applyDraftAction(removed, { type: "undo" }).current.root[0].mistakes).toEqual(targeted);
  const edited = applyDraftAction(start, { type: "edit", nodeId: node.nodeId, changes: { latex: "new" } });
  expect(edited.current.root[0].mistakes).toEqual({ ...targeted, review: true });
  expect(() => parseDraft(serializeDraft({ ...draft, root: [{ ...node, mistakes: targeted }] }))).toThrow();
});

it("keeps local edits after a library conflict and revokes approval when editing", async () => {
  ipc.mockResolvedValueOnce(catalog).mockRejectedValueOnce("mistake_conflict");
  const close = vi.fn();
  render(<MantineProvider env="test"><MistakeEditor scope="db" resource={resource} onClose={close}/></MantineProvider>);
  const wrong = await screen.findByLabelText("mistakes.wrong");
  expect(screen.getByLabelText("mistakes.review")).toBeChecked();
  fireEvent.change(wrong, { target: { value: "New" } });
  expect(screen.getByLabelText("mistakes.review")).not.toBeChecked();
  fireEvent.click(screen.getByText("mistakes.saveLibrary"));
  await screen.findByText("mistakes.conflict");
  expect(wrong).toHaveValue("New");
  expect(close).not.toHaveBeenCalled();
  expect(ipc).toHaveBeenLastCalledWith("save_exercise_mistakes_cmd", {
    scope: "db", resourceId: "q", expected: 3, fingerprint, entries: [{ ...entry, wrong: "New", reviewed: false }],
  });
});

it("saves an empty revision after deleting the final library entry", async () => {
  ipc.mockResolvedValueOnce(catalog).mockResolvedValueOnce(null);
  const close = vi.fn();
  render(<MantineProvider env="test"><MistakeEditor scope="db" resource={resource} onClose={close}/></MantineProvider>);
  fireEvent.click(await screen.findByText("common.delete"));
  fireEvent.click(screen.getByText("mistakes.saveLibrary"));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(ipc).toHaveBeenLastCalledWith("save_exercise_mistakes_cmd", expect.objectContaining({ expected: 3, entries: [] }));
});

it("requires explicit selection and a distinct correct option for a copied mistake", async () => {
  ipc.mockResolvedValueOnce(catalog);
  const apply = vi.fn();
  render(<MantineProvider env="test"><MistakeEditor scope="db" node={node} exam disabled={false}
    onClose={vi.fn()} onApply={apply}/></MantineProvider>);
  fireEvent.click(await screen.findByText("mistakes.copy"));
  const mode = screen.getByLabelText("mistakes.activity");
  expect(mode).toHaveValue("none");
  expect(screen.getByText("mistakes.revision")).toBeDisabled();
  fireEvent.change(mode, { target: { value: "choice" } });
  const save = screen.getByText("mistakes.saveDraft").closest("button");
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText("$x=3$ · Equation"));
  const answer = screen.getByLabelText("mistakes.answer");
  fireEvent.change(answer, { target: { value: entry.wrong } });
  expect(save).toBeDisabled();
  fireEvent.change(answer, { target: { value: entry.correct } });
  fireEvent.change(screen.getByLabelText("mistakes.position"), { target: { value: "1" } });
  fireEvent.click(save!);
  expect(apply).toHaveBeenCalledWith({ ...mistakes, entries: [{ ...entry, origin: "library" }] });
  expect(ipc).toHaveBeenCalledOnce();
});

it("blocks stale library imports and requires fresh review of each draft selection", async () => {
  ipc.mockResolvedValueOnce({ ...catalog, fingerprint: "a".repeat(64),
    library: { ...catalog.library, entries: [{ ...entry, id: "another" }] } });
  const apply = vi.fn();
  render(<MantineProvider env="test"><MistakeEditor scope="db" node={{ ...node, mistakes }} exam={false}
    disabled={false} onClose={vi.fn()} onApply={apply}/></MantineProvider>);
  await screen.findByText("mistakes.stale");
  expect(screen.getByText("mistakes.copy").closest("button")).toBeDisabled();
  const save = screen.getByText("mistakes.saveDraft").closest("button")!;
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText("mistakes.review"));
  fireEvent.click(save);
  expect(apply).toHaveBeenCalledWith({ ...mistakes, fingerprint: "a".repeat(64) });
});
