import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DraftsModal from "./DraftsModal";
import { DraftOutput, type OutputHost } from "./DraftOutput";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { copyDraft, loadDraft, restoreDraft, saveDraft } from "./draftStorage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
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
