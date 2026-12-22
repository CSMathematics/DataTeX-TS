import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { fragmentRequirements, missingSetup, portableSetup } from "../../services/fragmentRequirements";
import { applyPackageTextEdits, type LatexPackageAnalysis } from "../../services/packageStudioService";
import { destinations, mergeRequirements, planFragmentDrawing, planStudio, position, type StudioContext, type StudioDraft } from "./studioDocument";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
beforeEach(() => vi.mocked(invoke).mockReset());

const preamble = "\\documentclass{article}\n";
const fragment: StudioContext = {
  preamble, label: "Article", kind: "builtin", engine: "pdflatex", bounds: null,
  resourceId: "file", assigned: null, preamblePath: null, preambleId: "builtin:article",
};
const analysis: LatexPackageAnalysis = {
  revision: 1, schemaVersion: 1, packages: [], declarations: [], documentClass: null, diagnostics: [],
};
const focus = (source: string, a: number, b = a) => ({
  source, documentId: "test.tex", cursorByte: position(source, b).byte,
  selectionStartByte: position(source, a).byte, selectionEndByte: position(source, b).byte,
});
function draft(code: string, packageId = "", request = {}): StudioDraft {
  const requirements = packageId ? [{ packageId, options: [] }] : [];
  return {
    fields: new Map([["request", request]]), included: true,
    generated: { request, output: { code, requirements, warnings: [] } },
  };
}
const setup = "\\usepackage{geometry}\n\\usepackage{booktabs}\n";
const mockSetup = () => {
  const end = position(preamble, preamble.length);
  vi.mocked(invoke).mockResolvedValueOnce({ edits: [{ range: { start: end, end }, replacement: setup }], diagnostics: [] });
};

it("combines wizards and never sends the fragment text to the package planner", async () => {
  mockSetup();
  const source = "Αυτό 😀 εδώ";
  const plan = await planStudio(fragment, source, analysis, {
    geometry: draft("ignored", "geometry"), tables: draft("TABLE", "booktabs"),
  }, focus(source, 8, 11));
  expect(invoke).toHaveBeenCalledWith("package_studio_plan_apply_builder_configuration_cmd", {
    request: expect.objectContaining({ source: preamble, managedPackageIds: [], requirements: [
      { packageId: "geometry", options: [] }, { packageId: "booktabs", options: [] },
    ] }),
  });
  expect(plan?.preamble).toBe(preamble + setup);
  expect(plan?.external).toBe(true);
  expect(applyPackageTextEdits(source, plan!.edits)).toBe("Αυτό 😀 TABLE");
});

it("combines embedded edits at original byte offsets and rejects a cursor outside Body", async () => {
  const prefix = preamble + "\\begin{document}\n";
  const source = prefix + "Εδώ\n\\end{document}";
  const context: StudioContext = { ...fragment, kind: "embedded",
    bounds: [preamble.length, prefix.length - 1, position(source, prefix.length + 4).byte] };
  const drafts = { geometry: draft("", "geometry"), tables: draft("TABLE", "booktabs") };
  mockSetup();
  const plan = await planStudio(context, source, analysis, drafts, focus(source, prefix.length + 3));
  expect(applyPackageTextEdits(source, plan!.edits)).toBe(source.replace(preamble, preamble + setup).replace("Εδώ", "ΕδώTABLE"));
  mockSetup();
  expect((await planStudio(context, source, analysis, drafts, focus(source, 2)))?.blocked).toBe("position");
});

it("does not apply obsolete generation results, default values or unresolved dependencies", async () => {
  const geometry = draft("", "geometry");
  geometry.included = false;
  expect((await planStudio(fragment, "", analysis, { geometry }, null))?.edits).toEqual([]);
  geometry.included = true;
  expect((await planStudio({ ...fragment, kind: "unregistered" }, "", null, { geometry }, null))?.blocked).toBe("registration");
  geometry.fields.set("request", {});
  expect(await planStudio(fragment, "", analysis, { geometry }, null)).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});

it("routes definitions and SI setup separately from expressions", () => {
  expect(destinations("math", draft("\\DeclarePairedDelimiter\\abs{(}{)}"))?.body).toBe("");
  expect(destinations("math", draft("\\newtagform{foo}{[}{]}"))?.blocks).toHaveLength(1);
  expect(destinations("math", draft("x+y"))?.body).toBe("x+y");
  expect(destinations("siunitx", draft("\\sisetup{}", "", { snippetMode: "setup" }))?.body).toBe("");
  expect(destinations("siunitx", draft("\\qty{1}{m}"))?.body).toBe("\\qty{1}{m}");
});

it("deduplicates compatible options and stops for conflicts", () => {
  const req = (option: string) => ({ packageId: "xcolor", options: [option] });
  expect(mergeRequirements(analysis, [req("table"), req("dvipsnames"), req("table")]).requirements)
    .toEqual([{ packageId: "xcolor", options: ["table", "dvipsnames"] }]);
  expect(() => mergeRequirements(analysis, [req("mode=a"), req("mode=b")])).toThrow("Conflicting");
});

it("offers only body dependencies for an imported table and drawing", () => {
  expect(fragmentRequirements("\\toprule \\cellcolor{red} \\begin{tikzpicture}\n% \\multirow", ["booktabs"]))
    .toEqual([{ packageId: "booktabs", options: [] }, { packageId: "tikz", options: [] },
      { packageId: "xcolor", options: ["table"] }]);
});

it("carries used definitions, TikZ libraries and package options without copying source page layout", () => {
  const at = position("", 0);
  const range = { start: at, end: at };
  const from: LatexPackageAnalysis = { ...analysis, declarations: [
    { kind: "tikzLibrary", name: "arrows.meta", options: [], raw: "", range, commandRange: range },
    { kind: "usePackage", name: "xcolor", options: ["dvipsnames"], raw: "", range, commandRange: range },
  ] };
  const setup = portableSetup("\\begin{tikzpicture}\\draw[accent] (0,0);\\end{tikzpicture}\n$\\abs{x}$",
    "\\usepackage{geometry}\n\\definecolor{blueA}{HTML}{123456}\n\\colorlet{accent}{blueA!40}\n\\definecolor{unused}{HTML}{FFFFFF}\n\\DeclarePairedDelimiter\\abs{(}{)}",
    from, []);
  expect(setup.requirements).toContainEqual({ packageId: "xcolor", options: ["dvipsnames"] });
  expect(setup.requirements.map(r => r.packageId)).toEqual(["tikz", "mathtools", "xcolor"]);
  expect(setup.blocks.map(b => b.code)).toEqual(["\\definecolor{blueA}{HTML}{123456}", "\\colorlet{accent}{blueA!40}",
    "\\DeclarePairedDelimiter\\abs{(}{)}", "\\usetikzlibrary{arrows.meta}"]);
  expect(missingSetup(setup.blocks, setup.blocks.map(b => b.code).join("\n"), from)).toEqual([]);
  expect(() => missingSetup(setup.blocks, "\\definecolor{blueA}{HTML}{111111}", analysis)).toThrow("Conflicting definition");
});

it("removes switched-off geometry flags while preserving unrelated options", () => {
  const at = position("", 0);
  const range = { start: at, end: at };
  const current: LatexPackageAnalysis = { ...analysis, declarations: [
    { kind: "usePackage", name: "geometry", options: ["a4paper", "includehead", "top=2cm"], raw: "", range, commandRange: range },
  ] };
  const req = [{ packageId: "geometry", options: ["top=2cm"] }];
  expect(mergeRequirements(current, req, true)).toEqual({
    requirements: [{ packageId: "geometry", options: ["a4paper", "top=2cm"] }], updates: ["geometry"],
  });
  expect(mergeRequirements(current, req).updates).toEqual([]);
});

it("preserves CRLF and waits for pending body snippets", async () => {
  const source = "π\r\n";
  const code = draft("one\ntwo");
  code.snippetPending = true;
  expect(await planStudio(fragment, source, analysis, { tables: code }, focus(source, 3))).toBeNull();
  code.snippetPending = false;
  const plan = await planStudio(fragment, source, analysis, { tables: code }, focus(source, 3));
  expect(plan?.body).toBe("π\r\none\r\ntwo");
});

it("maps a TikZ insertion from the compilation wrapper back to UTF-8 fragment coordinates", async () => {
  const source = "Σχήμα:";
  vi.mocked(invoke).mockImplementationOnce(async (_, args: any) => {
    const text = args.request.baselineSource;
    const cursor = position(text, text.indexOf(source) + source.length);
    const anchor = position(text, preamble.length);
    return { edits: [
      { range: { start: anchor, end: anchor }, replacement: "\\usepackage{tikz}\n" },
      { range: { start: cursor, end: cursor }, replacement: "FIG" },
    ] };
  });
  const { plan, preview } = await planFragmentDrawing(fragment, {
    schemaVersion: 1, revision: 1, documentId: "test.tex", targetFilePath: "test.tex",
    baselineSource: source, baselineSha256: "", target: { kind: "beforeEndDocument" }, drawingSource: "FIG",
  });
  expect(preview.preamble).toContain("\\usepackage{tikz}");
  expect(applyPackageTextEdits(source, plan.edits)).toBe("Σχήμα:FIG");
});
