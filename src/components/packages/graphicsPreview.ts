import type { StoicheiaApplyPayload } from "../../features/stoicheia/bridge/documentBridge";
import {
  applyPackageTextEdits, calculateSourceSha256, planGraphicsDocumentEdit,
  planGraphicsDrawingInsert, planGraphicsTikzpictureEdit,
  type GraphicsDrawingInsertionTarget, type GraphicsDrawingWrapper, type PackageEditPlan,
  type GraphicsTikzpictureFocus,
} from "../../services/packageStudioService";
import { planFragmentDrawing, type GraphicsDraft, type StudioContext, type StudioPlan } from "./studioDocument";

export type GraphicsPreview = { plan: PackageEditPlan; preview?: StudioPlan };

/** Only carry the validated environment across a change to the surrounding document. */
export async function recoverGraphicsPicture(saved: GraphicsDraft, focus: GraphicsTikzpictureFocus) {
  const canvas = saved.draft.canvas;
  const range = focus.target.replacementRange;
  if (!canvas || !saved.uniquePicture || saved.mode.kind !== "tikzpicture" || !range ||
      saved.mode.focus.documentId !== focus.documentId ||
      saved.mode.focus.target.sourceSha256 !== focus.target.sourceSha256) {
    throw new Error("The original drawing could not be matched.");
  }
  const previous = saved.mode.focus;
  const plan = await planGraphicsTikzpictureEdit({
    schemaVersion: 1, revision: Date.now(), documentId: previous.documentId,
    targetFilePath: previous.targetFilePath, baselineSource: saved.baseline,
    baselineSha256: previous.baselineSha256, replacementSource: canvas.source,
    target: { kind: "ordinal", ordinal: previous.target.ordinal },
  });
  if (plan.edits.length !== 1) throw new Error("No drawing changes to recover.");
  return {
    ...canvas,
    source: applyPackageTextEdits(focus.workingSource, [{ range, replacement: plan.edits[0].replacement }]),
    sourceHistory: [focus.workingSource],
    sourceRedoStack: [],
  };
}

/** Project the exact host edits onto the preview. The canvas working source can
 * be a scratch document or contain just one of several drawings. */
export async function planGraphicsSource(
  payload: Readonly<StoicheiaApplyPayload>,
  context: StudioContext | undefined,
  target: GraphicsDrawingInsertionTarget,
  wrapper: GraphicsDrawingWrapper,
): Promise<GraphicsPreview> {
  const source = payload.baselineSource;
  const fragment = context && context.kind !== "embedded";
  if (fragment && payload.target.kind === "fullDocument") {
    throw new Error("Use a single TikZ picture or a new drawing for a fragment.");
  }
  const base = {
    schemaVersion: 1 as const, revision: Date.now(), documentId: payload.documentId,
    targetFilePath: payload.filePath, baselineSource: source,
    baselineSha256: await calculateSourceSha256(source),
  };
  let plan: PackageEditPlan;
  if (payload.target.kind === "newDrawing") {
    const drawing = {
      ...base, drawingSource: payload.nextSource, target, wrapper,
      requiredPackages: ["tikz"], requiredTikzLibraries: [],
    };
    if (fragment) return planFragmentDrawing(context, drawing);
    plan = await planGraphicsDrawingInsert(drawing);
  } else if (payload.target.kind === "tikzpicture") {
    plan = await planGraphicsTikzpictureEdit({
      ...base, replacementSource: payload.nextSource,
      target: { kind: "ordinal", ordinal: payload.target.ordinal },
    });
  } else {
    plan = await planGraphicsDocumentEdit({ ...base, replacementSource: payload.nextSource });
  }
  if (!context) return { plan };
  const original = context.preamble;
  const bounds = context.bounds;
  // Whole-document replacements can also change the document delimiters
  // and trailing source. Show them intact, including those changes.
  const wholeDocument = payload.target.kind === "fullDocument" ||
    (context.kind === "embedded" && !bounds) ||
    (payload.target.kind === "tikzpicture" && bounds && plan.edits.some(({ range }) =>
      range.start.byte < bounds[1] || range.end.byte > bounds[2]));
  const setup = !wholeDocument && bounds && !fragment
    ? plan.edits.filter(edit => edit.range.end.byte <= bounds[0]) : [];
  const bodyEdits = plan.edits.filter(edit => !setup.includes(edit));
  const bodyEdit = bodyEdits[0];
  if (bodyEdits.length > 1 || (!wholeDocument && bounds && bodyEdit &&
    (bodyEdit.range.start.byte < bounds[1] || bodyEdit.range.end.byte > bounds[2]))) {
    throw new Error("Cannot safely separate the drawing from the document preamble.");
  }
  return {
    plan,
    preview: {
      original, preamble: applyPackageTextEdits(original, setup), external: false,
      edits: plan.edits, bodyEdit, body: applyPackageTextEdits(source, bodyEdits),
      proposed: bodyEdit?.replacement ?? "", blocked: null, shellEscape: false,
      wholeDocument: Boolean(wholeDocument),
    },
  };
}
