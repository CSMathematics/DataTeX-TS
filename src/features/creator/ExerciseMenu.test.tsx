import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Resource } from "../../stores/databaseStore";
import { ExerciseMenu } from "./ExerciseMenu";
import { exerciseCandidates } from "./similarExercises";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: { getState: () => ({ settings: { texEngine: { defaultEngine: "xelatex" }, compilation: {} } }) },
}));
vi.mock("../../components/database/ExercisePreview", () => ({
  ExercisePreview: ({ item, mode }: { item: Resource; mode: string }) => <div>{mode}:{item.id}</div>,
}));
const a = { id: "a", path: "α.tex", collection: "C", kind: "file", metadata: { requiredConcepts: ["Εξίσωση"] } };
const b = { ...a, id: "b", path: "β.tex", metadata: { requiredConcepts: ["ΕΞΙΣΩΣΗ"] } };
const c = { ...a, id: "c", path: "γ.tex", metadata: {} };
const ipc = vi.mocked(invoke);
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("ranks distinct shared fields, excluding solution files and non-TeX resources", () => {
  const linked = { ...a, id: "ans", path: "answer.tex", solutionLinks: [{ path: "answer.tex" }] } as Resource;
  const results = exerciseCandidates(a, [a, c, b, linked, { ...b, id: "d", path: "d.pdf" }], {
    a: [{ name: "ALG" }], b: [{ name: "alg" }], c: [{ name: "alg" }],
  });
  expect(results).toEqual([{ row: b, shared: ["requiredConcepts", "customTags"] }, { row: c, shared: ["customTags"] }]);
});

async function open(panel: string, basket: Resource[] = [], resources: Resource[] = [a, b, c]) {
  const replaceBasket = vi.fn(), add = vi.fn();
  render(<MantineProvider env="test"><ExerciseMenu title="A" resource={a} resources={resources} scope="db"
    basket={basket} replaceBasket={replaceBasket} add={add}/></MantineProvider>);
  fireEvent.click(screen.getByLabelText("exerciseMenu.actions · A"));
  const menu = within(await screen.findByRole("menu"));
  expect(ipc).not.toHaveBeenCalled();
  fireEvent.click(menu.getByText(panel));
  return { dialog: within(await screen.findByRole("dialog")), add, replaceBasket };
}

it("previews only related results and replaces a basket entry in order", async () => {
  const { dialog, replaceBasket } = await open("exerciseMenu.similar", [c, a]);
  expect(dialog.getByText("pdf:b")).toBeVisible();
  fireEvent.click(dialog.getByText("LaTeX"));
  expect(dialog.getByText("code:b")).toBeVisible();
  fireEvent.click(dialog.getByText("exerciseMenu.replace"));
  expect(replaceBasket).toHaveBeenCalledWith([c, b]);
});

it("filters similar candidates and appends the selected preview", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const d = { ...b, id: "d", path: "δ.tex" };
  const { dialog, add } = await open("exerciseMenu.similar", [], [a, b, d]);
  fireEvent.change(dialog.getByPlaceholderText("common.filterFiles"), { target: { value: "δ" } });
  fireEvent.click(dialog.getByLabelText("exerciseMenu.candidate", { selector: "input" }));
  expect(dialog.queryByRole("option", { name: /β\.tex/ })).toBeNull();
  fireEvent.click(dialog.getByRole("option", { name: /δ\.tex/ }));
  expect(dialog.getByText("pdf:d")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "database.basket.append" }));
  expect(add).toHaveBeenCalledWith(d);
});

it("requires a target before replacing a basket entry from a new row", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const { dialog, replaceBasket } = await open("exerciseMenu.replaceBasket", [c, b]);
  const button = dialog.getByRole("button", { name: "exerciseMenu.replace" });
  expect(button).toBeDisabled();
  fireEvent.click(dialog.getByLabelText("database.basket.position", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "2. β.tex" }));
  fireEvent.click(button);
  expect(replaceBasket).toHaveBeenCalledWith([c, a]);
});

it("uses the registered source for checks without saving a draft", async () => {
  ipc.mockResolvedValueOnce({ diagnostics: [], packages: {}, definitions: {}, dependencies: [], engine: "xelatex" });
  const { dialog } = await open("exerciseMenu.check");
  await dialog.findByText(/composition.clear/);
  expect(ipc).toHaveBeenCalledExactlyOnceWith("check_exercise_cmd", {
    resourceId: "a", scope: "db", defaultEngine: "xelatex", defaultPreamble: "auto",
  });
});

it("reads a chosen file revision without restoring it", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  ipc.mockResolvedValueOnce([{ id: "old", createdAt: "2026-01-02 12:00:00" }]).mockResolvedValueOnce("Old text");
  const { dialog } = await open("exerciseMenu.fileHistory");
  fireEvent.click(await dialog.findByLabelText("exerciseMenu.fileHistory", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: /2026/ }));
  await dialog.findByText("Old text");
  expect(ipc.mock.calls.map(([cmd]) => cmd)).toEqual(["get_file_history_cmd", "get_snapshot_content_cmd"]);
});

it("loads hints only on request and keeps the text hidden until reveal", async () => {
  const fingerprint = "c".repeat(64);
  ipc.mockResolvedValueOnce({ body: "Q", fingerprint, library: { revision: 1, fingerprint, levels: ["Hint one"] } });
  const { dialog } = await open("hints.title");
  const reveal = await dialog.findByText("hints.reveal");
  expect(dialog.queryByText("Hint one")).toBeNull();
  fireEvent.click(reveal);
  expect(dialog.getByText("Hint one")).toBeVisible();
  expect(ipc).toHaveBeenCalledExactlyOnceWith("hint_source_cmd", { scope: "db", resourceId: "a", latex: null });
});

it("does not fetch data or mount previews for 200 closed menus", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ ...a, id: String(i), path: `exercise${i}.tex` }));
  const { container } = render(<MantineProvider env="test">{rows.map(row =>
    <ExerciseMenu key={row.id} title={row.path} scope="db" resource={row} resources={rows} add={vi.fn()}/>
  )}</MantineProvider>);
  expect(container.querySelectorAll("[data-exercise-menu]")).toHaveLength(200);
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByText(/^(pdf|code):/)).toBeNull();
  expect(ipc).not.toHaveBeenCalled();
});
