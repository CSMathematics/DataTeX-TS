import type { editor, Selection } from "monaco-editor";
import { invoke } from "@tauri-apps/api/core";
import { executeStudioEdits } from "./studioEditor";
import { stringIndexToUtf8ByteOffset, type TextEdit } from "./packageStudioService";
import { useTabsStore } from "../stores/useTabsStore";
import { useInsertBasketStore, type InsertBasketItem } from "../stores/insertBasketStore";

/** Snapshot before any dialog, source read or package analysis. */
function captureEditor(instance: editor.IStandaloneCodeEditor, items?: InsertBasketItem[]) {
  const tab = useTabsStore.getState().getActiveTab();
  const { scope } = useInsertBasketStore.getState();
  const model = instance.getModel();
  const selection = instance.getSelection();
  if (!model || !selection || instance.getSelections()?.length !== 1 || tab?.type !== "editor" || tab.solutionMode?.locked) return;
  const version = model.getVersionId();
  const current = (active: editor.IStandaloneCodeEditor | null) => {
    const now = useTabsStore.getState().getActiveTab();
    const basket = useInsertBasketStore.getState();
    return now?.type === "editor" && now.id === tab.id && !now.solutionMode?.locked &&
      instance === active && !model.isDisposed() && model === active.getModel() && version === model.getVersionId() &&
      active.getSelections()?.length === 1 && active.getSelection()?.equalsSelection(selection) === true &&
      basket.scope === scope && (!items || basket.items === items);
  };
  const source = model.getValue();
  const position = (point: ReturnType<Selection["getStartPosition"]>) => ({
    byte: stringIndexToUtf8ByteOffset(source, model.getOffsetAt(point)), line: point.lineNumber, column: point.column,
  });
  const range = { start: position(selection.getStartPosition()), end: position(selection.getEndPosition()) };
  return { target: tab.id, current, selection, scope, source, range };
}

export function basketDestination(instance: editor.IStandaloneCodeEditor, items: InsertBasketItem[]) {
  const captured = captureEditor(instance, items);
  if (!captured) return;
  const { current, selection, target, scope, source, range } = captured;
  return {
    target, scope, source, range, current,
    insert(active: editor.IStandaloneCodeEditor | null, text: string) {
      if (!current(active)) return false;
      instance.pushUndoStop();
      if (!instance.executeEdits("basket", [{ range: selection, text, forceMoveMarkers: true }])) return false;
      instance.pushUndoStop();
      instance.focus();
      return true;
    },
  };
}

export function draftDestination(instance: editor.IStandaloneCodeEditor, selectionType: typeof Selection,
  active: () => editor.IStandaloneCodeEditor | null) {
  const captured = captureEditor(instance);
  if (!captured) return;
  const { target: path, current, source, range } = captured;
  const start = range.start.byte, end = range.end.byte;
  return {
    destination: { mode: "insert" as const, path, source, start, end },
    current: () => current(active()),
    watch(onChange: () => void) {
      const check = () => { if (!current(active())) onChange(); };
      const listeners = [instance.onDidChangeModelContent(check), instance.onDidChangeCursorSelection(check),
        instance.onDidChangeModel(check)];
      const unsubscribe = useTabsStore.subscribe(s => s.activeTabId, check);
      return () => { unsubscribe(); listeners.forEach(listener => listener.dispose()); };
    },
    apply(body: string, setup: TextEdit | null) {
      if (!current(active())) return false;
      const edits = [...(setup ? [setup] : []), { range, replacement: body }];
      const applied = executeStudioEdits(instance, selectionType, source, edits, {
        source, documentId: path, cursorByte: end, selectionStartByte: start, selectionEndByte: end,
      });
      if (applied) instance.focus();
      return applied;
    },
  };
}

export type DraftTarget = ReturnType<typeof draftDestination>;

export async function basketBody(item: InsertBasketItem, source: string, body: string, target: string) {
  if (!/\\(?:input|include|includegraphics|graphicspath|bibliography|addbibresource)\b/.test(source)) return body;
  const { scope } = useInsertBasketStore.getState();
  return (await invoke<string>("basket_body_cmd", { scope, id: item.id, path: item.path, source, target })).trim();
}
