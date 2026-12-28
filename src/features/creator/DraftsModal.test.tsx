import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DraftsModal from "./DraftsModal";
import { DraftOutput, type OutputHost } from "./DraftOutput";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { copyDraft, loadDraft, restoreDraft, saveDraft } from "./draftStorage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn() }));
vi.mock("../../components/database/ExercisePreview", () => ({
  ExercisePreview: ({ item, mode }: { item: { path: string }; mode: string }) => <div>{mode}:{item.path}</div>,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn() }));
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: { getState: () => ({ settings: {
    texEngine: { defaultEngine: "lualatex" }, compilation: { defaultFilePreamble: "builtin:article" },
  } }) },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "el" } }),
}));

const source = { id: "q", kind: "file", collection: "math", path: "α.tex", content_hash: null };
const basket = { scope: "db", items: [source] };
const fresh = () => createDocumentDraft("Φύλλο", basket);
const ipc = vi.mocked(invoke);
const plan = { revision: 0, fingerprint: "checked", parts: [source], dependencies: [], diagnostics: [], blocked: false };
function output(host: OutputHost = {}) {
  const onClose = vi.fn(), onCreated = vi.fn(), showReport = vi.fn();
  render(<MantineProvider env="test"><DraftOutput scope="db" draft={fresh()} disabled={false}
    collections={[{ name: "math", kind: "files", path: "/math" }]} run={task => task()}
    onCreated={onCreated} onClose={onClose} showReport={showReport} {...host}/></MantineProvider>);
  return { onClose, onCreated, showReport };
}

it("uses the chosen save path, allows cancellation and opens only a committed document", async () => {
  ipc.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan).mockResolvedValueOnce({ mode: "saved", path: "/out/α.tex" });
  vi.mocked(save).mockResolvedValueOnce(null).mockResolvedValueOnce("/out/α");
  const { onClose, onCreated } = output();
  fireEvent.click(screen.getByText("draftOutput.action.single"));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(onClose).not.toHaveBeenCalled();
  expect(ipc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("draftOutput.action.single"));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith("/out/α.tex"));
  expect(ipc).toHaveBeenLastCalledWith("draft_output_cmd", { request: expect.objectContaining({
    fingerprint: "checked", destination: { mode: "single", path: "/out/α.tex", collection: "math" },
  }) });
  expect(onClose).toHaveBeenCalledOnce();
});

it("requires a collection for multiple choices and retains the draft on an existing folder", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  ipc.mockResolvedValueOnce(plan).mockRejectedValueOnce("RESOURCE_EXISTS");
  vi.mocked(open).mockResolvedValueOnce("/shared");
  const { onClose, onCreated } = output({ collections: [{ name: "A", kind: "files" }, { name: "B", kind: "files" }] });
  fireEvent.click(screen.getByRole("textbox", { name: "draftOutput.destination" }));
  fireEvent.click(await screen.findByText("draftOutput.multiple"));
  const button = screen.getByRole("button", { name: "draftOutput.action.multiple" });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole("textbox", { name: "draftOutput.collection" }));
  fireEvent.click(await screen.findByText("B"));
  fireEvent.click(button);
  await screen.findByText("draftOutput.errors.RESOURCE_EXISTS");
  expect(ipc).toHaveBeenLastCalledWith("draft_output_cmd", { request: expect.objectContaining({
    destination: { mode: "multiple", folder: "/shared/Φύλλο", collection: "B" },
  }) });
  expect(onCreated).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("never edits on cancellation, changed input or a blocked analysis", async () => {
  const apply = vi.fn();
  const captureTarget = () => ({ destination: { mode: "insert" as const, path: "/x.tex", source: "α", start: 0, end: 2 }, apply });
  const result = { mode: "insert", body: "β", setup: { replacement: "\\usepackage{tikz}" } };
  ipc.mockResolvedValueOnce(plan).mockResolvedValueOnce(result)
    .mockResolvedValueOnce(plan).mockResolvedValueOnce(result).mockResolvedValueOnce({ ...plan, fingerprint: "later" })
    .mockResolvedValueOnce({ ...plan, blocked: true });
  vi.mocked(ask).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const { onClose, showReport } = output({ captureTarget });
  const click = () => fireEvent.click(screen.getByText("draftOutput.action.insert"));
  click();
  await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.stringContaining("tikz"), { kind: "warning" }));
  click();
  await screen.findByText("draftOutput.errors.draft_sources_changed");
  expect(showReport).toHaveBeenLastCalledWith(undefined);
  click();
  await screen.findByText("draftOutput.errors.draft_blocked");
  expect(ask).toHaveBeenCalledTimes(2);
  expect(apply).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("accepts imported resources with a null content hash, and creates independent copies", async () => {
  const saved = parseDraft(serializeDraft(fresh(), 10));
  expect(saved.root[0].resource?.fingerprint).toBeUndefined();
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload);
  const copy = await copyDraft("db", saved, "Άλλο φύλλο");
  expect(copy.id).not.toBe(saved.id);
  expect(copy.root).toEqual(saved.root);
  expect(copy.title).toBe("Άλλο φύλλο");
  expect(ipc).toHaveBeenCalledWith("save_draft_cmd", expect.objectContaining({ expected: null }));
});

it("restores by appending to the last acknowledged revision and checks identity on read and write", async () => {
  const current = { ...fresh(), revision: 6, savedAt: 123 };
  ipc.mockResolvedValueOnce(serializeDraft({ ...current, root: [], revision: 1 }))
    .mockImplementationOnce(async (_, args) => (args as { payload: string }).payload);
  const restored = await restoreDraft("db", current, 1);
  expect(restored).toMatchObject({ id: current.id, revision: 7, root: [] });
  expect(ipc).toHaveBeenLastCalledWith("save_draft_cmd", expect.objectContaining({ expected: 6 }));
  await expect(saveDraft("other", current, null)).rejects.toThrow("invalid_draft");
  expect(ipc).toHaveBeenCalledTimes(2);
  ipc.mockResolvedValueOnce(serializeDraft(current));
  await expect(loadDraft("db", current.id, 4)).rejects.toThrow("invalid_draft");
});

it("relinks or detaches a single occurrence and retains its sibling and undo", () => {
  const initial = fresh();
  const node = initial.root[0];
  const ref = { ...node.resource!, snapshotId: "hash" };
  const first = startDraft({ ...initial, root: [{ ...node, resource: ref }, { ...node, nodeId: "second" }] });
  const linked = applyDraftAction(first, { type: "relink", nodeId: node.nodeId,
    resource: { ...node.resource!, id: "new", path: "νέο.tex" } });
  expect(linked.current.root[0].resource?.snapshotId).toBeUndefined();
  expect(linked.current.root[1]).toBe(first.current.root[1]);
  const local = applyDraftAction(applyDraftAction(linked, { type: "undo" }),
    { type: "useSnapshot", nodeId: node.nodeId, latex: "κείμενο" });
  expect(local.current.root[0].resource).toBeUndefined();
  expect(local.current.root[0].latex).toBe("κείμενο");
  expect(applyDraftAction(local, { type: "undo" }).current.root).toEqual(first.current.root);
});

async function createInModal() {
  const onClose = vi.fn();
  render(<MantineProvider><DraftsModal {...basket} resources={[]} onClose={onClose}/></MantineProvider>);
  const name = screen.getByLabelText("creatorDrafts.name");
  await waitFor(() => expect(name).toBeEnabled());
  fireEvent.change(name, { target: { value: "Φύλλο" } });
  fireEvent.click(screen.getByText("creatorDrafts.fromBasket"));
  return onClose;
}

it("holds an uncommitted edit for retry and never announces a failed save as successful", async () => {
  ipc.mockResolvedValueOnce([]).mockRejectedValueOnce("disk full");
  const close = await createInModal();
  await screen.findByText("disk full");
  expect(screen.queryByText("creatorDrafts.saved")).toBeNull();
  vi.mocked(ask).mockResolvedValueOnce(false);
  fireEvent.click(screen.getByLabelText("common.close"));
  await waitFor(() => expect(ask).toHaveBeenCalled());
  expect(close).not.toHaveBeenCalled();
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source]);
  fireEvent.click(await screen.findByText("creatorDrafts.retry"));
  await screen.findByText("creatorDrafts.saved");
  const calls = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd");
  const ids = calls.map(([, args]) => parseDraft((args as { payload: string }).payload).id);
  expect(ids).toEqual([ids[0], ids[0]]);
});

it("autosaves additions against revision zero, and rescues a conflict as a copy", async () => {
  ipc.mockResolvedValueOnce([])
    .mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source]).mockRejectedValueOnce("draft_conflict");
  await createInModal();
  await screen.findByText("creatorDrafts.saved");
  fireEvent.click(screen.getByText("creatorDrafts.append"));
  await screen.findByText("creatorDrafts.conflict");
  expect(ipc).toHaveBeenLastCalledWith("save_draft_cmd", expect.objectContaining({ expected: 0 }));
  expect(screen.queryByText("creatorDrafts.saved")).toBeNull();
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source]);
  fireEvent.change(screen.getByLabelText("creatorDrafts.newName"), { target: { value: "Διάσωση" } });
  fireEvent.click(screen.getByText("creatorDrafts.saveAs"));
  await screen.findByText("Διάσωση");
  const last = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd")[2][1] as { payload: string; expected: null };
  expect(last.expected).toBeNull();
  const copy = parseDraft(last.payload);
  expect(new Set(copy.root.map(node => node.nodeId)).size).toBe(2);
});

it("checks the saved revision, focuses the matching occurrence and clears the report on edits", async () => {
  ipc.mockResolvedValueOnce([])
    .mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source]);
  await createInModal();
  await screen.findByText("creatorDrafts.saved");
  const current = parseDraft((ipc.mock.calls[1][1] as { payload: string }).payload);
  const origin = { nodeId: current.root[0].nodeId, path: "μέρος.tex", line: 12 };
  ipc.mockResolvedValueOnce({
    revision: 0, engine: "xelatex", packages: { tikz: [] }, definitions: {}, preamble: "\\documentclass{article}",
    dependencies: [{ path: "plot.png" }], diagnostics: [{ origin, code: "label", detail: "q:one" }],
  }).mockResolvedValueOnce([source]);
  fireEvent.click(screen.getByText("composition.check"));
  await screen.findByText(/q:one/);
  expect(ipc).toHaveBeenCalledWith("compose_draft_cmd", {
    scope: "db", id: current.id, revision: 0, defaultEngine: "lualatex", defaultPreamble: "builtin:article",
  });
  expect(screen.getByText(/μέρος.tex/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "1. α.tex" }));
  expect(document.activeElement?.id).toBe(`draft-node-${origin.nodeId}`);
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload);
  fireEvent.click(screen.getByText("database.basket.remove"));
  await screen.findByText("creatorDrafts.noItems");
  expect(screen.queryByText(/q:one/)).toBeNull();
  expect(screen.getByRole("button", { name: "composition.check" })).toBeDisabled();
});

it("rejects a stale composition result and leaves the saved draft intact", async () => {
  ipc.mockResolvedValueOnce([])
    .mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source])
    .mockResolvedValueOnce({ revision: 1 }).mockResolvedValueOnce([source]);
  await createInModal();
  await screen.findByText("creatorDrafts.saved");
  fireEvent.click(screen.getByText("composition.check"));
  await screen.findByText("creatorDrafts.conflict");
  expect(screen.queryByText("composition.clear")).toBeNull();
  expect(screen.getByText("creatorDrafts.saved")).toBeInTheDocument();
  expect(ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd")).toHaveLength(1);
});

const other = { ...source, id: "other", path: "β.tex" };
function workspace(initiallyExpanded = true) {
  const guard = { current: null };
  const onClose = vi.fn();
  const onExpand = vi.fn();
  const session = (expanded: boolean, changed = false) => <MantineProvider env="test">
    <DraftsModal {...basket} resources={[source, other].map(r => ({ ...r, content_hash: undefined }))} workspace={expanded} guard={guard}
      selection={[other, source]} changed={changed} onExpand={onExpand} onClose={onClose}/>
  </MantineProvider>;
  const result = render(session(initiallyExpanded));
  return { onClose, onExpand, guard, show: (changed = false) => result.rerender(session(true, changed)) };
}
async function createSelection() {
  const input = screen.getByLabelText("creatorDrafts.name");
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: "Δείγμα" } });
  fireEvent.click(screen.getByText("creator.fromSelection"));
}
function saveAndRead() {
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source, other]);
}
it("saves a named template without saving the draft until Apply, then reuses it with an empty root", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  ipc.mockResolvedValueOnce(["DejaVu Serif"]);
  fireEvent.click(screen.getByLabelText("creator.page.settings"));
  const dialog = within(screen.getByRole("dialog"));
  expect(host.guard.current).toBe("pending");
  expect(dialog.getByLabelText("creator.page.template")).toHaveValue("");
  fireEvent.change(dialog.getByLabelText("creator.page.template"), { target: { value: "exam" } });
  fireEvent.change(dialog.getByLabelText("creator.page.subject"), { target: { value: "Ανάλυση" } });
  fireEvent.click(dialog.getByText("creator.page.personal"));
  fireEvent.change(dialog.getByLabelText("creator.page.name"), { target: { value: "Γ2" } });
  fireEvent.click(dialog.getByText("creator.page.store"));
  await dialog.findByText("creator.page.saved");
  expect(ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd")).toHaveLength(1);
  fireEvent.click(dialog.getByText("common.cancel"));
  expect(host.guard.current).toBeNull();
  ipc.mockResolvedValueOnce([]);
  fireEvent.click(screen.getByLabelText("creatorDrafts.recent"));
  const picker = await screen.findByLabelText("creator.page.template");
  fireEvent.change(picker, { target: { value: "personal:Γ2" } });
  fireEvent.change(screen.getByLabelText("creatorDrafts.name"), { target: { value: "Νέο" } });
  ipc.mockImplementationOnce(async (_, args) => (args as { payload: string }).payload);
  fireEvent.click(screen.getByText("creatorDrafts.blank"));
  await screen.findByText("creatorDrafts.saved");
  const saved = parseDraft((ipc.mock.calls[ipc.mock.calls.length - 1][1] as { payload: string }).payload);
  expect(saved).toMatchObject({ title: "Νέο", type: "exam", root: [], settings: { subject: "Ανάλυση" } });
});

it("keeps the document plain until configured and validates page options before committing", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  ipc.mockResolvedValueOnce([]);
  fireEvent.click(screen.getByLabelText("creator.page.settings"));
  const dialog = within(screen.getByRole("dialog"));
  const change = (key: string, value: string) =>
    fireEvent.change(dialog.getByLabelText(`creator.page.${key}`, { selector: "input,select" }), { target: { value } });
  change("template", "notes");
  fireEvent.click(dialog.getByText("creator.page.page"));
  expect(dialog.getByLabelText("creator.page.left")).toHaveValue(24);
  change("left", "9");
  const save = await dialog.findByRole("button", { name: "common.save" });
  expect(save).toBeDisabled();
  change("left", "17");
  change("font", "DejaVu Serif");
  change("engine", "pdflatex");
  expect(save).toBeDisabled();
  change("engine", "xelatex");
  saveAndRead();
  fireEvent.click(save);
  await waitFor(() => expect(host.guard.current).toBeNull());
  const saves = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd");
  expect(saves).toHaveLength(2);
  expect(parseDraft((saves[1][1] as { payload: string }).payload)).toMatchObject({
    revision: 1, type: "notes", engine: "xelatex", settings: { font: "DejaVu Serif", margins: { left: 17 } },
  });
});
it("adds nested answer space, moves it out and undoes the move as one revision", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  fireEvent.click(screen.getByText("creator.addNode"));
  const dialog = within(screen.getByRole("dialog"));
  expect(host.guard.current).toBe("pending");
  expect(dialog.getByLabelText("creator.kind").children).toHaveLength(14);
  fireEvent.change(dialog.getByLabelText("creator.kind"), { target: { value: "answerSpace" } });
  fireEvent.change(dialog.getByLabelText("creator.position"), { target: { value: "child" } });
  fireEvent.change(dialog.getByLabelText("creator.pattern"), { target: { value: "grid" } });
  fireEvent.click(dialog.getByLabelText("creator.newPage"));
  const latest = () => {
    const saves = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd");
    return parseDraft((saves[saves.length - 1][1] as { payload: string }).payload);
  };
  async function commit(button: HTMLElement) {
    saveAndRead();
    fireEvent.click(button);
    await waitFor(() => expect(host.guard.current).toBeNull());
  }
  await commit(dialog.getByText("creator.add"));
  const added = latest().root[0].children[0];
  expect(added).toMatchObject({ kind: "answerSpace", answerStyle: "grid", answerRows: 5, newPage: true });
  expect(screen.getByText("creator.grid · 5")).toBeVisible();
  await commit(screen.getByLabelText("creator.outdent"));
  expect(latest().root[1]).toEqual(added);
  await commit(screen.getByLabelText("database.basket.undo"));
  expect(latest().root[0].children[0]).toEqual(added);
  expect(latest().revision).toBe(3);
});

it("edits a saved source locally, cancels cleanly and can return to the original", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  vi.mocked(readTextFile).mockResolvedValueOnce("Original");
  fireEvent.click(screen.getByText("creator.editNode"));
  fireEvent.click(screen.getByText("creator.editSource"));
  const body = await screen.findByDisplayValue("Original");
  expect(readTextFile).toHaveBeenCalledWith("β.tex");
  fireEvent.change(body, { target: { value: "New" } });
  fireEvent.click(screen.getByLabelText("creator.numbered"));
  saveAndRead();
  fireEvent.click(screen.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(screen.getByText("New")).toBeVisible();
  const draft = parseDraft((ipc.mock.calls[3][1] as { payload: string }).payload);
  expect(draft.root[0]).toMatchObject({ resource: { id: "other" }, latex: "New", numbered: false });
  expect(draft.root[1].latex).toBeUndefined();
  fireEvent.click(screen.getByText("creator.editNode"));
  fireEvent.click(screen.getByText("creator.resetSource"));
  fireEvent.click(screen.getByText("common.cancel"));
  expect(screen.getByText("New")).toBeVisible();
  expect(ipc).toHaveBeenCalledTimes(5);
  fireEvent.click(screen.getByText("creator.editNode"));
  fireEvent.click(screen.getByText("creator.resetSource"));
  saveAndRead();
  fireEvent.click(screen.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(screen.getByText("pdf:β.tex")).toBeVisible();
});
it("keeps the selected occurrence through code, document diagnostics, and library insertion", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  fireEvent.click(screen.getByLabelText("database.basket.next"));
  fireEvent.click(screen.getByText("LaTeX"));
  expect(screen.getByText("code:α.tex")).toBeInTheDocument();
  const draft = parseDraft((ipc.mock.calls[1][1] as { payload: string }).payload);
  expect(draft.root.map(n => n.resource?.id)).toEqual(["other", "q"]);
  const origin = { nodeId: draft.root[0].nodeId, path: other.path, line: 1 };
  ipc.mockResolvedValueOnce({ ...plan, parts: [{ ...origin, body: "Body" }], packages: {}, definitions: {},
    diagnostics: [{ origin, code: "label", detail: "q:one" }] }).mockResolvedValueOnce([other, source]);
  fireEvent.click(screen.getByText("composition.document"));
  fireEvent.click(screen.getByText("composition.check"));
  await screen.findByText("Body");
  fireEvent.click(screen.getByRole("button", { name: "1. β.tex" }));
  await screen.findByText("pdf:β.tex");
  fireEvent.click(screen.getByText("creator.library"));
  fireEvent.change(screen.getByLabelText("common.search"), { target: { value: "α" } });
  expect(screen.getByText("pdf:α.tex")).toBeInTheDocument();
  expect(ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd")).toHaveLength(1);
  saveAndRead();
  const center = screen.getByRole("region", { name: "database.basket.preview" });
  fireEvent.click(within(center).getByText("creator.add"));
  await screen.findByText("3/3 · α.tex");
  const saved = parseDraft((ipc.mock.calls[5][1] as { payload: string }).payload);
  expect(saved.root[2].nodeId).not.toBe(saved.root[1].nodeId);
  expect(saved.root[2].resource?.id).toBe("q");
});

it("expands quick drafts with undo intact and guards failed edits across a database switch", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace(false);
  await createSelection();
  await screen.findByText("creatorDrafts.saved");
  saveAndRead();
  fireEvent.click(screen.getByText("creatorDrafts.append"));
  await waitFor(() => expect(screen.getByText("database.basket.undo")).toBeEnabled());
  fireEvent.click(screen.getByText("Document Creator"));
  expect(host.onExpand).toHaveBeenCalledOnce();
  host.show();
  expect(screen.getByText("1/3 · β.tex")).toBeInTheDocument();
  ipc.mockRejectedValueOnce("disk full");
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await screen.findByText("disk full");
  expect(host.guard.current).toBe("pending");
  host.show(true);
  expect(screen.getByText("creatorDrafts.changed")).toBeInTheDocument();
  expect(screen.getByLabelText("creatorDrafts.recent")).toBeDisabled();
  expect(screen.queryByText("pdf:β.tex")).toBeNull();
  vi.mocked(ask).mockResolvedValueOnce(false);
  fireEvent.click(screen.getByLabelText("common.close"));
  await waitFor(() => expect(host.guard.current).toBe("pending"));
  expect(ask).toHaveBeenCalledWith("creatorDrafts.discard", { kind: "warning" });
  expect(host.onClose).not.toHaveBeenCalled();
  host.show();
  saveAndRead();
  fireEvent.click(screen.getByText("creatorDrafts.retry"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(screen.getByText("1/2 · β.tex")).toBeInTheDocument();
});

it("keeps the preview and keyboard selection when switching panels on a narrow screen", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.startsWith("(max-width:"), addEventListener() {}, removeEventListener() {},
  }));
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  expect(screen.queryAllByRole("complementary")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "creator.structure" }));
  const list = within(screen.getByRole("complementary"));
  const first = list.getByRole("button", { current: true });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  const second = list.getByRole("button", { current: true });
  expect(second).toHaveFocus();
  expect(second).toHaveTextContent("α.tex");
  fireEvent.click(second);
  const preview = screen.getByText("pdf:α.tex");
  fireEvent.click(screen.getByRole("button", { name: "creator.properties" }));
  expect(preview).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "creator.back" }));
  expect(preview).toBeVisible();
  expect(ipc).toHaveBeenCalledTimes(3);
});
