import { useCallback, useState } from "react";
import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { StoicheiaPackageStudioAdapterProps } from "../../features/stoicheia/bridge/StoicheiaPackageStudioAdapter";
import type { PackageEditPlan, PackageStudioEditReview } from "../../services/packageStudioService";
import { PackageStudioWorkspace } from "./PackageStudioWorkspace";
import { position, type StudioHost } from "./studioDocument";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../stores/databaseStore", () => ({ useDatabaseStore: {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key }),
}));
vi.mock("./StudioSource", () => ({
  StudioSource: ({ live }: { live: string }) => <pre data-testid="source">{live}</pre>,
}));
let adapter: StoicheiaPackageStudioAdapterProps;
vi.mock("./LazyStoicheiaPackageStudio", () => ({
  LazyStoicheiaPackageStudio: (props: StoicheiaPackageStudioAdapterProps) => {
    adapter = props;
    return <div data-testid="canvas" />;
  },
}));
afterEach(cleanup);

it("keeps the canvas mounted, cancels outdated previews and commits only the confirmed source", async () => {
  const source = "π OLD τέλος";
  const path = "diagram.tex";
  const host: StudioHost = {
    sessions: new Map(), check: () => true, apply: vi.fn(), openLibrary: vi.fn(),
    defaultPreamble: "auto", defaultEngine: "pdflatex",
  };
  const apply = vi.fn(() => true);
  const commit = vi.fn(() => true);
  const save = vi.fn(async () => true);
  const range = { start: position(source, 2), end: position(source, 5) };
  const target = { ordinal: 0, label: "Drawing", baselineRange: range };
  let release: (() => void) | undefined;
  vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
    switch (cmd) {
      case "studio_document_context_cmd":
        return { kind: "auto", bounds: null, preamble: "\\documentclass{article}\n", label: "Auto", engine: "pdflatex" };
      case "package_studio_analyze_latex_cmd":
        return { packages: [], declarations: [], diagnostics: [] };
      case "package_studio_discover_graphics_tikzpictures_cmd":
        return { baselineSha256: args.request.baselineSha256, targets: [target] };
      case "package_studio_prepare_graphics_tikzpicture_cmd":
        return { baselineSha256: args.request.baselineSha256, target, workingSource: "OLD" };
      case "package_studio_plan_graphics_tikzpicture_edit_cmd": {
        const replacement = args.request.replacementSource;
        if (replacement === "slow") await new Promise<void>(resolve => { release = resolve; });
        return { edits: [{ range, replacement }], diagnostics: [] };
      }
      default: throw new Error(cmd);
    }
  });
  function Workspace() {
    const [review, setReview] = useState<PackageStudioEditReview | null>(null);
    const dismiss = useCallback(() => setReview(null), []);
    const request = useCallback((plan: PackageEditPlan, source: string, targetFilePath: string) => {
      setReview({ plan, source, targetFilePath });
      return true;
    }, []);
    return <MantineProvider env="test">
      <PackageStudioWorkspace studioHost={host} activeBuilderId="graphics-studio" activeFilePath={path}
        activeFileContent={source} onReviewEditPlan={request} pendingEditReview={review}
        onDismissPendingEditPlan={dismiss} onApplyPendingEditPlan={apply} onSaveHostDocument={save} onSelectBuilder={vi.fn()}
        onBackToEditor={vi.fn()} onInsertCode={vi.fn()} onApplyBuilderConfiguration={vi.fn()}
        builders={[{ id: "graphics-studio", displayName: "Graphics Studio", category: "graphics",
          schemaVersion: 1, packageIds: [], outputTargets: [], description: "", supportLevel: "nativeEditable",
          capabilities: { supportsPreview: true, supportsPresets: false, supportsImport: true, requiresExactCompile: false } }]} />
    </MantineProvider>;
  }
  render(<Workspace />);
  const canvas = await screen.findByTestId("canvas");
  expect(adapter.onPreviewChange).toBeUndefined();
  fireEvent.click(screen.getByText("LaTeX preview"));
  let current = "";
  const draw = (nextSource: string) => act(() => {
    current = nextSource;
    adapter.onPreviewChange!({
      sessionId: adapter.hostDocument!.sessionId, documentId: path, filePath: path, baselineSource: source,
      sourceRevision: "1", nextSource, target: { kind: "tikzpicture", ordinal: 0 },
    }, { validate: () => current === nextSource, commit, validateCommitted: () => true });
  });
  draw("slow");
  await waitFor(() => expect(release).toBeDefined());
  draw("current");
  await screen.findByText("π current τέλος");
  await act(async () => { release!(); });
  expect(screen.getByTestId("source").textContent).toBe("π current τέλος");
  expect(screen.getByTestId("canvas")).toBe(canvas);
  fireEvent.click(screen.getByText("Review changes"));
  await screen.findByText("Apply changes");
  draw("final");
  await waitFor(() => expect(screen.queryByText("Apply changes")).toBeNull());
  expect(apply).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
  await screen.findByText("π final τέλος");
  fireEvent.click(screen.getByText("LaTeX preview"));
  expect(screen.queryByTestId("source")).toBeNull();
  expect(screen.getByTestId("canvas")).toBe(canvas);
  act(() => adapter.onRequestSave!({
    sessionId: adapter.hostDocument!.sessionId, documentId: path, filePath: path, baselineSource: source,
    sourceRevision: "1", nextSource: "final", target: { kind: "tikzpicture", ordinal: 0 },
  }, { validate: () => current === "final", commit, validateCommitted: () => true }));
  const confirm = await screen.findByText("Apply and save");
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(commit).toHaveBeenCalledWith("π final τέλος"));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith({ documentId: path, targetFilePath: path, source: "π final τέλος" });
  expect(apply.mock.invocationCallOrder[0]).toBeLessThan(commit.mock.invocationCallOrder[0]);
  expect(commit.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  expect(host.apply).not.toHaveBeenCalled();
  expect(host.sessions.get(path)?.graphics).toBeUndefined();
});
