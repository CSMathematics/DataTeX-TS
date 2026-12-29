import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";

import i18n from "../../i18n";
import { HeaderContent } from "./Header";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
  }),
}));

const renderHeader = (
  props: Partial<React.ComponentProps<typeof HeaderContent>> = {},
) => {
  const handlers = {
    onNewFile: vi.fn(),
    onOpenFolder: vi.fn(),
    onOpenFile: vi.fn(),
    onSaveFile: vi.fn(),
    onOpenDatabase: vi.fn(),
    onCreateDatabase: vi.fn(),
    onAddCollection: vi.fn(),
    onRefreshDatabase: vi.fn(),
    onOpenBibliography: vi.fn(),
    onOpenPackageStudio: vi.fn(),
    onOpenTagStudio: vi.fn(),
    onOpenPreambleLibrary: vi.fn(),
    onToggleSolution: vi.fn(),
    onCompile: vi.fn(),
    onStopCompile: vi.fn(),
    onOpenBuildLog: vi.fn(),
    onSelectCompileEngine: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenShortcuts: vi.fn(),
  };
  render(
    <MantineProvider env="test">
      <HeaderContent
        {...handlers}
        canSolve={false}
        compileEngine="pdflatex"
        shortcuts={{ "editor.toggleSolution": "Alt+S" }}
        {...props}
      />
    </MantineProvider>,
  );
  return handlers;
};

const openMenu = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
};

const clickMenuItem = (menuName: string, itemName: string | RegExp) => {
  openMenu(menuName);
  fireEvent.click(screen.getByRole("menuitem", { name: itemName }));
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Header menus", () => {
  it("switches between open menus on hover and closes on a second click", () => {
    renderHeader();

    fireEvent.mouseEnter(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("menuitem", { name: /Undo/ })).toBeNull();

    openMenu("File");
    expect(
      screen.getByRole("menuitem", { name: /New File/ }),
    ).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("menuitem", { name: /New File/ })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Undo/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("menuitem", { name: /Undo/ })).toBeNull();
  });

  it("opens workspaces and exposes the new feature entry points", () => {
    const handlers = renderHeader({ canSolve: true, solving: true });

    openMenu("Workspaces");
    const solutionMode = screen.getByRole("menuitem", {
      name: /Solution Mode/,
    });
    expect(solutionMode).toHaveTextContent("Alt+S");
    expect(solutionMode).toHaveTextContent("✓");
    fireEvent.click(solutionMode);
    expect(handlers.onToggleSolution).toHaveBeenCalledTimes(1);

    clickMenuItem("Workspaces", "Bibliography");
    expect(handlers.onOpenBibliography).toHaveBeenCalledTimes(1);

    clickMenuItem("Workspaces", "Graphics Studio");
    expect(handlers.onOpenPackageStudio).toHaveBeenCalledWith(
      "graphics-studio",
    );

    clickMenuItem("Workspaces", "Tag Studio");
    expect(handlers.onOpenTagStudio).toHaveBeenCalledTimes(1);

    clickMenuItem("Workspaces", "Preambles");
    expect(handlers.onOpenPreambleLibrary).toHaveBeenCalledTimes(1);

    openMenu("Workspaces");
    fireEvent.mouseEnter(
      screen.getByRole("menuitem", { name: "Package Studio" }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Table Workbench" }),
    );
    expect(handlers.onOpenPackageStudio).toHaveBeenCalledWith("tables");
  });

  it("disables solution mode when no solvable document is active", () => {
    renderHeader({ canSolve: false });

    openMenu("Workspaces");
    expect(
      screen.getByRole("menuitem", { name: /Solution Mode/ }),
    ).toHaveAttribute("data-disabled");
  });

  it("wires database creation and folder actions from the Database menu", () => {
    const handlers = renderHeader();

    clickMenuItem("Database", /New Database/);
    expect(handlers.onCreateDatabase).toHaveBeenCalledTimes(1);

    clickMenuItem("Database", /Open Database \/ Folder/);
    expect(handlers.onOpenDatabase).toHaveBeenCalledTimes(1);

    clickMenuItem("Database", /Add Folder to Workspace/);
    expect(handlers.onAddCollection).toHaveBeenCalledTimes(1);

    clickMenuItem("Database", /Refresh Database/);
    expect(handlers.onRefreshDatabase).toHaveBeenCalledTimes(1);
  });

  it("exposes file folder, document creator and localized export actions", () => {
    const onExportDtex = vi.fn();
    const handlers = renderHeader({
      onExportDtex,
      onOpenCreator: vi.fn(),
      creatorReady: true,
    });

    openMenu("File");
    expect(
      screen.getByRole("menuitem", { name: "Document Creator" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: /Open Folder/ }));
    expect(handlers.onOpenFolder).toHaveBeenCalledTimes(1);

    openMenu("File");
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: "Export" }));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Export to .dtex" }),
    );
    expect(onExportDtex).toHaveBeenCalledTimes(1);
  });

  it("exposes build log, compiler engines and help shortcuts", () => {
    const handlers = renderHeader();

    clickMenuItem("Build", "Show Build Log");
    expect(handlers.onOpenBuildLog).toHaveBeenCalledTimes(1);

    clickMenuItem("Help", "Keyboard Shortcuts");
    expect(handlers.onOpenShortcuts).toHaveBeenCalledTimes(1);

    clickMenuItem("Help", "About DataTex");
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /A modern LaTeX editor/,
    );
  });
});
