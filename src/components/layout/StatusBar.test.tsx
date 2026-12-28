import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";

import i18n from "../../i18n";
import { StatusBar } from "./StatusBar";
import { useCursorStore } from "../../stores/cursorStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useTabsStore } from "../../stores/useTabsStore";
import {
  clearStoicheiaHostStatus,
  publishStoicheiaHostStatus,
} from "../../stores/stoicheiaHostStatus";
import {
  publishSpellcheckStatus,
  resetSpellcheckStatus,
} from "../../stores/spellcheckStatus";
import {
  publishIndexingStatus,
  resetIndexingStatus,
} from "../../stores/indexingStatus";

const renderStatusBar = (
  props: Partial<React.ComponentProps<typeof StatusBar>> = {},
) =>
  render(
    <MantineProvider env="test">
      <StatusBar {...props} />
    </MantineProvider>,
  );

const setEditorTab = (overrides: Record<string, unknown> = {}) => {
  useTabsStore.setState({
    tabs: [
      {
        id: "/workspace/notes.tex",
        title: "notes.tex",
        type: "editor",
        language: "latex",
        content: "",
        ...overrides,
      },
    ],
    activeTabId: "/workspace/notes.tex",
  });
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
  localStorage.clear();
  useTabsStore.setState({
    tabs: [{ id: "start-page", title: "Start Page", type: "start-page" }],
    activeTabId: "start-page",
  });
  useCursorStore.setState({ lineNumber: 1, column: 1 });
  useDatabaseStore.setState({
    connectionStatus: "connected",
    dbPath: "/workspace/project.db",
    lastConnectionError: null,
  });
  clearStoicheiaHostStatus();
  resetSpellcheckStatus();
  resetIndexingStatus();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StatusBar", () => {
  it("shows the real database connection state and opens the database panel", () => {
    useDatabaseStore.setState({
      connectionStatus: "disconnected",
      dbPath: null,
      lastConnectionError: "database locked",
    });
    const onOpenDatabase = vi.fn();
    renderStatusBar({ onOpenDatabase });

    expect(screen.getByText(/DataTex DB: Disconnected/)).toBeInTheDocument();
    expect(screen.queryByText(/DataTex DB: Connected/)).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: /DataTex DB: Disconnected/i }),
    );
    expect(onOpenDatabase).toHaveBeenCalledTimes(1);
  });

  it("normalizes my-latex tabs and shows editor-only items", () => {
    setEditorTab({ language: "my-latex", isDirty: true });
    useCursorStore.setState({ lineNumber: 12, column: 4 });
    const onWordCount = vi.fn();
    renderStatusBar({ onWordCount });

    expect(screen.getByText("LaTeX")).toBeInTheDocument();
    expect(screen.queryByText("my-latex")).toBeNull();
    expect(screen.getByText("notes.tex")).toBeInTheDocument();
    expect(screen.getByText(/Ln 12, Col 4/)).toBeInTheDocument();
    expect(screen.getByLabelText("Unsaved changes")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Word Count/i }));
    expect(onWordCount).toHaveBeenCalledTimes(1);
  });

  it("opens go-to-line from the cursor position and selects a compile engine", () => {
    setEditorTab();
    useCursorStore.setState({ lineNumber: 8, column: 2 });
    const onGoToLine = vi.fn();
    const onSelectCompileEngine = vi.fn();
    renderStatusBar({
      onGoToLine,
      compileEngine: "pdflatex",
      onSelectCompileEngine,
    });

    fireEvent.click(screen.getByRole("button", { name: /Ln 8, Col 2/i }));
    expect(onGoToLine).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Select compile engine/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "XeLaTeX" }));
    expect(onSelectCompileEngine).toHaveBeenCalledWith("xelatex");
  });

  it("moves secondary actions into an overflow menu on narrow windows", () => {
    setEditorTab();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    try {
      const onWordCount = vi.fn();
      const onGoToLine = vi.fn();
      renderStatusBar({ onWordCount, onGoToLine, compileEngine: "pdflatex" });

      expect(screen.queryByRole("button", { name: /Word Count/i })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /More status bar actions/i }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Word Count" }));
      expect(onWordCount).toHaveBeenCalledTimes(1);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("shows AI indexing progress in the status bar", () => {
    setEditorTab();
    publishIndexingStatus({ isIndexing: true, progress: 2, total: 5 });
    renderStatusBar();
    expect(screen.getByText("Indexing 2/5")).toBeInTheDocument();
  });

  it("shows real spellcheck status and toggles it from the status bar", () => {
    setEditorTab();
    publishSpellcheckStatus({ isChecking: false, issueCount: 3 });
    const onToggleSpellCheck = vi.fn();
    renderStatusBar({
      spellCheckEnabled: true,
      onToggleSpellCheck,
    });

    const button = screen.getByRole("button", {
      name: /Spell Check: 3 issues/i,
    });
    expect(button).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button);
    expect(onToggleSpellCheck).toHaveBeenCalledTimes(1);
  });

  it("hides editor-only information on non-editor tabs", () => {
    useCursorStore.setState({ lineNumber: 7, column: 3 });
    const onWordCount = vi.fn();
    renderStatusBar({ onWordCount });

    expect(screen.queryByText(/Ln 7, Col 3/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Word Count/i })).toBeNull();
    expect(screen.queryByText("LaTeX")).toBeNull();
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("reports compile progress and diagnostics and opens the log on click", () => {
    setEditorTab();
    const onOpenLog = vi.fn();
    const { rerender } = renderStatusBar({ isCompiling: true, onOpenLog });
    expect(screen.getByText("Compiling…")).toBeInTheDocument();

    rerender(
      <MantineProvider env="test">
        <StatusBar
          isCompiling={false}
          compileErrors={2}
          compileWarnings={1}
          onOpenLog={onOpenLog}
        />
      </MantineProvider>,
    );
    const errorButton = screen.getByRole("button", { name: /2 errors/i });
    fireEvent.click(errorButton);
    expect(onOpenLog).toHaveBeenCalledTimes(1);
    expect(screen.getByText("1 warning")).toBeInTheDocument();
  });

  it("shows save state changes from the active tab", () => {
    setEditorTab({ savingStatus: "saving" });
    const { rerender } = renderStatusBar();
    expect(screen.getByText("Saving…")).toBeInTheDocument();

    useTabsStore.setState({
      tabs: [
        {
          id: "/workspace/notes.tex",
          title: "notes.tex",
          type: "editor",
          language: "latex",
          content: "",
          savingStatus: "error",
        },
      ],
      activeTabId: "/workspace/notes.tex",
    });
    rerender(
      <MantineProvider env="test">
        <StatusBar />
      </MantineProvider>,
    );
    expect(screen.getByText("Save failed")).toBeInTheDocument();
  });

  it("renders translated Stoicheia context in embedded mode", () => {
    setEditorTab();
    publishStoicheiaHostStatus({
      activeTool: "cursor",
      zoomLevel: 0.5,
      parsedNodeCount: 2,
      snapToGrid: true,
      performanceMetrics: null,
      isCompiling: false,
      hasCompileError: false,
      previewMode: "latex",
    });
    renderStatusBar({ stoicheiaActive: true });

    expect(screen.getByText("Stoicheia · Ready")).toBeInTheDocument();
    expect(screen.getByText("Select")).toBeInTheDocument();
    expect(screen.getByText("2 objects")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("LaTeX preview")).toBeInTheDocument();
    expect(screen.getByText("Snap on")).toBeInTheDocument();
  });
});
