import { invoke } from "@tauri-apps/api/core";
import type { StoicheiaCanvasState } from "../../features/stoicheia/bridge/documentBridge";
import { missingSetup } from "../../services/fragmentRequirements";
import {
  applyPackageTextEdits, planApplyBuilderConfiguration, calculateSourceSha256, planGraphicsDrawingInsert,
  type GraphicsDrawingInsertRequest, type PackageEditPlan,
  type GraphicsDrawingInsertionTarget, type GraphicsDrawingWrapper, type GraphicsNewDrawingTemplate,
  type GraphicsTikzpictureFocus,
  stringIndexToUtf8ByteOffset as byte, utf8ByteOffsetToStringIndex as index,
  type BuilderOutput, type BuilderPackageRequirement, type LatexPackageAnalysis,
  type ManagedGeneratedBlock, type PackageStudioSourceFocus, type TextEdit,
} from "../../services/packageStudioService";

export interface StudioContext {
  kind: "embedded" | "user" | "builtin" | "auto" | "unregistered";
  bounds: [number, number, number] | null;
  resourceId: string | null;
  assignmentCount?: number | null;
  assigned: string | null;
  preambleId: string | null;
  preamblePath: string | null;
  label: string;
  preamble: string;
  engine: string;
}

export interface StudioHost {
  sessions: Map<string, StudioSession>;
  engine?: string;
  defaultEngine: string;
  defaultPreamble: string;
  openLibrary: (id?: string, resourceId?: string) => void;
  check: (path: string, source: string, external?: string | null) => boolean;
  apply: (path: string, source: string, edits: TextEdit[], focus: PackageStudioSourceFocus | null) => boolean;
}

export interface StudioDraft {
  fields: Map<string, unknown>;
  importedSource?: string;
  generated?: { request: unknown; output: unknown };
  included?: boolean;
  snippet?: string;
  snippetPending?: boolean;
  snippetError?: string;
  dependencies?: ManagedGeneratedBlock[];
  error?: string;
  scroll?: number;
}

export type GraphicsStudioSessionMode =
  | Readonly<{ kind: "fullDocument"; baselineSha256: string }>
  | Readonly<{ kind: "tikzpicture"; focus: GraphicsTikzpictureFocus }>
  | Readonly<{ kind: "newDrawing"; draftId: string; template: GraphicsNewDrawingTemplate }>;

export interface GraphicsDraft {
  baseline: string;
  mode: GraphicsStudioSessionMode;
  uniquePicture: boolean;
  draft: { canvas?: StoicheiaCanvasState };
  target: GraphicsDrawingInsertionTarget;
  wrapper: GraphicsDrawingWrapper;
  focus?: PackageStudioSourceFocus;
  preview: boolean;
}

export interface StudioSession {
  drafts: Record<string, StudioDraft>;
  graphics?: GraphicsDraft;
  mode?: "Live" | "Original" | "Diff";
  focus?: PackageStudioSourceFocus;
  restore?: () => Promise<void>;
}

export function resolveDocument(host: Pick<StudioHost, "engine" | "defaultEngine" | "defaultPreamble">, path: string, source: string, includeUsage = true) {
  return invoke<StudioContext>("studio_document_context_cmd", {
    path, source, includeUsage, engine: host.engine, defaultEngine: host.defaultEngine, defaultPreamble: host.defaultPreamble,
  });
}

const setupBlocks: Record<string, string> = {
  "code-highlighting": "code-highlighting",
  enumitem: "enumitem-setup",
  fancyhdr: "fancyhdr-setup",
  xcolor: "xcolor-palette",
};

// Keep the generator wire format compatible with older presets and the graphics bridge.
export function destinations(id: string, draft: StudioDraft) {
  const generated = draft.generated;
  if (!generated || generated.request !== draft.fields.get("request") || draft.snippetPending) return null;
  const output = generated.output as BuilderOutput;
  const request = generated.request as { snippetMode?: string };
  let block = setupBlocks[id];
  if (id === "siunitx" && request.snippetMode === "setup") block = "siunitx-setup";
  if (id === "math") {
    const declaration = output.code.match(/^\\(?:DeclarePairedDelimiter\\([a-zA-Z]+)|newtagform\{([^}]+)\})/);
    if (declaration) block = `math-${declaration[1] || declaration[2]}`;
    else if (/^\\(?:DeclarePairedDelimiter|newtagform)/.test(output.code)) block = "math-definition";
  }
  const preambleOnly = id === "geometry" || Boolean(block);
  return {
    requirements: output.requirements,
    blocks: block && output.code.trim() ? [{ blockId: block, code: output.code }] : draft.dependencies ?? [],
    body: preambleOnly ? draft.snippet || "" : output.code,
    error: output.warnings.find(w => w.severity === "error")?.message,
    shellEscape: output.buildProfile?.shellEscapeRequired,
  };
}

export function mergeRequirements(
  analysis: LatexPackageAnalysis,
  requirements: BuilderPackageRequirement[],
  configuringGeometry = false,
) {
  const packages = new Map<string, string[]>();
  const updates: string[] = [];
  for (const { packageId, options } of requirements) {
    const current = analysis.declarations.filter(d =>
      (d.kind === "usePackage" || d.kind === "requirePackage") && d.name === packageId);
    if (current.length > 1 && options.length) throw new Error(`Multiple declarations: ${packageId}`);
    const previous = packages.get(packageId);
    const merged = previous ?? [...(current[0]?.options ?? [])];
    if (configuringGeometry && packageId === "geometry" && !previous) {
      // Remove only optional settings controlled by the wizard when toggled off.
      const managed = /^(columnsep|marginparsep|marginparwidth|includemp|headheight|headsep|footskip|bindingoffset|hoffset|voffset|includehead|includefoot|asymmetric)$/;
      const keys = options.map(option => option.split("=")[0].trim());
      for (let i = merged.length - 1; i >= 0; i--) {
        const key = merged[i].split("=")[0].trim();
        if (managed.test(key) && !keys.includes(key)) {
          merged.splice(i, 1);
          if (!updates.includes(packageId)) updates.push(packageId);
        }
      }
    }
    for (const option of options) {
      if (merged.includes(option)) continue;
      const key = option.split("=")[0].trim();
      const conflict = merged.findIndex(v => v.split("=")[0].trim() === key);
      if (conflict >= 0) {
        if (previous || packageId !== "geometry") throw new Error(`Conflicting options: ${packageId} · ${key}`);
        merged[conflict] = option;
      } else merged.push(option);
      if (current.length && !updates.includes(packageId)) updates.push(packageId);
    }
    packages.set(packageId, merged);
  }
  return { requirements: Array.from(packages, ([packageId, options]) => ({ packageId, options })), updates };
}

export function position(source: string, offset: number) {
  const prefix = source.slice(0, offset);
  return { byte: byte(source, offset), line: prefix.split("\n").length, column: offset - prefix.lastIndexOf("\n") };
}

export function bodyRange(context: StudioContext, source: string) {
  if (context.bounds) return [index(source, context.bounds[1]), index(source, context.bounds[2])] as const;
  return context.kind === "embedded" ? null : [0, source.length] as const;
}

export async function planStudio(
  context: StudioContext, source: string, analysis: LatexPackageAnalysis | null,
  drafts: Record<string, StudioDraft>, focus: PackageStudioSourceFocus | null,
) {
  const requirements: BuilderPackageRequirement[] = [];
  const blocks: ManagedGeneratedBlock[] = [];
  const snippets: string[] = [];
  let shellEscape = false;
  for (const [id, draft] of Object.entries(drafts)) {
    if (!draft.included) continue;
    if (draft.error) throw new Error(draft.error);
    if (draft.snippetError) throw new Error(draft.snippetError);
    const result = destinations(id, draft);
    if (!result) return null;
    if (result.error) throw new Error(result.error);
    requirements.push(...result.requirements);
    if (id !== "basket") blocks.push(...result.blocks);
    if (result.body) snippets.push(result.body);
    shellEscape ||= Boolean(result.shellEscape);
  }
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const edits: TextEdit[] = [];
  const original = context.preamble;
  let preamble = original;
  let blocked: "registration" | "position" | null = null;
  if (requirements.length || blocks.length) {
    if (context.kind === "unregistered") blocked = "registration";
    else {
      if (!analysis) return null;
      const merged = mergeRequirements(analysis, requirements, drafts.geometry?.included);
      if (drafts.basket?.included && drafts.basket.dependencies?.length) {
        blocks.push(...missingSetup(drafts.basket.dependencies,
          [original, ...blocks.map(block => block.code)].join("\n"), analysis));
      }
      // Only update declarations that gained options. A missing requirement never
      // authorizes deleting a package another builder or hand-written code uses.
      const plan = await planApplyBuilderConfiguration({
        source: original, revision: analysis.revision, enabled: true, builderId: "studio",
        managedPackageIds: merged.updates, requirements: merged.requirements, generatedBlocks: blocks,
      });
      const error = plan.diagnostics.find(d => d.severity === "error");
      if (error) throw new Error(error.message);
      const changes = plan.edits.map(edit => ({
        ...edit, replacement: edit.replacement.replace(/\r?\n/g, original.includes("\r\n") ? "\r\n" : "\n"),
      }));
      preamble = applyPackageTextEdits(original, changes);
      if (context.kind === "embedded") edits.push(...changes);
    }
  }
  let bodyEdit: TextEdit | undefined;
  if (snippets.length) {
    const range = bodyRange(context, source);
    if (!range || !focus || focus.source !== source ||
      focus.selectionStartByte < byte(source, range[0]) || focus.selectionEndByte > byte(source, range[1])) {
      blocked ??= "position";
    } else {
      const start = index(source, focus.selectionStartByte);
      const end = index(source, focus.selectionEndByte);
      bodyEdit = {
        range: { start: position(source, start), end: position(source, end) },
        replacement: snippets.join("\n").replace(/\r?\n/g, eol),
      };
      edits.push(bodyEdit);
    }
  }
  return {
    preamble, original, bodyEdit, edits, blocked, shellEscape,
    external: context.kind !== "embedded" && original !== preamble,
    body: bodyEdit ? applyPackageTextEdits(source, [bodyEdit]) : source,
    proposed: snippets.join("\n"),
  };
}

export type StudioPlan = NonNullable<Awaited<ReturnType<typeof planStudio>>> & { wholeDocument?: boolean };

/** Give the existing Rust planner the same virtual document as compilation.
 * Only edits inside the original fragment may reach the graphics bridge. */
export async function planFragmentDrawing(
  context: StudioContext, request: GraphicsDrawingInsertRequest,
): Promise<{ plan: PackageEditPlan; preview: StudioPlan }> {
  const source = request.baselineSource;
  if (context.kind === "unregistered" || !context.preamble) {
    throw new Error("Register the fragment and select its compilation preamble before inserting a drawing.");
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const setupSource = context.preamble.endsWith("\n") ? context.preamble : context.preamble + newline;
  const prefix = setupSource + (context.bounds ? "" : `\\begin{document}${newline}`);
  const baselineSource = prefix + source + (context.bounds ? "" : `${newline}\\end{document}`);
  const delta = byte(prefix, prefix.length);
  const limit = byte(source, source.length);
  const target = request.target;
  const combined = await planGraphicsDrawingInsert({
    ...request, baselineSource, baselineSha256: await calculateSourceSha256(baselineSource),
    target: target.kind === "selection"
      ? { kind: "selection", startByte: delta + target.startByte, endByte: delta + target.endByte }
      : { kind: "cursor", byte: delta + (target.kind === "cursor" ? target.byte : context.bounds?.[2] ?? limit) },
  });
  const edits: TextEdit[] = [];
  const setup: TextEdit[] = [];
  const preambleLength = byte(setupSource, setupSource.length);
  for (const edit of combined.edits) {
    const a = edit.range.start.byte, b = edit.range.end.byte;
    if (b <= preambleLength) setup.push(edit);
    else if (a >= delta && b <= delta + limit) {
      edits.push({ replacement: edit.replacement, range: {
        start: position(source, index(source, a - delta)),
        end: position(source, index(source, b - delta)),
      } });
    } else throw new Error("TikZ edit crosses a document boundary.");
  }
  const preamble = setup.length ? applyPackageTextEdits(setupSource, setup) : context.preamble;
  return {
    plan: { ...combined, edits },
    preview: {
      original: context.preamble, preamble, external: setup.length > 0,
      edits, bodyEdit: edits[0], body: applyPackageTextEdits(source, edits),
      proposed: edits[0]?.replacement ?? "", blocked: null, shellEscape: false,
    },
  };
}
