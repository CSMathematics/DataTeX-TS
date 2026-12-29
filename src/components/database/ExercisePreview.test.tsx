import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stat, readTextFile, type FileInfo } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { InsertBasketPanel } from "./InsertBasketPanel";
import { buildPreview, contentBounds, ExercisePreview, inspectPdf } from "./ExercisePreview";

const compile = vi.hoisted(() => vi.fn());
const rows = ["a", "b", "c"].map(id => ({
  id, path: `${id}.tex`, kind: "file", collection: "math", title: id,
}));
vi.mock("@tauri-apps/plugin-fs", () => ({ stat: vi.fn(), readTextFile: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(async () => true) }));
vi.mock("../../services/monacoLoader", () => ({
  loadLocalMonaco: async () => ({ reactMonaco: {
    default: ({ value }: { value: string }) => <pre>{value}</pre>,
  } }),
}));
vi.mock("../../services/latexMonaco", () => ({ configureLatexMonaco: vi.fn() }));
vi.mock("./PdfViewerContainer", () => ({
  PdfViewerContainer: ({ pdfPath }: { pdfPath: string }) => <div>{pdfPath}</div>,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign(() => rows, { getState: () => ({
    compileResource: compile, getResourceById: async (id: string) => rows.find(row => row.id === id),
  }) }),
}));
vi.mock("../../stores/settingsStore", () => ({ useSettingsStore: () => "vs" }));

const file = (time: number | null, size = 10) =>
  ({ isFile: true, mtime: time === null ? null : new Date(time), size }) as FileInfo;
beforeEach(() => {
  vi.mocked(stat).mockResolvedValue(file(1));
  useInsertBasketStore.setState({ ...useInsertBasketStore.getInitialState(), scope: "test" });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  useTabsStore.setState(useTabsStore.getInitialState());
  localStorage.clear();
});

it.each([
  [file(1), file(1), "ready"], [file(3), file(2), "pdfStale"],
  [file(null), file(3), "unknownPdf"], [file(1), file(2, 0), "emptyPdf"],
  [null, file(3), "sourceMissing"], [file(1), null, "pdfMissing"],
] as const)("checks saved source and PDF: %s %s", async (source, pdf, status) => {
  for (const info of [source, pdf]) {
    if (info) vi.mocked(stat).mockResolvedValueOnce(info);
    else vi.mocked(stat).mockRejectedValueOnce(Error("missing"));
  }
  expect(await inspectPdf("Α.TEX")).toMatchObject({ status, pdfPath: "Α.pdf" });
});

it("displays a PDF figure directly without trying to read or rebuild a TeX source", () => {
  render(<MantineProvider><ExercisePreview item={{ ...rows[0], path: "plot.pdf" }} mode="pdf"/></MantineProvider>);
  expect(screen.getByText("plot.pdf")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(readTextFile).not.toHaveBeenCalled();
  expect(stat).not.toHaveBeenCalled();
});

it("only shows a stale PDF on request, preserving the dirty-buffer and age warnings", async () => {
  useTabsStore.setState({ tabs: [{ id: "a.tex", title: "a", type: "editor", isDirty: true }] });
  vi.mocked(stat).mockResolvedValueOnce(file(4));
  render(<MantineProvider><ExercisePreview item={rows[0]} mode="pdf"/></MantineProvider>);
  const button = await screen.findByRole("button", { name: "database.basket.showOld" });
  expect(screen.queryByText("a.pdf")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByText("a.pdf")).toBeTruthy();
  expect(screen.getByText("database.basket.pdfStale")).toBeTruthy();
  expect(screen.getByText("database.basket.unsaved")).toBeTruthy();
});

it("ignores a late A after B and lets the user compare, replace and undo", async () => {
  let release!: (info: FileInfo) => void;
  vi.mocked(stat).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  const basket = useInsertBasketStore.getState;
  basket().add(rows[0]);
  render(<MantineProvider><InsertBasketPanel rows={rows} onClose={() => {}}/></MantineProvider>);
  const pane = document.querySelector("[data-autofocus]")!;
  fireEvent.keyDown(pane, { key: "ArrowDown" });
  await screen.findByText("b.pdf");
  await act(async () => release(file(2)));
  expect(screen.queryByText("a.pdf")).toBeNull();
  expect(screen.queryByText("database.basket.pdfStale")).toBeNull();
  fireEvent.keyDown(pane, { key: "ArrowUp" });
  fireEvent.click(screen.getByText("database.basket.compare"));
  await screen.findByText("a.pdf");
  await screen.findByText("b.pdf");
  fireEvent.click(screen.getByText("database.basket.replaceAt"));
  expect(basket().items[0].id).toBe("b");
  fireEvent.click(screen.getByText("database.basket.undo"));
  expect(basket().items[0].id).toBe("a");
});

it("changes either comparison slot directly without changing the basket or its undo state", async () => {
  const basket = useInsertBasketStore.getState;
  basket().add(rows[0]);
  const before = basket();
  render(<MantineProvider><InsertBasketPanel rows={rows} initialId="b" onClose={() => {}}/></MantineProvider>);
  fireEvent.click(screen.getByText("database.basket.compare"));
  const a = screen.getByLabelText("database.basket.exerciseA") as HTMLSelectElement;
  const b = screen.getByLabelText("database.basket.exerciseB") as HTMLSelectElement;
  expect([a.value, b.value]).toEqual(["b", "c"]);
  expect(a.options[2]).toBeDisabled();
  a.focus();
  fireEvent.change(a, { target: { value: "a" } });
  expect(a).toHaveFocus();
  expect(b.options[0]).toBeDisabled();
  await screen.findByText("a.pdf");
  await screen.findByText("c.pdf");
  expect(screen.queryByText("b.pdf")).toBeNull();
  b.focus();
  fireEvent.change(b, { target: { value: "b" } });
  expect(b).toHaveFocus();
  await screen.findByText("b.pdf");
  expect(screen.queryByText("c.pdf")).toBeNull();
  expect([a.value, b.value]).toEqual(["a", "b"]);
  expect(basket()).toBe(before);
  fireEvent.click(screen.getByText("database.basket.replaceAt"));
  expect(basket().items.map(item => item.id)).toEqual(["b"]);
  fireEvent.click(screen.getByText("database.basket.undo"));
  expect(basket().items).toEqual(before.items);
});

it("shows the changed slot in narrow mode and stays on the visible exercise after comparison", async () => {
  const match = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    ...match(query), matches: query === "(max-width: 860px)",
  }));
  render(<MantineProvider><InsertBasketPanel rows={rows} onClose={() => {}}/></MantineProvider>);
  fireEvent.click(screen.getByText("database.basket.compare"));
  await screen.findByText("b.pdf");
  fireEvent.change(screen.getByLabelText("database.basket.exerciseA"), { target: { value: "c" } });
  await screen.findByText("c.pdf");
  expect(screen.queryByText("b.pdf")).toBeNull();
  fireEvent.change(screen.getByLabelText("database.basket.exerciseB"), { target: { value: "a" } });
  await screen.findByText("a.pdf");
  expect(screen.queryByText("c.pdf")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "A" }));
  await screen.findByText("c.pdf");
  fireEvent.click(screen.getByText("database.basket.unpin"));
  expect(screen.queryByLabelText("database.basket.exerciseA")).toBeNull();
  await screen.findByText("c.pdf");
  expect(useInsertBasketStore.getState().items).toEqual([]);
});

it("loads combined text once and reorders it without new reads", async () => {
  vi.mocked(readTextFile).mockImplementation(async path => String(path));
  useInsertBasketStore.getState().addMany(rows);
  render(<MantineProvider><InsertBasketPanel onClose={() => {}}/></MantineProvider>);
  fireEvent.click(screen.getByText("database.basket.merged"));
  await screen.findByText(/a\.tex.*b\.tex.*c\.tex/);
  fireEvent.click(screen.getAllByLabelText("database.basket.moveDown")[0]);
  await screen.findByText(/b\.tex.*a\.tex.*c\.tex/);
  expect(readTextFile).toHaveBeenCalledTimes(3);
});

it("resolves linked solutions by path and refuses a different source", async () => {
  const linked = { id: "solution", path: "c.tex", sourcePath: "a.tex" };
  vi.mocked(invoke).mockResolvedValueOnce("c").mockResolvedValueOnce("b");
  await buildPreview(linked, "changed");
  expect(invoke).toHaveBeenCalledWith("find_latex_resource_id_cmd", { path: "c.tex" });
  expect(compile).toHaveBeenCalledWith("c", undefined, false);
  await expect(buildPreview(linked, "changed")).rejects.toThrow("changed");
  expect(compile).toHaveBeenCalledTimes(1);
});

it("requires approval to build a missing PDF and offers recovery after a TeX error", async () => {
  vi.mocked(stat).mockResolvedValueOnce(file(1)).mockRejectedValueOnce(Error("missing"));
  vi.mocked(ask).mockResolvedValueOnce(false);
  compile.mockRejectedValueOnce(Error("log\n! Undefined control sequence.\nl.2"));
  render(<MantineProvider><ExercisePreview item={rows[0]} mode="pdf"/></MantineProvider>);
  const button = await screen.findByRole("button", { name: "database.basket.compile" });
  await act(async () => { fireEvent.click(button); });
  expect(compile).not.toHaveBeenCalled();
  fireEvent.click(button);
  await screen.findByText(/! Undefined control sequence/);
  fireEvent.click(button);
  await screen.findByText("a.pdf");
  expect(compile).toHaveBeenCalledTimes(2);
});

it("stops the batch after the current compilation", async () => {
  let release!: () => void;
  compile.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }));
  useInsertBasketStore.getState().addMany(rows);
  render(<MantineProvider><InsertBasketPanel onClose={() => {}}/></MantineProvider>);
  expect(compile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("database.basket.batch"));
  fireEvent.click(await screen.findByText(/database.basket.stop/));
  await act(async () => release());
  await waitFor(() => expect(compile).toHaveBeenCalledTimes(1));
  expect(compile).toHaveBeenCalledWith("a", undefined, false);
});

it("keeps the question while excluding a centered footer from the reading crop", () => {
  const pixels = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  expect(contentBounds(pixels, 100, 100)).toBeUndefined();
  pixels[4 * 2020] = pixels[4 * 3080] = pixels[4 * 9550] = 0;
  expect(contentBounds(pixels, 100, 100)).toEqual({ x: 16, y: 16, w: 69, h: 19 });
});
