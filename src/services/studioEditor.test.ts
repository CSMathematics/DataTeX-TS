import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { editor, Selection } from "monaco-editor/esm/vs/editor/editor.api.js";
import { executeStudioEdits } from "./studioEditor";
import { basketDestination, draftDestination } from "./basketEditor";
import { useTabsStore } from "../stores/useTabsStore";
import { useInsertBasketStore } from "../stores/insertBasketStore";
import { position } from "../components/packages/studioDocument";
import { invoke } from "@tauri-apps/api/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { ask } from "@tauri-apps/plugin-dialog";
import { quickInsert, type BasketReview } from "./quickInsert";
import i18n from "../i18n";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn() }));

const source = "\\documentclass{article}\r\n\\begin{document}\r\nα😀β\r\nτέλος\r\n\\end{document}";
const edit = (start: number, end: number, replacement: string) => ({
  range: { start: position(source, start), end: position(source, end) }, replacement,
});
const setup = source.indexOf("\\begin");
const body = source.indexOf("😀");
const insertPackage = edit(setup, setup, "\\usepackage{booktabs}\r\n");
const replace = edit(body, body + 2, "X\r\nΥ");
const focus = {
  documentId: "exercise.tex", source, cursorByte: replace.range.end.byte,
  selectionStartByte: replace.range.start.byte, selectionEndByte: replace.range.end.byte,
};
const originalSelection = new Selection(4, 5, 4, 2);
let instance: editor.IStandaloneCodeEditor;
let host: HTMLDivElement;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    measureText: () => ({ width: 8 }),
  } as unknown as CanvasRenderingContext2D);
  host = document.body.appendChild(document.createElement("div"));
  instance = editor.create(host, {
    value: source, dimension: { width: 500, height: 300 }, minimap: { enabled: false },
  });
  instance.setSelection(originalSelection);
});
afterEach(() => {
  instance?.dispose();
  host.remove();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it("undo restores the original reverse selection even when Studio targets a different line", () => {
  expect(executeStudioEdits(instance, Selection, source, [replace, insertPackage], focus)).toBe(true);
  expect(instance.getValue()).toBe(source.replace("\\begin", insertPackage.replacement + "\\begin").replace("😀", "X\r\nΥ"));
  expect(instance.getSelection()).toEqual(new Selection(5, 2, 5, 2));
  // Monaco restores undo selections only when the editor has regained focus.
  instance.focus();
  expect(instance.hasTextFocus()).toBe(true);
  instance.trigger("test", "undo", null);
  expect(instance.getValue()).toBe(source);
  expect(instance.getSelection()).toEqual(originalSelection);
  instance.trigger("test", "redo", null);
  expect(instance.getSelection()).toEqual(new Selection(5, 2, 5, 2));
});

it("keeps the same body selection when only the preamble changes", () => {
  expect(executeStudioEdits(instance, Selection, source, [insertPackage], null)).toBe(true);
  expect(instance.getSelection()).toEqual(new Selection(5, 5, 5, 2));
  instance.focus();
  instance.trigger("test", "undo", null);
  expect(instance.getSelection()).toEqual(originalSelection);
});

it("inserts five exercises at the captured cursor and undoes only the batch", () => {
  useTabsStore.getState().openTab({ id: "sheet.tex", title: "Sheet", type: "editor" });
  instance.setPosition({ lineNumber: 3, column: 2 });
  const code = "A\nB\nC\nD\nE\n";
  const target = basketDestination(instance, useInsertBasketStore.getState().items)!;
  expect(target.insert(instance, code)).toBe(true);
  expect(instance.getValue()).toBe(source.replace("😀", code.replace(/\n/g, "\r\n") + "😀"));
  instance.trigger("test", "undo", null);
  expect(instance.getValue()).toBe(source);
});

it("invalidates the captured preview on cursor, model or tab changes and releases its listeners", () => {
  const tabs = useTabsStore.getState();
  tabs.openTab({ id: "draft.tex", title: "Draft", type: "editor" });
  const capture = () => draftDestination(instance, Selection, () => instance)!;
  const target = capture();
  let changes = 0;
  const unwatch = target.watch(() => changes++);
  expect(target.current()).toBe(true);
  instance.setPosition({ lineNumber: 3, column: 2 });
  expect(target.current()).toBe(false);
  expect(changes).toBeGreaterThan(0);
  unwatch();
  changes = 0;
  instance.setPosition({ lineNumber: 3, column: 1 });
  expect(changes).toBe(0);
  const stop = capture().watch(() => changes++);
  instance.setValue("new text");
  expect(changes).toBeGreaterThan(0);
  stop();
  changes = 0;
  const detach = capture().watch(() => changes++);
  tabs.openTab({ id: "other.tex", title: "Other", type: "editor" });
  expect(changes).toBe(1);
  detach();
});

it("replaces a draft selection and adds its preamble in one undo without consuming the basket", () => {
  useTabsStore.getState().openTab({ id: "draft.tex", title: "Draft", type: "editor" });
  instance.setSelection(new Selection(3, 4, 3, 2));
  const capture = () => draftDestination(instance, Selection, () => instance)!;
  const target = capture();
  expect(target.destination).toMatchObject({ start: replace.range.start.byte, end: replace.range.end.byte });
  const basket = useInsertBasketStore.getState().items;
  expect(target.apply("Κείμενο", insertPackage)).toBe(true);
  expect(instance.getValue()).toEqual(source.replace("\\begin", insertPackage.replacement + "\\begin").replace("😀", "Κείμενο"));
  instance.trigger("test", "undo", null);
  expect(instance.getValue()).toBe(source);
  expect(instance.getSelection()).toEqual(new Selection(3, 4, 3, 2));
  expect(useInsertBasketStore.getState().items).toBe(basket);
  expect(target.apply("late", null)).toBe(false);
  const moved = capture();
  instance.setPosition({ lineNumber: 3, column: 2 });
  expect(moved.apply("late", null)).toBe(false);
  expect(capture().apply("Εδώ", null)).toBe(true);
  expect(instance.getValue()).toBe(source.replace("😀", "Εδώ😀"));
});

it("rejects late insertion after a different destination, selection, version or basket", () => {
  const tabs = useTabsStore.getState();
  tabs.openTab({ id: "a.tex", title: "A", type: "editor" });
  const capture = () => basketDestination(instance, useInsertBasketStore.getState().items)!;
  const first = capture();
  tabs.openTab({ id: "b.tex", title: "B", type: "editor" });
  expect(first.insert(instance, "late")).toBe(false);
  const second = capture();
  instance.setPosition({ lineNumber: 1, column: 1 });
  expect(second.insert(instance, "late")).toBe(false);
  const third = capture();
  instance.setValue(source);
  expect(third.insert(instance, "late")).toBe(false);
  const fourth = capture();
  useInsertBasketStore.getState().add({ id: "q", path: "q.tex" });
  expect(fourth.insert(instance, "late")).toBe(false);
  expect(instance.getValue()).toBe(source);
});

function prepareBasket(ids: string[]) {
  const items = ids.map(id => ({ id, path: `${id}.tex` }));
  const target = focus.documentId;
  useTabsStore.getState().openTab({ id: target, title: target, type: "editor", content: source });
  useInsertBasketStore.setState({ scope: "db", items, target });
  instance.setSelection(new Selection(3, 4, 3, 2));
  const registered = {
    a: { path: "a.tex", packages: [] },
    b: { path: "b.tex", packages: [] },
    table: { path: "table.tex", packages: ["booktabs"] },
    moved: { path: "new.tex", packages: [] },
  };
  vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
    switch (cmd) {
      case "basket_sources_cmd": return registered;
      case "get_db_path": return "db";
      case "studio_document_context_cmd": return args.path === target
        ? { kind: "embedded", bounds: [setup, source.indexOf("α"), position(source, source.indexOf("\\end")).byte] }
        : { kind: "auto", bounds: null, preamble: "" };
      case "package_studio_analyze_latex_cmd": return { declarations: [] };
      default: throw Error(cmd);
    }
  });
  vi.mocked(readTextFile).mockImplementation(async path => `body of ${path}`);
  const stage = vi.fn();
  const run = () => quickInsert(basketDestination(instance, items)!, items,
    { defaultEngine: "xelatex", defaultPreamble: "auto" }, () => instance, stage);
  return { run, items, stage };
}

it("quick insertion requires explicit approval after a failure, keeps order and undoes in one step", async () => {
  const { run, items } = prepareBasket(["b", "moved", "a"]);
  const report = await run();
  expect(report).toMatchObject({ ready: 2, review: false, failed: [{ path: "moved.tex" }] });
  expect(readTextFile).not.toHaveBeenCalledWith("moved.tex");
  expect(instance.getValue()).toBe(source);
  expect(useInsertBasketStore.getState().items).toBe(items);
  await report!.proceed!();
  expect(instance.getValue()).toBe(source.replace("😀",
    "% Inserted from: b.tex\r\nbody of b.tex\r\n\r\n% Inserted from: a.tex\r\nbody of a.tex\r\n"));
  expect(useInsertBasketStore.getState().items).toEqual([items[1]]);
  instance.trigger("test", "undo", null);
  expect(instance.getValue()).toBe(source);
  expect(instance.getSelection()).toEqual(new Selection(3, 4, 3, 2));
});

it("reports every error without a proceed action when all sources fail", async () => {
  const { run, items, stage } = prepareBasket(["missing", "a", "b"]);
  vi.mocked(readTextFile).mockRejectedValueOnce(Error("read failed")).mockResolvedValueOnce("  ");
  const report = await run();
  expect(report?.failed.map(f => f.reason)).toEqual([
    i18n.t("database.basket.sourceChanged"), "read failed", i18n.t("composition.problem.empty"),
  ]);
  expect(report?.proceed).toBeUndefined();
  expect(stage).not.toHaveBeenCalled();
  expect(instance.getValue()).toBe(source);
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("does not read sources after a declined destination change or insert into a preamble", async () => {
  const { run, items } = prepareBasket(["a"]);
  useInsertBasketStore.setState({ target: "previous.tex" });
  vi.mocked(ask).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await run();
  expect(ask).toHaveBeenCalledOnce();
  expect(invoke).not.toHaveBeenCalled();
  instance.setPosition({ lineNumber: 1, column: 1 });
  await expect(run()).rejects.toThrow(i18n.t("draftOutput.errors.draft_position"));
  expect(readTextFile).not.toHaveBeenCalled();
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("aborts if Monaco changes during a read or a file changes while awaiting approval", async () => {
  const { run, items } = prepareBasket(["a", "missing"]);
  vi.mocked(readTextFile).mockImplementationOnce(async () => {
    instance.setValue(source);
    instance.setSelection(new Selection(3, 4, 3, 2));
    return "a";
  });
  await expect(run()).rejects.toThrow(i18n.t("database.basket.targetChanged"));
  const report = await run();
  vi.mocked(readTextFile).mockResolvedValueOnce("modified");
  await expect(report!.proceed!()).rejects.toThrow("a.tex");
  expect(instance.getValue()).toBe(source);
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("hands only approved sources to Studio and binds them to the original range and database", async () => {
  const { run, items, stage } = prepareBasket(["missing", "table"]);
  const report = await run();
  expect(report?.review).toBe(true);
  expect(stage).not.toHaveBeenCalled();
  await report!.proceed!();
  const [path, draft] = stage.mock.calls[0];
  const request: BasketReview = draft.fields.get("request");
  expect(path).toBe(focus.documentId);
  expect(request.items).toEqual([items[1]]);
  expect(draft.generated.output.requirements).toEqual([{ packageId: "booktabs", options: [] }]);
  expect(request.current(focus)).toBe(true);
  expect(request.current({ ...focus, selectionStartByte: 0 })).toBe(false);
  useInsertBasketStore.setState({ scope: "other" });
  expect(request.current(focus)).toBe(false);
  expect(instance.getValue()).toBe(source);
  expect(useInsertBasketStore.getState().items).toBe(items);
});

it("invalidates the original Studio request if a cursor is added or an item is reselected", async () => {
  const { run, items, stage } = prepareBasket(["table"]);
  await run();
  const request: BasketReview = stage.mock.calls[0][1].fields.get("request");
  expect(request.current(focus)).toBe(true);
  instance.setSelections([new Selection(3, 4, 3, 2), new Selection(4, 1, 4, 1)]);
  expect(basketDestination(instance, items)).toBeUndefined();
  expect(request.current(focus)).toBe(false);
  instance.setSelection(new Selection(3, 4, 3, 2));
  expect(request.current(focus)).toBe(true);
  useInsertBasketStore.getState().replace(items);
  expect(request.current(focus)).toBe(false);
  expect(instance.getValue()).toBe(source);
});

it("only consumes a full batch after Monaco accepts the edit", async () => {
  const { run, items } = prepareBasket(["a"]);
  const execute = vi.spyOn(instance, "executeEdits").mockReturnValueOnce(false);
  await expect(run()).rejects.toThrow();
  expect(useInsertBasketStore.getState().items).toBe(items);
  expect(instance.getValue()).toBe(source);
  await run();
  expect(execute).toHaveBeenCalledTimes(2);
  expect(instance.getValue()).toContain("body of a.tex");
  expect(useInsertBasketStore.getState().items).toEqual([]);
});

it("rejects stale, overlapping and partial UTF-8 edits without touching the model", () => {
  const invalid = edit(body, body + 2, "");
  invalid.range.start.byte++;
  expect(executeStudioEdits(instance, Selection, source + " ", [replace], focus)).toBe(false);
  expect(executeStudioEdits(instance, Selection, source, [insertPackage, invalid], null)).toBe(false);
  expect(executeStudioEdits(instance, Selection, source, [replace, replace], focus)).toBe(false);
  expect(executeStudioEdits(instance, Selection, source, [replace], { ...focus, selectionStartByte: 0 })).toBe(false);
  expect(instance.getValue()).toBe(source);
  expect(instance.getSelection()).toEqual(originalSelection);
});

it("keeps scroll, selection and prior undo history for external preamble-only changes", () => {
  instance.setValue("αβ\r\n".repeat(120));
  instance.setSelection(originalSelection);
  instance.executeEdits("typing", [{ range: new Selection(100, 1, 100, 1), text: "γ" }]);
  instance.setScrollTop(800);
  const top = instance.getScrollTop();
  expect(top).toBeGreaterThan(0);
  const before = instance.getSelection();
  const version = instance.getModel()!.getVersionId();
  expect(executeStudioEdits(instance, Selection, instance.getValue(), [], null)).toBe(true);
  expect(instance.getScrollTop()).toBe(top);
  expect(instance.getSelection()).toEqual(before);
  expect(instance.getModel()!.getVersionId()).toBe(version);
  instance.focus();
  instance.trigger("test", "undo", null);
  expect(instance.getValue()).toBe("αβ\r\n".repeat(120));
});
