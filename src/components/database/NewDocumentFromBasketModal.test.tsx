import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { save } from "@tauri-apps/plugin-dialog";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import { NewDocumentFromBasketModal } from "./NewDocumentFromBasketModal";
import { useInsertBasketStore } from "../../stores/insertBasketStore";

const db = vi.hoisted(() => ({ createResource: vi.fn(), loadedCollections: ["math"], error: "" }));
vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign((selector: (state: typeof db) => unknown) => selector(db), { getState: () => db }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => "\\documentclass{article}" }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ stat: vi.fn(), readTextFile: vi.fn() }));
vi.mock("../../data/preambles", () => ({ currentDefaultEngine: () => "xelatex" }));
vi.mock("../../services/templateService", () => ({
  templates: [],
  templateLanguageFromUi: () => "en",
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const items = Array.from({ length: 5 }, (_, i) => ({ id: String(i), path: `/math/${i}.tex` }));
const created = vi.fn();
beforeEach(() => {
  db.error = "";
  useInsertBasketStore.setState({ ...useInsertBasketStore.getInitialState(), scope: "math", items });
  vi.mocked(save).mockResolvedValue("/math/sheet.tex");
  vi.mocked(readTextFile).mockImplementation(async path => path === items[0].path
    ? "\\documentclass{book}\\begin{document}Πρώτη\\end{document}" : `Άσκηση ${path}`);
  render(<MantineProvider env="test"><NewDocumentFromBasketModal opened onCreated={created}
    onClose={vi.fn()}/></MantineProvider>);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});
const create = () => fireEvent.click(screen.getByText("database.basket.newDoc.create"));

it("creates a five-question worksheet in order and consumes it only after verification", async () => {
  create();
  await waitFor(() => expect(created).toHaveBeenCalledWith("/math/sheet.tex"));
  const [path, collection, content] = db.createResource.mock.calls[0];
  expect([path, collection]).toEqual(["/math/sheet.tex", "math"]);
  expect(db.createResource.mock.calls[0][4]).toBe(true);
  expect(content).toMatch(/Πρώτη.*1\.tex.*2\.tex.*3\.tex.*4\.tex/s);
  expect(content).not.toContain("{book}");
  expect(stat).toHaveBeenCalledWith(path);
  expect(useInsertBasketStore.getState().items).toEqual([]);
});

it("leaves all sources intact if one is missing", async () => {
  vi.mocked(readTextFile).mockRejectedValueOnce(Error("missing"));
  create();
  await screen.findByText(/Error: missing/);
  expect(db.createResource).not.toHaveBeenCalled();
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("refuses a source as the save destination", async () => {
  vi.mocked(save).mockResolvedValue(items[3].path);
  create();
  await screen.findByText("database.basket.overwriteSource");
  expect(db.createResource).not.toHaveBeenCalled();
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("keeps the selection if the native save detects an existing destination", async () => {
  db.createResource.mockRejectedValueOnce("RESOURCE_EXISTS");
  create();
  await screen.findByText("database.basket.overwriteSource");
  expect(created).not.toHaveBeenCalled();
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("retains the selection when a database error occurs even if the target already exists", async () => {
  db.error = "write failed";
  create();
  await screen.findByText(/write failed/);
  expect(created).not.toHaveBeenCalled();
  expect(useInsertBasketStore.getState().items).toBe(items);
});
