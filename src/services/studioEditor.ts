import type { editor, Selection } from "monaco-editor";
import {
  stringIndexToUtf8ByteOffset, utf8ByteOffsetToStringIndex,
  type PackageStudioSourceFocus, type TextEdit,
} from "./packageStudioService";

/** Apply one reviewed change to the parked model, preserving its undo selection. */
export function executeStudioEdits(
  editor: editor.IStandaloneCodeEditor, selection: typeof Selection, source: string,
  edits: TextEdit[], focus: PackageStudioSourceFocus | null,
): boolean {
  const model = editor.getModel();
  if (!model || model.getValue() !== source || (focus && focus.source !== source)) return false;
  if (!edits.length) return true;
  const at = (byte: number) => {
    const offset = utf8ByteOffsetToStringIndex(source, byte);
    const position = model.getPositionAt(offset);
    if (model.getOffsetAt(position) !== offset || stringIndexToUtf8ByteOffset(source, offset) !== byte) return null;
    return position;
  };
  const operations: editor.IIdentifiedSingleEditOperation[] = [];
  let previousEnd = 0;
  const sorted = [...edits].sort((a, b) => a.range.start.byte - b.range.start.byte);
  const last = sorted[sorted.length - 1].range;
  if (focus && (focus.selectionStartByte !== last.start.byte || focus.selectionEndByte !== last.end.byte)) return false;
  for (const edit of sorted) {
    const { start, end } = edit.range;
    if (start.byte < previousEnd || end.byte < start.byte) return false;
    const a = at(start.byte), b = at(end.byte);
    if (!a || !b) return false;
    operations.push({ range: selection.fromPositions(a, b), text: edit.replacement, forceMoveMarkers: true });
    previousEnd = end.byte;
  }
  // The body follows every preamble edit. Monaco's inverse ranges already
  // account for inserted lines, UTF-16 columns and normalized line endings.
  const cursor: editor.ICursorStateComputer | undefined = focus
    ? inverse => [selection.fromPositions(inverse[inverse.length - 1].range.getEndPosition())]
    : undefined;
  editor.pushUndoStop();
  if (!editor.executeEdits("package-studio", operations, cursor)) return false;
  editor.pushUndoStop();
  const position = editor.getPosition();
  if (focus && position) editor.revealPositionInCenterIfOutsideViewport(position);
  return true;
}
