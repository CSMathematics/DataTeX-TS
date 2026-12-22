import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { StoicheiaApplyPayload } from "../../features/stoicheia/bridge/documentBridge";
import { applyPackageTextEdits } from "../../services/packageStudioService";
import { planGraphicsSource } from "./graphicsPreview";
import { position, type StudioContext } from "./studioDocument";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
beforeEach(() => vi.mocked(invoke).mockReset());

const preamble = "\\documentclass{article}\r\n% α\r\n";
const prefix = preamble + "\\begin{document}";
const source = `${prefix}\r\nπ😀 FIRST SECOND\r\n\\end{document}`;
const point = (at: number) => position(source, at);
const end = source.indexOf("\\end");
const context: StudioContext = {
  kind: "embedded", bounds: [point(preamble.length).byte, point(prefix.length).byte, point(end).byte],
  preamble, engine: "", label: "", preambleId: null, preamblePath: null, assigned: null, resourceId: null,
};
const payload: StoicheiaApplyPayload = {
  sessionId: "session", documentId: "f.tex", filePath: "f.tex", sourceRevision: "revision",
  baselineSource: source, nextSource: "scratch", target: { kind: "newDrawing" },
};
const target = { kind: "beforeEndDocument" } as const;
const wrapper = { kind: "figure", centering: true, caption: "Δ" } as const;

it("uses the reviewed figure wrapper and separates embedded dependencies at host byte offsets", async () => {
  const setup = point(preamble.length);
  const drawing = "\\begin{figure}NEW\\end{figure}";
  vi.mocked(invoke).mockResolvedValueOnce({ edits: [
    { range: { start: point(end), end: point(end) }, replacement: drawing },
    { range: { start: setup, end: setup }, replacement: "\\usepackage{tikz}\r\n" },
  ] });
  const { preview, plan } = await planGraphicsSource(payload, context, target, wrapper);
  expect(invoke).toHaveBeenCalledWith("package_studio_plan_graphics_drawing_insert_cmd", {
    request: expect.objectContaining({ target, wrapper, drawingSource: "scratch", baselineSource: source }),
  });
  expect(preview?.preamble).toBe(preamble + "\\usepackage{tikz}\r\n");
  expect(preview?.body).toBe(source.replace("\\end", drawing + "\\end"));
  expect(applyPackageTextEdits(source, plan.edits)).toBe(preview!.body.replace(preamble, preview!.preamble));
  expect(preview?.external).toBe(false);
});

it("shows unchanged siblings for a focused drawing, including in an external fragment", async () => {
  const a = source.indexOf("SECOND");
  vi.mocked(invoke).mockResolvedValueOnce({ edits: [
    { range: { start: point(a), end: point(a + 6) }, replacement: "UPDATED" },
  ] });
  const { preview } = await planGraphicsSource({ ...payload, target: { kind: "tikzpicture", ordinal: 1 } },
    { ...context, kind: "user", bounds: null }, target, wrapper);
  expect(preview?.body).toBe(source.replace("SECOND", "UPDATED"));
  expect(preview?.preamble).toBe(preamble);
  expect(invoke).toHaveBeenCalledWith("package_studio_plan_graphics_tikzpicture_edit_cmd",
    { request: expect.objectContaining({ target: { kind: "ordinal", ordinal: 1 } }) });
});

it("shows the entire replacement including changed delimiters and refuses full-document mode on fragments", async () => {
  const full = { ...payload, target: { kind: "fullDocument" } as const, nextSource: "replacement" };
  vi.mocked(invoke).mockResolvedValueOnce({ edits: [
    { range: { start: point(0), end: point(source.length) }, replacement: full.nextSource },
  ] });
  expect((await planGraphicsSource(full, context, target, wrapper)).preview)
    .toMatchObject({ wholeDocument: true, body: full.nextSource });
  await expect(planGraphicsSource(full, { ...context, kind: "auto" }, target, wrapper)).rejects.toThrow("fragment");
  expect(invoke).toHaveBeenCalledTimes(1);
});
