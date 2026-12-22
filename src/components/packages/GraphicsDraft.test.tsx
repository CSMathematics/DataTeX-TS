import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useEditorStore } from "../../features/stoicheia/store";
import { getHostDocumentSession, resetHostDocumentBridgeForTests } from "../../features/stoicheia/bridge/documentBridge";
import { PackageStudioWorkspace } from "./PackageStudioWorkspace";
import { position, type StudioHost } from "./studioDocument";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../stores/databaseStore", () => ({ useDatabaseStore: {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key }),
}));
vi.mock("./StudioSource", () => ({ StudioSource: () => null }));
vi.mock("../../features/stoicheia/App", () => ({ default: () => <div data-testid="canvas" /> }));
vi.mock("./LazyStoicheiaPackageStudio", async () => ({
  LazyStoicheiaPackageStudio: (await import("../../features/stoicheia/bridge/StoicheiaPackageStudioAdapter"))
    .StoicheiaPackageStudioAdapter,
}));

const host: StudioHost = {
  sessions: new Map(), check: () => true, apply: vi.fn(), openLibrary: vi.fn(),
  defaultPreamble: "auto", defaultEngine: "pdflatex",
};
const path = "diagram.tex";
const source = "π OLD τέλος";
const state = useEditorStore.getState;
const canvas = () => screen.findByTestId("canvas");
const workspace = (content = source, file = path, graphics = true, selection = false) => (
  <MantineProvider env="test">
    <PackageStudioWorkspace studioHost={host} activeBuilderId={graphics ? "graphics-studio" : "other"}
      activeFileFocus={selection ? {
        documentId: file, source: content, cursorByte: 4, selectionStartByte: 1, selectionEndByte: 4,
      } : null}
      activeFilePath={file} activeFileContent={content} onSelectBuilder={vi.fn()} onBackToEditor={vi.fn()}
      onInsertCode={vi.fn()} onApplyBuilderConfiguration={vi.fn()}
      builders={["graphics-studio", "other"].map(id => ({
        id, displayName: id, category: "graphics", schemaVersion: 1, packageIds: [], outputTargets: [],
        description: "", supportLevel: "nativeEditable",
        capabilities: { supportsPreview: true, supportsPresets: false, supportsImport: true, requiresExactCompile: false },
      }))} />
  </MantineProvider>
);

beforeEach(() => {
  host.sessions.clear();
  resetHostDocumentBridgeForTests();
  vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
    const request = args?.request;
    const text = request?.baselineSource ?? "";
    const start = text.indexOf("OLD");
    const range = { start: position(text, Math.max(0, start)), end: position(text, Math.max(0, start + 3)) };
    const target = { ordinal: 0, label: "Picture", sourceSha256: "old", baselineRange: range, replacementRange: range };
    switch (cmd) {
      case "studio_document_context_cmd":
        return { kind: "auto", bounds: null, preamble: "", label: "Auto", engine: "pdflatex" };
      case "package_studio_analyze_latex_cmd":
        return { packages: [], declarations: [], diagnostics: [] };
      case "package_studio_discover_graphics_tikzpictures_cmd":
        return { baselineSha256: request.baselineSha256, targets: start < 0 ? [] :
          text.endsWith("OLD") ? [target, { ...target, ordinal: 1 }] : [target] };
      case "package_studio_prepare_graphics_tikzpicture_cmd":
        return { ...request, target, workingSource: text };
      case "package_studio_prepare_graphics_new_drawing_cmd":
        return { source: "template", sourceSha256: "blank" };
      case "package_studio_plan_graphics_tikzpicture_edit_cmd":
        expect(request.baselineSource).toBe(source);
        expect(request.replacementSource).toBe("π NEW τέλος");
        return { edits: [{ range, replacement: "NEW" }] };
      default: throw new Error(cmd);
    }
  });
});
afterEach(cleanup);

it("preserves source, canvas view and Undo/Redo across wizards, tabs and a fresh workspace", async () => {
  const view = render(workspace());
  await canvas();
  const sessionId = getHostDocumentSession()!.sessionId;
  state().setSource("first");
  state().setSource("second");
  state().undoSource();
  state().setCanvasView({ zoomLevel: 2, pan: { x: 42, y: 7 } });
  view.rerender(workspace(source, path, false));
  expect(screen.queryByTestId("canvas")).toBeNull();
  view.rerender(workspace());
  await canvas();
  expect(state().source).toBe("first");
  expect(getHostDocumentSession()!.sessionId).not.toBe(sessionId);
  view.rerender(workspace(source, "second.tex"));
  await canvas();
  expect(state().source).toBe(source);
  state().setSource("other file");
  view.unmount();
  render(workspace());
  await canvas();
  expect(state()).toMatchObject({ source: "first", zoomLevel: 2, pan: { x: 42, y: 7 } });
  state().redoSource();
  expect(state().source).toBe("second");
  state().undoSource();
  state().undoSource();
  expect(state().source).toBe(source);
});

it("blocks ambiguous targets and recovers only the drawing after the surrounding source changes", async () => {
  const view = render(workspace());
  await canvas();
  state().setSource("π NEW τέλος");
  view.unmount();
  const ambiguous = render(workspace(source + " OLD"));
  await screen.findByDisplayValue("π NEW τέλος");
  expect(screen.queryByTestId("canvas")).toBeNull();
  expect(screen.queryByText(/Recover on unchanged/)).toBeNull();
  ambiguous.unmount();
  const changed = "😀 " + source;
  render(workspace(changed));
  fireEvent.click(await screen.findByText(/Recover on unchanged/));
  await canvas();
  expect(getHostDocumentSession()?.baselineSource).toBe(changed);
  expect(state().source).toBe("😀 π NEW τέλος");
  expect(state().sourceHistory).toEqual([changed]);
  expect(host.apply).not.toHaveBeenCalled();
});

it("does not retarget a draft when one of the original identical pictures disappears", async () => {
  const view = render(workspace(source + " OLD"));
  fireEvent.click((await screen.findAllByText("Edit this drawing"))[0]);
  await canvas();
  state().setSource("local edit");
  view.unmount();
  render(workspace());
  await screen.findByDisplayValue("local edit");
  expect(screen.queryByText(/Recover on unchanged/)).toBeNull();
  fireEvent.click(screen.getByText("Discard draft"));
  expect(host.sessions.get(path)?.graphics).toBeDefined();
  fireEvent.click(screen.getByText("Confirm discard"));
  expect(host.sessions.get(path)?.graphics).toBeUndefined();
  fireEvent.click(screen.getByText("Edit this drawing"));
  await canvas();
  expect(state().source).toBe(source);
});

it("keeps a new drawing and its caption, but resets stale insertion offsets", async () => {
  const view = render(workspace("empty", path, true, true));
  fireEvent.click(await screen.findByText("Create new drawing"));
  fireEvent.click(screen.getByText("Create blank drawing"));
  await canvas();
  state().setSource("local drawing");
  fireEvent.click(screen.getByText("Insertion options"));
  fireEvent.change(screen.getByLabelText("Container"), { target: { value: "figure" } });
  fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Σχήμα" } });
  view.unmount();
  const reopened = render(workspace("empty"));
  await canvas();
  expect(state().source).toBe("local drawing");
  expect(host.sessions.get(path)!.graphics!.target).toEqual({ kind: "selection", startByte: 1, endByte: 4 });
  reopened.unmount();
  render(workspace("changed"));
  fireEvent.click(await screen.findByText("Resume at end of document"));
  await canvas();
  expect(state().source).toBe("local drawing");
  expect(host.sessions.get(path)!.graphics).toMatchObject({
    baseline: "changed", target: { kind: "beforeEndDocument" }, wrapper: { kind: "figure", caption: "Σχήμα" },
  });
  fireEvent.click(screen.getByText("Change target"));
  fireEvent.click(screen.getByText("Discard and choose"));
  expect(host.sessions.get(path)!.graphics).toBeUndefined();
});
