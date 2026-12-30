import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DraftsModal from "./DraftsModal";
import { DraftOutput, type OutputHost } from "./DraftOutput";
import { DraftPreview } from "./DraftPreview";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { copyDraft, loadDraft, restoreDraft, saveDraft } from "./draftStorage";
import type { HintSource } from "./hints";
import { createDocumentDraft as makeDraft } from "./documentDraft";
import { defaults as defaultSettings } from "./documentSettings";
import { presetAssessment as preset } from "./assessment";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn() }));
vi.mock("../../components/database/ExercisePreview", () => ({
  ExercisePreview: ({ item, mode }: { item: { path: string }; mode: string }) => <div>{mode}:{item.path}</div>,
}));
vi.mock("../../components/database/PdfViewerContainer", () => ({
  PdfViewerContainer: ({ pdfPath, onPageCount }: { pdfPath: string; onPageCount?: (pages: number) => void }) =>
    <><div>{pdfPath}</div>{onPageCount && <button onClick={() => onPageCount(3)}>PDFium loaded</button>}</>,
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
  const onClose = vi.fn(), onCreated = vi.fn(), showReport = vi.fn(), onPdf = vi.fn();
  render(<MantineProvider env="test"><DraftOutput scope="db" draft={fresh()} disabled={false}
    collections={[{ name: "math", kind: "files", path: "/math" }]} run={task => task()}
    onCreated={onCreated} onClose={onClose} showReport={showReport} onPdf={onPdf} {...host}/></MantineProvider>);
  return { onClose, onCreated, showReport, onPdf };
}

it("labels exam exports with their edition and group, updates the default filename and sends the edition", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const base = makeDraft("Εξετάσεις");
  const draft = { ...base, type: "exam" as const, template: "exam",
    assessment: preset("hourly", true), settings: { ...defaultSettings("exam", ""), group: "Γ2" } };
  const ipcCalls: Array<[string, unknown]> = [];
  ipc.mockImplementation(async (command, args) => {
    ipcCalls.push([command, args]);
    if (command === "compose_draft_cmd") return { ...plan, revision: 0, fingerprint: "student" };
    return { mode: "saved", path: "/out/Εξετάσεις.tex" };
  });
  vi.mocked(save).mockResolvedValueOnce("/out/Εξετάσεις");
  const onPdf = vi.fn();
  render(<MantineProvider env="test"><DraftOutput scope="db" draft={draft} disabled={false}
    collections={[{ name: "math", kind: "files", path: "/math" }]} run={task => task()}
    showReport={vi.fn()} onClose={vi.fn()} onPdf={onPdf}/></MantineProvider>);
  expect(screen.getByLabelText("examOutput.edition")).toHaveValue("student");
  expect(screen.getByText("examOutput.label")).toBeVisible();
  const name = screen.getByRole("textbox", { name: "database.basket.newDoc.name" });
  expect(name).toHaveValue("Εξετάσεις - examOutput.files.student - Γ2");
  fireEvent.change(screen.getByLabelText("examOutput.edition"), { target: { value: "teacher" } });
  expect(name).toHaveValue("Εξετάσεις - examOutput.files.teacher - Γ2");
  fireEvent.click(screen.getByText("draftOutput.action.single"));
  await waitFor(() => expect(ipcCalls.some(([cmd]) => cmd === "draft_output_cmd")).toBe(true));
  const compose = ipcCalls.find(([cmd]) => cmd === "compose_draft_cmd");
  expect(compose?.[1]).toMatchObject({ edition: "teacher", scope: "db", revision: 0 });
  const output = ipcCalls.find(([cmd]) => cmd === "draft_output_cmd");
  expect(output?.[1]).toMatchObject({ request: { edition: "teacher", fingerprint: "student" } });
  expect(vi.mocked(save).mock.calls[0][0]?.defaultPath).toContain("Εξετάσεις - examOutput.files.teacher - Γ2");
});

it("defaults exam preview to the student paper and keeps the selected edition across tabs", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  let saved = "";
  const previewRequests: Array<{ request: Record<string, unknown> }> = [];
  ipc.mockImplementation(async (command, args) => {
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [source, other];
    if (command === "compose_draft_cmd") {
      const revision = saved ? parseDraft(saved).revision : 0;
      return { ...plan, revision, packages: {}, definitions: {}, engine: "xelatex" };
    }
    if (command === "draft_preview_cmd") {
      previewRequests.push(args as { request: Record<string, unknown> });
      return { pdfPath: "/exam.pdf", engine: "xelatex" };
    }
    return [];
  });
  vi.mocked(ask).mockResolvedValue(true);
  const host = workspace();
  await waitFor(() => expect(screen.getByLabelText("creator.page.template")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("creator.page.template"), { target: { value: "exam" } });
  await createSelection();
  await screen.findByText("pdf:β.tex");
  await waitFor(() => expect(host.guard.current).toBeNull());
  const idle = async () => waitFor(() => expect(host.guard.current).toBeNull());
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.preview" }));
  expect(screen.getByLabelText("examOutput.edition")).toHaveValue("student");
  expect(screen.getByText("examOutput.label")).toBeVisible();
  fireEvent.click(screen.getByText("draftPreview.refresh"));
  await waitFor(() => expect(previewRequests).toHaveLength(1));
  expect(previewRequests[0].request).toMatchObject({ edition: "student", trusted: true });
  fireEvent.change(screen.getByLabelText("examOutput.edition"), { target: { value: "teacher" } });
  expect(screen.getByLabelText("examOutput.edition")).toHaveValue("teacher");
  expect(screen.getByText("examOutput.label")).toBeVisible();
  fireEvent.click(screen.getByText("draftPreview.refresh"));
  await waitFor(() => expect(previewRequests).toHaveLength(2));
  expect(previewRequests[1].request).toMatchObject({ edition: "teacher", trusted: true });
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.compose" }));
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.preview" }));
  expect(screen.getByLabelText("examOutput.edition")).toHaveValue("teacher");
  await idle();
});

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
  vi.mocked(ask).mockResolvedValueOnce(true);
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
    rightsConfirmed: true, destination: { mode: "multiple", folder: "/shared/Φύλλο", collection: "B" },
  }) });
  expect(onCreated).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("keeps the editor closed when requested and never copies assets without rights approval", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  ipc.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan)
    .mockResolvedValueOnce({ mode: "saved", path: "/shared/Φύλλο/main.tex" });
  vi.mocked(open).mockResolvedValue("/shared");
  vi.mocked(ask).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const onRegistered = vi.fn();
  const { onClose, onCreated } = output({ onRegistered });
  fireEvent.click(screen.getByText("draftOutput.openEditor"));
  fireEvent.click(screen.getByRole("textbox", { name: "draftOutput.destination" }));
  fireEvent.click(await screen.findByText("draftOutput.multiple"));
  fireEvent.click(screen.getByText("draftOutput.action.multiple"));
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(ipc).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("draftOutput.action.multiple"));
  await screen.findByText("draftOutput.saved");
  expect(onRegistered).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(onCreated).not.toHaveBeenCalled();
});

it("saves a standalone PDF only after consent and opens it on demand without a collection", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  ipc.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan)
    .mockResolvedValueOnce({ mode: "pdf", path: "/shared/Α.pdf", pages: 2, log: "compiled" });
  vi.mocked(ask).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  vi.mocked(save).mockResolvedValue("/shared/Α");
  const { onClose, onCreated, onPdf } = output({ collections: [] });
  fireEvent.click(screen.getByRole("textbox", { name: "draftOutput.destination" }));
  fireEvent.click(await screen.findByText("draftOutput.pdf"));
  const button = screen.getByText("draftOutput.action.pdf");
  fireEvent.click(button);
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(vi.mocked(ask).mock.calls[0][0]).toContain("draftPreview.trust");
  expect(vi.mocked(ask).mock.calls[0][0]).toContain("draftOutput.rights");
  expect(onPdf).not.toHaveBeenCalled();
  expect(ipc).toHaveBeenCalledOnce();
  fireEvent.click(button);
  await screen.findByText("draftOutput.saved");
  expect(onPdf).toHaveBeenCalledWith({ exportedPath: "/shared/Α.pdf", pages: 2, revision: 0, fingerprint: "checked" });
  expect(ipc).toHaveBeenLastCalledWith("draft_output_cmd", { request: expect.objectContaining({
    rightsConfirmed: true, fingerprint: plan.fingerprint,
    destination: { mode: "pdf", path: "/shared/Α.pdf", trusted: true, compilationId: expect.any(String) },
  }) });
  expect(onClose).not.toHaveBeenCalled();
  expect(onCreated).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("draftOutput.openPdf"));
  expect(await within(screen.getByRole("dialog")).findByText("/shared/Α.pdf", { selector: "div" })).toBeVisible();
});

it("cancels the PDF compiler and displays failed builds without reporting success", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.mocked(ask).mockResolvedValue(true);
  vi.mocked(save).mockResolvedValue("/tmp/out.PDF");
  let stop!: (error: string) => void;
  ipc.mockResolvedValueOnce(plan).mockImplementationOnce(() => new Promise((_, reject) => { stop = reject; }))
    .mockImplementationOnce(async () => { stop("Compilation stopped by user"); })
    .mockResolvedValueOnce(plan).mockResolvedValueOnce({ mode: "pdf", path: null, error: "Bad macro", log: "line 3" });
  output();
  fireEvent.click(screen.getByRole("textbox", { name: "draftOutput.destination" }));
  fireEvent.click(await screen.findByText("draftOutput.pdf"));
  fireEvent.click(screen.getByText("draftOutput.action.pdf"));
  fireEvent.click(await screen.findByText("common.cancel"));
  const args = ipc.mock.calls[1][1] as { request: { destination: { compilationId: string } } };
  expect(ipc).toHaveBeenLastCalledWith("stop_compile", { compilationId: args.request.destination.compilationId });
  fireEvent.click(await screen.findByText("draftOutput.action.pdf"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Bad macro");
  fireEvent.click(screen.getByText("draftPreview.log"));
  expect(screen.getByText("line 3")).toBeVisible();
  expect(screen.queryByText("draftOutput.saved")).toBeNull();
});

it("never edits on cancellation, changed input or a blocked analysis", async () => {
  const apply = vi.fn();
  const captureTarget = () => ({ destination: { mode: "insert" as const, path: "/x.tex", source: "α", start: 0, end: 2 },
    current: () => true, watch: () => vi.fn(), apply });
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
it("edits points on the clicked occurrence, replaces it in place, undoes and opens draft history", async () => {
  let saved = "";
  ipc.mockImplementation(async (command, args) => {
    if (command === "list_drafts_cmd") return saved ? [JSON.parse(saved)] : [];
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [source, other];
    if (command === "compose_draft_cmd") return { ...plan, revision: JSON.parse(saved).revision,
      packages: {}, definitions: {}, engine: "lualatex" };
    throw Error(`unexpected ${command}`);
  });
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  const action = async (label: string) => {
    await waitFor(() => expect(host.guard.current).toBeNull());
    fireEvent.click(screen.getByLabelText("exerciseMenu.actions · α.tex"));
    fireEvent.click(within(await screen.findByRole("menu")).getByText(label));
  };
  await action("creator.editNode");
  const dialog = within(await screen.findByRole("dialog"));
  const input = dialog.getByLabelText("exerciseMenu.points");
  fireEvent.change(input, { target: { value: "2.345" } });
  expect(dialog.getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(input, { target: { value: "2,25" } });
  fireEvent.click(dialog.getByText("common.save"));
  const [a, b] = parseDraft(saved).root;
  expect(a.pointHundredths).toBeUndefined();
  expect(b.pointHundredths).toBe(225);
  await action("exerciseMenu.replace");
  const picker = within(await screen.findByRole("dialog"));
  expect(picker.getByText("pdf:β.tex")).toBeInTheDocument();
  fireEvent.click(picker.getByRole("button", { name: "exerciseMenu.replace" }));
  expect(parseDraft(saved).root).toEqual([a, { ...b, title: a.title, resource: a.resource }]);
  await waitFor(() => expect(host.guard.current).toBeNull());
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  expect(parseDraft(saved).root).toEqual([a, b]);
  await action("composition.check");
  await screen.findByText(/composition.clear/);
  await action("exerciseMenu.draftHistory");
  await screen.findByText("creatorDrafts.restoreHint");
});

it("splits an occurrence in one edit, protects dependencies and explicitly remaps a changed body", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  const latest = () => {
    const saves = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd");
    return parseDraft((saves[saves.length - 1][1] as { payload: string }).payload);
  };
  async function editor(body: string, fingerprint: string) {
    ipc.mockResolvedValueOnce({ body, fingerprint });
    fireEvent.click(screen.getByRole("button", { name: /^questions.title/ }));
    const dialog = within(screen.getByRole("dialog"));
    const input = await dialog.findByLabelText("questions.body") as HTMLTextAreaElement;
    expect(input).toHaveValue(body);
    expect(host.guard.current).toBe("pending");
    const mark = (start: number, end: number, key: string) => {
      input.setSelectionRange(start, end);
      fireEvent.click(dialog.getByRole("button", { name: new RegExp(`^questions.${key}`) }));
    };
    return { dialog, mark };
  }
  const { dialog, mark } = await editor("Κ\nΑ\nΒ\nΩ", "a".repeat(64));
  mark(0, 2, "prompt");
  mark(6, 7, "ending");
  mark(4, 4, "split");
  fireEvent.click(dialog.getByText(/questions.requires/));
  fireEvent.click(dialog.getByLabelText("questions.part 1"));
  expect(dialog.getByLabelText("creator.visible · questions.part 1")).toBeDisabled();
  expect(dialog.getByLabelText("creator.up · questions.part 2")).toBeDisabled();
  expect(latest().revision).toBe(0);
  saveAndRead();
  fireEvent.click(dialog.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  const saved = latest();
  expect(saved.revision).toBe(1);
  const [a, b] = saved.root[0].questions!.parts;
  expect(b.requires).toEqual([a.partId]);
  expect(saved.root[1].questions).toBeUndefined();
  const changed = await editor("Κ\nΑα\nΒ\nΩ", "b".repeat(64));
  const approve = changed.dialog.getByText("questions.approve").closest("button");
  expect(approve).toBeDisabled();
  changed.mark(2, 5, "map");
  changed.mark(4, 7, "map");
  expect(changed.dialog.getByText("questions.mapError")).toBeInTheDocument();
  changed.mark(5, 7, "map");
  expect(approve).toBeEnabled();
  expect(latest().revision).toBe(1);
  saveAndRead();
  fireEvent.click(approve!);
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(latest().root[0].questions).toEqual({
    fingerprint: "b".repeat(64), parts: [{ ...a, end: 5 }, { ...b, start: 5, end: 7 }],
  });
  saveAndRead();
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(latest().root).toEqual(saved.root);
  const reopened = await editor("Κ\nΑ\nΒ\nΩ", "a".repeat(64));
  fireEvent.click(reopened.dialog.getByText("questions.reset"));
  expect(reopened.dialog.getByText("questions.resetHint")).toBeVisible();
  fireEvent.click(reopened.dialog.getByText("questions.discard"));
  fireEvent.click(reopened.dialog.getByText("common.cancel"));
  expect(latest().root).toEqual(saved.root);
  const reset = await editor("Κ\nΑ\nΒ\nΩ", "a".repeat(64));
  fireEvent.click(reset.dialog.getByText("questions.reset"));
  fireEvent.click(reset.dialog.getByText("questions.discard"));
  saveAndRead();
  fireEvent.click(reset.dialog.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(latest().root[0].questions).toBeUndefined();
  expect(latest().root[0].resource).toEqual(saved.root[0].resource);
});
it("selects methods per occurrence, links another exercise and requires review after a change", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const answer = { id: "a", ownerId: other.id, title: "A", kind: "solution", number: 1, preferred: true,
    finalized: true, archived: false, content: "Private", hash: "a".repeat(64), metadata: { estimatedMinutes: 0 } };
  const proof = { ...answer, id: "b", title: "B", ownerId: source.id, kind: "proof", content: "Proof" };
  const catalog = { source: "Q", sourceHash: "b".repeat(64), items: [answer, { ...answer, id: "c", archived: true }] };
  const latest = () => {
    const calls = ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd");
    return parseDraft((calls[calls.length - 1][1] as { payload: string }).payload);
  };
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  ipc.mockResolvedValueOnce(catalog);
  fireEvent.click(screen.getByText("answers.title"));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByDisplayValue("Private");
  expect(dialog.getAllByRole("checkbox")[0]).toBeChecked();
  expect(dialog.getAllByRole("checkbox")[1]).toBeDisabled();
  expect(dialog.getByLabelText("exerciseProfile.estimatedMinutes")).toHaveValue("0");
  fireEvent.change(dialog.getByLabelText("answers.grade"), { target: { value: "Γ" } });
  ipc.mockResolvedValueOnce({ ...catalog, items: [proof, answer] });
  fireEvent.click(dialog.getByRole("textbox", { name: "answers.owner" }));
  fireEvent.click(await screen.findByRole("option", { name: "α.tex" }));
  fireEvent.click(await dialog.findByRole("checkbox", { name: /solution.proof/ }));
  fireEvent.click(dialog.getByText("answers.addShort"));
  expect(dialog.getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(dialog.getByRole("textbox", { name: /answers.short/ }), { target: { value: "42" } });
  saveAndRead();
  ipc.mockResolvedValueOnce([]);
  fireEvent.click(dialog.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  const saved = latest();
  expect(saved.revision).toBe(1);
  expect(saved.root[0].answers?.methods).toMatchObject([
    { id: "a", solutionGrade: "Γ", estimatedMinutes: 0 }, { kind: "proof", ownerId: "q" }, { kind: "short", text: "42" },
  ]);
  expect(saved.root[1].answers).toBeUndefined();
  expect(JSON.stringify(saved)).not.toContain("Private");
  ipc.mockResolvedValueOnce([source, other]).mockResolvedValueOnce([saved.root[0].nodeId]);
  fireEvent.click(screen.getByText("composition.document"));
  fireEvent.click(screen.getByText("creatorDrafts.refresh"));
  await screen.findAllByText("answers.review");
  ipc.mockResolvedValueOnce({ ...catalog, sourceHash: "d".repeat(64), items: [{ ...answer, hash: "e".repeat(64) }, proof] });
  fireEvent.click(screen.getByText(/^answers.title/));
  const review = within(await screen.findByRole("dialog"));
  expect((await review.findByText("questions.approve")).closest("button")).toBeDisabled();
  ipc.mockResolvedValueOnce("Previous");
  fireEvent.click(review.getByText("answers.previous"));
  await review.findByDisplayValue("Previous");
  fireEvent.click(review.getByText("answers.accept"));
  expect(review.getByText("questions.approve").closest("button")).toBeEnabled();
  fireEvent.click(review.getByText("common.cancel"));
  expect(latest()).toEqual(saved);
});
it("flags a changed mistake source on open and saves the reviewed occurrence", async () => {
  const initial = fresh();
  const node = initial.root[0];
  const entry = { id: "m", origin: "library" as const, kind: "notation" as const, wrong: "bad",
    correct: "good", explanation: "reason", concept: "C", criterion: "K", reviewed: true };
  const old = { ...initial, root: [{ ...node, mistakes: { fingerprint: "a".repeat(64), entries: [entry] } }] };
  let saved = serializeDraft(old);
  ipc.mockImplementation(async (command, args) => {
    if (command === "list_drafts_cmd") return [JSON.parse(saved)];
    if (command === "load_draft_cmd") return saved;
    if (command === "draft_sources_cmd") return [source];
    if (command === "creator_mistake_reviews_cmd") return JSON.parse(saved).revision ? [] : [node.nodeId];
    if (command === "mistake_source_cmd") return { body: "Changed", fingerprint: "b".repeat(64) };
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    throw Error(`unexpected ${command}`);
  });
  const host = workspace();
  fireEvent.click(await screen.findByText("creatorDrafts.open"));
  await screen.findByText("mistakes.reviewShort");
  await waitFor(() => expect(host.guard.current).toBeNull());
  fireEvent.click(screen.getByText(/^mistakes.title/));
  const dialog = within(await screen.findByRole("dialog"));
  const review = await dialog.findByLabelText("mistakes.review");
  expect(review).not.toBeChecked();
  fireEvent.click(review);
  fireEvent.click(dialog.getByText("mistakes.saveDraft"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  expect(parseDraft(saved).root[0].mistakes).toEqual({ fingerprint: "b".repeat(64), entries: [entry] });
  expect(screen.queryByText("mistakes.reviewShort")).toBeNull();
});

it("imports library hints, selects guided output and excludes hints when switching to an exam", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const fingerprint = "a".repeat(64);
  const catalog: HintSource = { fingerprint, body: "Q", library: {
    revision: 2, fingerprint, levels: ["Lib idea", "Lib tool", "Lib step"],
  } };
  const saves: Array<{ payload: string }> = [];
  ipc.mockImplementation(async (command, args) => {
    if (command === "list_drafts_cmd") return [];
    if (command === "save_draft_cmd") {
      saves.push(args as { payload: string });
      return (args as { payload: string }).payload;
    }
    if (command === "draft_sources_cmd") return [other, source];
    if (command === "hint_source_cmd") return catalog;
    if (command === "creator_hint_reviews_cmd") return [];
    if (command === "get_system_fonts") return [];
    throw Error(`unexpected ${command}`);
  });
  const host = workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  const baseline = saves.length;
  fireEvent.click(screen.getByText("hints.title"));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByLabelText("hints.idea");
  expect(ipc).toHaveBeenCalledWith("hint_source_cmd", expect.objectContaining({ scope: "db", resourceId: "other" }));
  fireEvent.click(dialog.getByText("hints.importLibrary"));
  expect(dialog.getByLabelText("hints.idea")).toHaveValue("Lib idea");
  expect(dialog.getByLabelText("hints.tool")).toHaveValue("Lib tool");
  expect(dialog.getByLabelText("hints.step")).toHaveValue("Lib step");
  fireEvent.click(dialog.getByText("common.save"));
  await waitFor(() => expect(host.guard.current).toBeNull());
  let saved = parseDraft(saves[saves.length - 1].payload);
  expect(saved.root[0].hints).toEqual({ fingerprint, groups: [
    { origin: "library", levels: ["Lib idea", "Lib tool", "Lib step"] },
  ] });
  expect(saved.root[1].hints).toBeUndefined();
  expect(saves).toHaveLength(baseline + 1);

  fireEvent.click(screen.getByLabelText("creator.page.settings"));
  const settings = within(await screen.findByRole("dialog"));
  fireEvent.change(await settings.findByLabelText("creator.page.hintMode", { selector: "input,select" }),
    { target: { value: "guided" } });
  expect(settings.getByLabelText("creator.page.hintLanguage", { selector: "input,select" })).toHaveValue("el");
  fireEvent.click(settings.getByLabelText("creator.page.hintDeduction"));
  fireEvent.change(settings.getByLabelText("creator.page.hintDeductionPoints", { selector: "input" }),
    { target: { value: "1,25" } });
  fireEvent.click(settings.getByText("common.save"));
  await waitFor(() => expect(saves).toHaveLength(baseline + 2));
  await waitFor(() => expect(host.guard.current).toBeNull());
  saved = parseDraft(saves[baseline + 1].payload);
  expect(saved.hintOutput).toEqual({ mode: "guided", layout: "worksheet", language: "el", deduction: 125 });

  fireEvent.click(screen.getByLabelText("creator.page.settings"));
  const second = within(await screen.findByRole("dialog"));
  fireEvent.change(await second.findByLabelText("creator.page.template", { selector: "input,select" }),
    { target: { value: "exam" } });
  expect(second.getByText("creator.page.hintsExam")).toBeInTheDocument();
  expect(second.queryByLabelText("creator.page.hintMode", { selector: "input,select" })).toBeNull();
  fireEvent.click(second.getByText("common.save"));
  await waitFor(() => expect(saves).toHaveLength(baseline + 3));
  await waitFor(() => expect(host.guard.current).toBeNull());
  saved = parseDraft(saves[baseline + 2].payload);
  expect(saved.type).toBe("exam");
  expect(saved.hintOutput).toBeUndefined();
  expect(saved.root[0].hints).toBeDefined();
});

it("shows source suggestions and refreshes them without creating a draft revision", async () => {
  ipc.mockResolvedValueOnce([])
    .mockImplementationOnce(async (_, args) => (args as { payload: string }).payload)
    .mockResolvedValueOnce([source, { ...other, metadata: { suggestedPoints: 0, assessmentSuitable: false } }]);
  workspace();
  await createSelection();
  await screen.findByText("exerciseProfile.suggestedPoints: 0");
  expect(screen.getByText("exerciseProfile.assessmentSuitable: exerciseProfile.no")).toBeInTheDocument();
  ipc.mockResolvedValueOnce([source, { ...other, metadata: { estimatedMinutes: 5 } }]);
  fireEvent.click(screen.getByText("composition.document"));
  fireEvent.click(screen.getByText("creatorDrafts.refresh"));
  await screen.findByText("5′");
  expect(screen.queryByText("exerciseProfile.suggestedPoints: 0")).toBeNull();
  expect(ipc.mock.calls.filter(([cmd]) => cmd === "save_draft_cmd")).toHaveLength(1);
});
it("requires approval, cancels the exact job and releases a late PDF without showing it", async () => {
  ipc.mockResolvedValueOnce([]);
  saveAndRead();
  workspace();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  fireEvent.click(screen.getByText("draftPreview.document"));
  const refresh = () => fireEvent.click(screen.getByText("draftPreview.refresh"));
  ipc.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan);
  vi.mocked(ask).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  refresh();
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(ipc.mock.calls.some(([cmd]) => cmd === "draft_preview_cmd")).toBe(false);
  let finish!: (value: unknown) => void;
  ipc.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(undefined);
  refresh();
  await waitFor(() => expect(finish).toBeDefined());
  const { compilationId } = ipc.mock.calls[ipc.mock.calls.length - 1][1] as { compilationId: string };
  fireEvent.click(screen.getByText("common.cancel"));
  expect(ipc).toHaveBeenLastCalledWith("stop_compile", { compilationId });
  finish({ pdfPath: "/late.pdf" });
  await waitFor(() => expect(ipc).toHaveBeenLastCalledWith("release_draft_preview_cmd", { compilationId }));
  expect(screen.queryByText("/late.pdf")).toBeNull();
});

it("debounces saved revisions and previews only the captured buffer without applying the edits", async () => {
  const draft = { ...fresh(), savedAt: 10 };
  const target = {
    destination: { mode: "insert" as const, path: "/active.tex", source: "Α unsaved", start: 2, end: 5 },
    current: () => true, watch: () => vi.fn(), apply: vi.fn(),
  };
  const view = (revision: number) => <MantineProvider env="test">
    <DraftPreview visible disabled={false} mode="insert" scope="db" draft={{ ...draft, revision }}
      nodes={draft.root} onMode={vi.fn()} captureTarget={() => target} onSelect={vi.fn()}/>
  </MantineProvider>;
  ipc.mockImplementation(async (command, args) => {
    if (command === "compose_draft_cmd") return { ...plan, revision: (args as typeof plan).revision };
    if (command === "draft_preview_cmd") return { pdfPath: "/copy.pdf", engine: "xelatex" };
  });
  vi.mocked(ask).mockResolvedValue(true);
  const { rerender } = render(view(0));
  fireEvent.click(screen.getByText("draftPreview.auto"));
  await screen.findByText("/copy.pdf");
  rerender(view(1));
  rerender(view(2));
  const builds = () => ipc.mock.calls.filter(([cmd]) => cmd === "draft_preview_cmd");
  expect(builds()).toHaveLength(1);
  await waitFor(() => expect(builds()).toHaveLength(2), { timeout: 3000 });
  expect(builds()[1][1]).toMatchObject({ request: { revision: 2, trusted: true, target: target.destination } });
  expect(ask).toHaveBeenCalledOnce();
  expect(target.apply).not.toHaveBeenCalled();
});

it("retains a stale PDF on an error, shows the log and selects the responsible occurrence", async () => {
  const draft = { ...fresh(), savedAt: 10 };
  const onSelect = vi.fn();
  const showReport = vi.fn();
  const view = (revision: number) => <MantineProvider env="test">
    <DraftPreview visible disabled={false} mode="single" scope="db" draft={{ ...draft, revision }}
      nodes={draft.root} onMode={vi.fn()} onSelect={onSelect} showReport={showReport}/>
  </MantineProvider>;
  let revision = 0;
  ipc.mockImplementation(async command => {
    if (command === "compose_draft_cmd") return { ...plan, revision };
    if (command === "draft_preview_cmd") return revision
      ? { log: "line 4", line: 4, error: "Unknown macro", nodeId: draft.root[0].nodeId }
      : { pdfPath: "/first.pdf", engine: "lualatex" };
  });
  vi.mocked(ask).mockResolvedValue(true);
  const { rerender, unmount } = render(view(revision));
  fireEvent.click(screen.getByText("draftPreview.refresh"));
  await screen.findByText("/first.pdf");
  rerender(view(++revision));
  expect(screen.getByText("draftPreview.stale")).toBeVisible();
  fireEvent.click(screen.getByText("draftPreview.refresh"));
  await screen.findByText("Unknown macro");
  expect(showReport).toHaveBeenLastCalledWith(expect.objectContaining({ diagnostics: [
    { code: "compile", detail: "Unknown macro", origin: { nodeId: draft.root[0].nodeId, path: null, line: 4 } },
  ] }));
  expect(screen.getByText("/first.pdf")).toBeVisible();
  fireEvent.click(screen.getByText("draftPreview.log"));
  expect(screen.getByText("line 4")).toBeVisible();
  fireEvent.click(screen.getByText("draftPreview.goto"));
  expect(onSelect).toHaveBeenCalledWith(draft.root[0].nodeId);
  unmount();
  expect(ipc).toHaveBeenLastCalledWith("release_draft_preview_cmd", expect.anything());
});
it("retains the selected occurrence through five exam tabs, edits its score and moves it to a shared topic", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  let saved = "";
  ipc.mockImplementation(async (command, args) => {
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [source, other];
    if (command === "question_source_cmd") return { body: "AB", fingerprint: "a".repeat(64) };
    return [];
  });
  const host = workspace();
  await waitFor(() => expect(screen.getByLabelText("creator.page.template")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("creator.page.template"), { target: { value: "exam" } });
  await createSelection();
  await screen.findByText("pdf:β.tex");
  const original = parseDraft(saved).root[1];
  const tab = (name: string) => screen.getByRole("tab", { name: `exam.tabs.${name}` });
  const click = (name: string) => fireEvent.click(tab(name));
  const idle = async () => waitFor(() => expect(host.guard.current).toBeNull());
  expect(screen.getAllByRole("tab")).toHaveLength(5);
  fireEvent.keyDown(tab("compose"), { key: "ArrowRight" });
  expect(tab("grading")).toHaveFocus();
  fireEvent.click(screen.getByLabelText("exerciseMenu.points · α.tex"));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("exerciseMenu.points"), { target: { value: "3,75" } });
  fireEvent.change(dialog.getByLabelText("exam.type"), { target: { value: "matching" } });
  fireEvent.change(dialog.getByLabelText("exam.label"), { target: { value: "M" } });
  fireEvent.click(dialog.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).root[1]).toMatchObject({ nodeId: original.nodeId, examLabel: "M", questionType: "matching", pointHundredths: 375 });
  for (const next of ["analysis", "versions", "preview", "compose"]) {
    click(next);
    expect(tab(next)).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector("button[aria-current=true]")).toHaveTextContent("α.tex");
  }
  expect(screen.getByText("pdf:α.tex")).toBeVisible();
  fireEvent.click(screen.getByText("creator.addNode"));
  const group = within(screen.getByRole("dialog"));
  fireEvent.change(group.getByLabelText("creator.body"), { target: { value: "Shared text" } });
  fireEvent.click(group.getByText("creator.add"));
  await idle();
  fireEvent.click(screen.getByRole("button", { name: /M α\.tex/ }));
  fireEvent.click(screen.getByLabelText("exam.group", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: /exam.section/ }));
  await idle();
  const moved = parseDraft(saved).root[1];
  expect(moved.latex).toBe("Shared text");
  expect(moved.children[0]).toMatchObject({ nodeId: original.nodeId, examLabel: "M", pointHundredths: 375 });
  fireEvent.click(screen.getByRole("button", { name: /^questions.title/ }));
  const parts = within(await screen.findByRole("dialog"));
  const input = await parts.findByLabelText("questions.body") as HTMLTextAreaElement;
  input.setSelectionRange(1, 1);
  fireEvent.click(parts.getByText("questions.split"));
  fireEvent.click(parts.getByLabelText("exam.numberParts"));
  fireEvent.change(parts.getByLabelText("exam.label · questions.part 1"), { target: { value: "i)" } });
  fireEvent.change(parts.getByLabelText("exam.type · questions.part 2"), { target: { value: "short" } });
  fireEvent.click(parts.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).root[1].children[0].questions).toMatchObject({
    numberParts: true, parts: [{ examLabel: "i)" }, { questionType: "short" }],
  });
  expect(screen.getByText("β) · exam.types.short")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Β exam.section/ }));
  fireEvent.click(screen.getByText("exam.insert"));
  await idle();
  const grouped = parseDraft(saved).root[1];
  expect(grouped.children).toHaveLength(2);
  expect(grouped.children[1].resource?.id).toBe(original.resource?.id);
  expect(grouped.children[1].nodeId).not.toBe(original.nodeId);
  expect(document.querySelector("button[aria-current=true]")).toHaveTextContent("Β2 α.tex");
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(parseDraft(saved).root[1].children).toEqual(grouped.children.slice(0, 1));
  click("grading");
  expect(screen.getByText(/^grading.sum: 0 \/ 20/)).toHaveTextContent("grading.missing");
  fireEvent.click(screen.getByText("grading.scale"));
  const settings = within(screen.getByRole("dialog"));
  fireEvent.click(settings.getByRole("button", { name: "10" }));
  const step = settings.getByLabelText(/^grading.step/);
  fireEvent.change(step, { target: { value: "0,3" } });
  expect(settings.getByText("grading.incompatible")).toBeVisible();
  expect(settings.getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(step, { target: { value: "0,1" } });
  fireEvent.click(settings.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).assessment).toMatchObject({ totalPoints: 10, step: 0.1 });
  fireEvent.click(screen.getByLabelText("grading.target · exam.section"));
  const topic = within(screen.getByRole("dialog"));
  fireEvent.change(topic.getByLabelText("grading.target"), { target: { value: "5" } });
  fireEvent.click(topic.getByText("common.save"));
  await idle();
  fireEvent.click(screen.getByLabelText("grading.parts · α.tex"));
  const marks = within(screen.getByRole("dialog"));
  expect(marks.queryByLabelText("exerciseMenu.points")).toBeNull();
  const first = marks.getByLabelText("grading.parts · i)");
  fireEvent.change(first, { target: { value: "1.25" } });
  expect(marks.getByText("grading.multiple")).toBeVisible();
  expect(marks.getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(first, { target: { value: "1,2" } });
  fireEvent.change(marks.getByLabelText("grading.parts · β)"), { target: { value: "3.8" } });
  fireEvent.click(marks.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).root[1]).toMatchObject({ targetHundredths: 500, children: [
    { pointHundredths: 375, questions: { parts: [{ pointHundredths: 120 }, { pointHundredths: 380 }] } },
  ] });
  expect(screen.getByText(/^grading.sum: 5 \/ 10/)).toHaveTextContent("grading.remaining");
  expect(screen.getByText("grading.sum: 5 / 5")).toBeVisible();
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(parseDraft(saved).root[1].children[0].questions).toEqual(grouped.children[0].questions);
});

it("previews time and equal allocation, keeps a lock through scale changes and undoes each apply once", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  let saved = "";
  const weighted = [
    { ...other, metadata: { estimatedMinutes: 20, difficulty: 3 } },
    { ...source, metadata: { estimatedMinutes: 10, difficulty: 1 } },
  ];
  ipc.mockImplementation(async (command, args) => {
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return weighted;
    return [];
  });
  const host = workspace();
  const idle = async () => waitFor(() => expect(host.guard.current).toBeNull());
  await waitFor(() => expect(screen.getByLabelText("creator.page.template")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("creator.page.template"), { target: { value: "exam" } });
  await createSelection();
  await screen.findByText("pdf:β.tex");
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.grading" }));
  fireEvent.click(screen.getByText("allocation.open"));
  let dialog = within(screen.getByRole("dialog"));
  expect(host.guard.current).toBe("pending");
  fireEvent.change(dialog.getByLabelText("allocation.mode"), { target: { value: "difficulty" } });
  expect(dialog.getAllByRole("row")[1]).toHaveTextContent("15");
  expect(dialog.getAllByRole("row")[2]).toHaveTextContent("5");
  host.show(true);
  expect(dialog.getByText("allocation.apply").closest("button")).toBeDisabled();
  fireEvent.click(dialog.getByText("common.cancel"));
  await idle();
  host.show();
  expect(parseDraft(saved).revision).toBe(0);
  fireEvent.click(screen.getByText("allocation.open"));
  dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("allocation.mode"), { target: { value: "time" } });
  let rows = dialog.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent("13,25");
  expect(rows[1]).toHaveTextContent("6,75");
  expect(dialog.getAllByRole("checkbox")[0]).toBeDisabled();
  fireEvent.click(dialog.getByText("allocation.apply"));
  await idle();
  const timed = parseDraft(saved);
  expect(timed.root.map(item => item.pointHundredths)).toEqual([1325, 675]);
  expect(timed.revision).toBe(1);

  fireEvent.click(screen.getByLabelText("exerciseMenu.points · β.tex"));
  dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByLabelText("allocation.lockValue"));
  expect(dialog.getByLabelText("exerciseMenu.points")).toHaveAttribute("readonly");
  fireEvent.click(dialog.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).root[0].pointsLocked).toBe(true);

  fireEvent.click(screen.getByLabelText("creator.page.settings"));
  dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText(/^assessment\.points/), { target: { value: "40" } });
  fireEvent.click(dialog.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).assessment?.totalPoints).toBe(40);

  fireEvent.click(screen.getByText("allocation.open"));
  dialog = within(screen.getByRole("dialog"));
  rows = dialog.getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("13,25");
  expect(rows[0]).toHaveTextContent("0");
  expect(rows[1]).toHaveTextContent("26,75");
  expect(rows[1]).toHaveTextContent("+20");
  fireEvent.click(dialog.getByText("allocation.apply"));
  await idle();
  expect(parseDraft(saved).root.map(item => item.pointHundredths)).toEqual([1325, 2675]);
  expect(parseDraft(saved).root[0].pointsLocked).toBe(true);
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(parseDraft(saved).root.map(item => item.pointHundredths)).toEqual([1325, 675]);

  fireEvent.click(screen.getByText("allocation.convert"));
  dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("allocation.convertHelp")).toBeVisible();
  const previous = parseDraft(saved);
  fireEvent.click(dialog.getByRole("button", { name: "100" }));
  fireEvent.change(dialog.getByLabelText(/^grading\.step/), { target: { value: "0,5" } });
  expect(dialog.getByText("allocation.issue.lockedNotMultiple")).toBeVisible();
  expect(dialog.getByText("allocation.apply").closest("button")).toBeDisabled();
  fireEvent.change(dialog.getByLabelText(/^grading\.step/), { target: { value: "0,05" } });
  rows = dialog.getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("13,25");
  expect(rows[1]).toHaveTextContent("86,75");
  fireEvent.click(dialog.getByText("allocation.apply"));
  await idle();
  const converted = parseDraft(saved);
  expect(converted.revision).toBe(previous.revision + 1);
  expect(converted.assessment).toEqual({ ...previous.assessment, totalPoints: 100, step: 0.05 });
  expect(converted.root.map(item => item.pointHundredths)).toEqual([1325, 8675]);
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(parseDraft(saved).root).toEqual(previous.root);
  expect(parseDraft(saved).assessment).toEqual(previous.assessment);
});

it("keeps the summary across tabs, jumps to missing fields and returns to the selected exercise", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  let saved = "";
  ipc.mockImplementation(async (command, args) => {
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [source, { ...other, metadata: { estimatedMinutes: 9 } }];
    if (command === "compose_draft_cmd") return { ...plan, revision: parseDraft(saved).revision, engine: "xelatex",
      definitions: {}, packages: {}, diagnostics: [{ code: "changed", detail: "file", origin: { nodeId: parseDraft(saved).root[1].nodeId, line: 1 } }] };
    if (command === "draft_preview_cmd") return { pdfPath: "/draft.pdf", engine: "xelatex" };
    return [];
  });
  vi.mocked(ask).mockResolvedValue(true);
  const host = workspace();
  const idle = async () => waitFor(() => expect(host.guard.current).toBeNull());
  await waitFor(() => expect(screen.getByLabelText("creator.page.template")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("creator.page.template"), { target: { value: "exam" } });
  await createSelection();
  await screen.findByText("pdf:β.tex");
  await idle();
  const nav = within(screen.getByRole("navigation", { name: "examSummary.title" }));
  const metric = (key: string) => nav.getByText(`examSummary.${key}`).closest("button")!;
  const jump = (key: string) => fireEvent.click(metric(key));
  const back = () => fireEvent.click(nav.getByLabelText("examSummary.back"));
  const dialog = () => within(screen.getByRole("dialog"));
  expect(metric("points")).toHaveTextContent("0 / 20");
  expect(metric("unknown")).toHaveTextContent("3");
  expect(metric("time")).toHaveTextContent("≥9′ / 45′");
  expect(metric("findings")).toHaveTextContent("—");
  jump("points");
  expect(dialog().getByLabelText(/^assessment.points/)).toHaveAttribute("data-autofocus");
  fireEvent.click(dialog().getByText("common.cancel"));
  jump("time");
  const minutes = dialog().getByLabelText("examSummary.minutes");
  expect(minutes).toHaveAttribute("data-autofocus");
  fireEvent.change(minutes, { target: { value: "10081" } });
  expect(dialog().getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(minutes, { target: { value: "11" } });
  fireEvent.click(dialog().getByText("common.save"));
  await idle();
  expect(parseDraft(saved).root[1].estimatedMinutes).toBe(11);
  expect(metric("time")).toHaveFocus();
  expect(metric("time")).toHaveTextContent("20′ / 45′");
  jump("time");
  expect(dialog().getByLabelText(/^assessment.minutes/)).toHaveAttribute("data-autofocus");
  fireEvent.click(dialog().getByText("common.cancel"));
  expect(screen.getByText("pdf:β.tex")).toBeVisible();
  jump("unknown");
  const points = dialog().getByLabelText("exerciseMenu.points");
  expect(points).toHaveAttribute("data-autofocus");
  fireEvent.change(points, { target: { value: "8,75" } });
  fireEvent.click(dialog().getByText("common.save"));
  await idle();
  expect(metric("remaining")).toHaveTextContent("11,25");
  expect(metric("unknown")).toHaveTextContent("1");
  jump("findings");
  await idle();
  expect(metric("findings")).toHaveTextContent("1");
  fireEvent.click(screen.getByRole("button", { name: /2\. α.tex/ }));
  expect(screen.getByText("pdf:α.tex")).toBeVisible();
  back();
  expect(screen.getByText("pdf:β.tex")).toBeVisible();
  jump("pages");
  expect(metric("pages")).toHaveTextContent("—");
  expect(ask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("draftPreview.refresh"));
  fireEvent.click(await screen.findByText("PDFium loaded"));
  expect(metric("pages")).toHaveTextContent("3");
  back();
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(metric("oldPages")).toHaveTextContent("3");
  expect(metric("unknown")).toHaveTextContent("2");
  expect(metric("findings")).toHaveTextContent("—");
});

it("saves a choice group with times and bonus, guards invalid limits and undoes the policy once", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const draft = { ...fresh(), type: "exam" as const, template: "exam", assessment: { totalPoints: 20, step: 0.25 },
    root: [2000, 2000, 125].map((pointHundredths, i) => ({
      ...fresh().root[0], nodeId: `q${i}`, title: `Q${i}`, pointHundredths,
    })) };
  let saved = serializeDraft(draft);
  ipc.mockImplementation(async (command, args) => {
    if (command === "list_drafts_cmd") return [JSON.parse(saved)];
    if (command === "load_draft_cmd") return saved;
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [{ ...source, metadata: { estimatedMinutes: 12 } }];
    return [];
  });
  const host = workspace();
  const idle = async () => waitFor(() => expect(host.guard.current).toBeNull());
  fireEvent.click(await screen.findByText("creatorDrafts.open"));
  await screen.findByText("pdf:α.tex");
  await idle();
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.grading" }));
  fireEvent.click(screen.getByText("rules.title"));
  const dialog = within(screen.getByRole("dialog"));
  expect(host.guard.current).toBe("pending");
  fireEvent.click(dialog.getByText("rules.add"));
  expect(dialog.getByText("rules.invalidGroup")).toBeVisible();
  for (const [i, role] of ["0", "0", "bonus"].entries()) {
    fireEvent.change(dialog.getByLabelText(new RegExp(`rules.role .*Q${i}`)), { target: { value: role } });
  }
  fireEvent.change(dialog.getByLabelText(/rules.minutes .*Q1/), { target: { value: "16" } });
  fireEvent.change(dialog.getByLabelText("rules.help"), { target: { value: "0,25" } });
  fireEvent.change(dialog.getByLabelText("rules.cap"), { target: { value: "22" } });
  expect(dialog.getByText("rules.issue.cap")).toBeVisible();
  expect(dialog.getByText("common.save").closest("button")).toBeDisabled();
  fireEvent.change(dialog.getByLabelText("rules.cap"), { target: { value: "21" } });
  fireEvent.click(dialog.getByText("common.save"));
  await idle();
  expect(parseDraft(saved).gradingRules).toEqual({ groups: [{ take: 1, ids: ["q0", "q1"] }], bonus: ["q2"],
    help: 25, cap: 2100, minutes: { q0: 12, q1: 16 } });
  expect(screen.getByText("grading.sum: 20 / 20")).toBeVisible();
  const bar = screen.getByRole("navigation", { name: "examSummary.title" });
  expect(bar).toHaveTextContent("12–16′");
  expect(bar).toHaveTextContent("20 / 20");
  expect(within(bar).getByText("examSummary.unknown").closest("button")).toHaveTextContent("0");
  fireEvent.click(within(bar).getByText("examSummary.time"));
  expect(screen.getByLabelText(/rules.minutes .*Q0/)).toHaveAttribute("data-autofocus");
  fireEvent.click(within(screen.getByRole("dialog")).getByText("common.cancel"));
  fireEvent.click(screen.getByRole("tab", { name: "exam.tabs.analysis" }));
  expect(screen.getByText("rules.timeRange")).toBeVisible();
  fireEvent.click(screen.getByLabelText("database.basket.undo"));
  await idle();
  expect(parseDraft(saved).gradingRules).toBeUndefined();
});

it("creates a mock exam and edits an assignment without losing it in a plain document", async () => {
  let saved = "";
  ipc.mockImplementation(async (command, args) => {
    if (command === "save_draft_cmd") return saved = (args as { payload: string }).payload;
    if (command === "draft_sources_cmd") return [source, other];
    return [];
  });
  const host = workspace();
  const change = (key: string, value: string) => fireEvent.change(
    screen.getByLabelText(new RegExp(`^${key}\\s*\\*?$`), { selector: "input,select,textarea" }), { target: { value } });
  await waitFor(() => expect(screen.getByLabelText("creator.page.template")).toBeEnabled());
  change("creator.page.template", "exam");
  expect(screen.getByLabelText("assessment.profile")).toHaveValue("hourly");
  expect(screen.getByText(/45′/)).toBeVisible();
  change("assessment.profile", "panhellenic");
  expect(screen.getByText(/180′.*4 × 25/)).toBeVisible();
  await createSelection();
  await screen.findByText("pdf:β.tex");
  const initial = parseDraft(saved);
  expect(initial.assessment).toMatchObject({ totalPoints: 100, profile: { kind: "panhellenic", minutes: 180, questionCount: 4 } });
  const settings = () => fireEvent.click(screen.getByLabelText("creator.page.settings"));
  const save = async () => {
    fireEvent.click(screen.getByText("common.save"));
    await waitFor(() => expect(host.guard.current).toBeNull());
  };
  settings();
  change("assessment.profile", "assignment");
  change("assessment.topic", "Παράγωγοι");
  change("assessment.deadline", "2027-05-01");
  change("assessment.deliverables", "PDF");
  change("assessment.instructions", "Αιτιολογήστε.");
  change("assessment.points", "12,50");
  fireEvent.click(screen.getByText("assessment.add"));
  expect(screen.getByText("common.save").closest("button")).toBeDisabled();
  change("assessment.criterion", "Συλλογισμός");
  change("assessment.percent", "60,25");
  expect(screen.getByText(/assessment.pending/)).toBeVisible();
  await save();
  const assignment = parseDraft(saved);
  expect(assignment.root).toEqual(initial.root);
  expect(assignment.assessment).toMatchObject({ totalPoints: 12.5, profile: { topic: "Παράγωγοι",
    assignment: { deadline: "2027-05-01", deliverables: "PDF", instructions: "Αιτιολογήστε.",
      weights: [{ label: "Συλλογισμός", basisPoints: 6025 }] } } });
  settings();
  change("creator.page.template", "");
  expect(screen.queryByLabelText("assessment.profile")).toBeNull();
  await save();
  expect(parseDraft(saved)).toMatchObject({ type: "worksheet", assessment: assignment.assessment });
  expect(screen.queryByRole("tablist", { name: "Exam Creator" })).toBeNull();
  expect(screen.getByText("composition.document")).toBeVisible();
  settings();
  change("creator.page.template", "exam");
  expect(screen.getByLabelText("assessment.deadline")).toHaveValue("2027-05-01");
  expect(screen.getByLabelText("assessment.percent")).toHaveValue("60,25");
  fireEvent.click(screen.getByLabelText("assessment.remove"));
  fireEvent.click(screen.getByText("common.cancel"));
  expect(parseDraft(saved).assessment).toEqual(assignment.assessment);
});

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
  expect(saved.assessment?.profile?.kind).toBe("hourly");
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
