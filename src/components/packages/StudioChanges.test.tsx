import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PackageStudioWorkspace } from "./PackageStudioWorkspace";
import type { StudioContext, StudioHost } from "./studioDocument";
import type { BuilderDescriptor } from "../../services/packageStudioService";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: { getState: () => ({ setResourceMetadataLocal: vi.fn() }) },
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: async () => "/copy.tex" }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key }),
}));
vi.mock("./StudioSource", () => ({
  StudioSource: ({ live }: { live: string }) => <pre data-testid="source">{live}</pre>,
}));
afterEach(() => {
  cleanup();
  vi.mocked(invoke).mockReset();
});

const builders: BuilderDescriptor[] = ["geometry", "tables"].map(id => ({
  id, displayName: id, schemaVersion: 1, category: "layout", supportLevel: "nativeEditable",
  outputTargets: [], packageIds: [], description: "",
  capabilities: { supportsPreview: true, supportsImport: true, supportsPresets: false, requiresExactCompile: false },
}));

function fixture() {
  const preamble = "\\documentclass{article}\n";
  const context: StudioContext = {
    kind: "auto", engine: "pdflatex", resourceId: "f", label: "Auto", assigned: "auto",
    bounds: null, preamble, preambleId: null, preamblePath: null,
  };
  const host: StudioHost = {
    sessions: new Map(), defaultEngine: "pdflatex", defaultPreamble: "auto",
    openLibrary: vi.fn(), check: vi.fn(() => true), apply: vi.fn(() => false),
  };
  const end = { byte: preamble.length, line: 2, column: 1 };
  vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
    switch (cmd) {
      case "studio_document_context_cmd": return { ...context };
      case "package_studio_import_geometry_cmd": return { marginTop: 3 };
      case "package_studio_generate_geometry_cmd": return {
        code: "", requirements: [{ packageId: "geometry", options: [`top=${args.request.marginTop}cm`] }], warnings: [],
      };
      case "package_studio_generate_table_cmd": return {
        code: "TABLE", requirements: [{ packageId: "booktabs", options: [] }], warnings: [],
      };
      case "package_studio_analyze_latex_cmd": return { declarations: [], packages: [], diagnostics: [], revision: 1 };
      case "package_studio_plan_apply_builder_configuration_cmd": return {
        edits: [{ range: { start: end, end }, replacement: args.request.requirements
          .map((r: { packageId: string }) => `\\usepackage{${r.packageId}}\n`).join("") }], diagnostics: [],
      };
      case "studio_copy_preamble_cmd":
        context.assigned = "copy";
        return { id: "copy" };
      case "assign_file_preamble_cmd": return { preambleId: args.preambleId };
      default: return [];
    }
  });
  const open = (id: string) => <MantineProvider env="test">
    <PackageStudioWorkspace builders={builders} studioHost={host} activeBuilderId={id}
      activeFilePath="f.tex" activeFileContent="αβ" activeFileFocus={{
        documentId: "f.tex", source: "αβ", cursorByte: 2, selectionStartByte: 2, selectionEndByte: 2,
      }} onBackToEditor={vi.fn()} onSelectBuilder={vi.fn()} onInsertCode={vi.fn()} onApplyBuilderConfiguration={vi.fn()} />
  </MantineProvider>;
  return { host, context, open };
}

it("keeps visits clean, retains drafts across builders and restores the assignment if Monaco rejects the edit", async () => {
  const { host, open } = fixture();
  const view = render(open("geometry"));
  const drafts = () => host.sessions.get("f.tex")!.drafts;
  await waitFor(() => expect(drafts().geometry.generated?.request).toMatchObject({ marginTop: 3 }));
  expect(drafts().geometry.included).toBeFalsy();
  fireEvent.click(screen.getByRole("switch", { name: "Include in changes" }));
  await waitFor(() => expect(screen.getByTestId("source").textContent).toContain("\\usepackage{geometry}"));
  view.rerender(open("tables"));
  await waitFor(() => expect(drafts().tables.generated).toBeDefined());
  expect(drafts().tables.included).toBeFalsy();
  fireEvent.click(screen.getByRole("switch", { name: "Include in changes" }));
  await waitFor(() => expect(screen.getByTestId("source").textContent).toBe("αTABLEβ"));
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  await screen.findByText(/\\usepackage\{geometry\}.*\\usepackage\{booktabs\}/);
  fireEvent.click(screen.getByText("Apply changes"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("assign_file_preamble_cmd", { resourceId: "f", preambleId: "auto" }));
  expect(host.apply).toHaveBeenCalledWith("f.tex", "αβ", [expect.objectContaining({ replacement: "TABLE" })],
    expect.objectContaining({ cursorByte: 2 }));
  expect(drafts().tables.included).toBe(true);
});

it("rejects a stale preamble before writing a copy or changing the body", async () => {
  const { host, context, open } = fixture();
  render(open("tables"));
  fireEvent.click(screen.getByRole("switch", { name: "Include in changes" }));
  await waitFor(() => expect(screen.getByTestId("source").textContent).toBe("αTABLEβ"));
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  context.preamble += "% changed\n";
  fireEvent.click(await screen.findByText("Apply changes"));
  await screen.findByText(/The source or assignment changed/);
  expect(host.apply).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalledWith("studio_copy_preamble_cmd", expect.anything());
});
