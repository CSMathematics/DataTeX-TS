import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { editor, Selection } from "monaco-editor/esm/vs/editor/editor.api.js";
import { executeStudioEdits } from "./studioEditor";
import { position } from "../components/packages/studioDocument";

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
