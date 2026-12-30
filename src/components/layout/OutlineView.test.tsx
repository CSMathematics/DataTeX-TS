import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n";
import { useCursorStore } from "../../stores/cursorStore";
import {
  computeOutlineNumbers,
  findActiveVisibleOutlineId,
  formatOutlineTitle,
  type OutlineNode,
} from "./outlineHelpers";
import { OutlineView } from "./OutlineView";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const sampleTree: OutlineNode[] = [
  {
    id: "part:Theory:0",
    kind: "part",
    title: "Theory",
    level: 0,
    starred: false,
    lineNumber: 3,
    children: [
      {
        id: "chapter:Introduction:0",
        kind: "chapter",
        title: "Introduction",
        level: 1,
        starred: false,
        lineNumber: 5,
        children: [
          {
            id: "section:Preface:0",
            kind: "section",
            title: "Preface",
            level: 2,
            starred: true,
            lineNumber: 7,
            children: [],
          },
          {
            id: "section:Foundations:0",
            kind: "section",
            title: "Foundations of \\textbf{Sets}",
            level: 2,
            starred: false,
            lineNumber: 12,
            children: [
              {
                id: "label:sec:foundations:0",
                kind: "label",
                title: "sec:foundations",
                level: 7,
                starred: false,
                lineNumber: 13,
                children: [],
              },
              {
                id: "subsection:Axioms:0",
                kind: "subsection",
                title: "Axioms",
                level: 3,
                starred: false,
                lineNumber: 20,
                children: [],
              },
            ],
          },
        ],
      },
    ],
  },
];

const renderView = (props: {
  content?: string;
  documentKey?: string;
  onNavigate?: (line: number) => void;
}) =>
  render(
    <MantineProvider>
      <OutlineView
        content={props.content ?? "\\section{Demo}"}
        documentKey={props.documentKey ?? "doc1.tex"}
        onNavigate={props.onNavigate ?? vi.fn()}
      />
    </MantineProvider>,
  );

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  useCursorStore.setState({ lineNumber: 1, column: 1 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("outlineHelpers", () => {
  it("computes hierarchical LaTeX numbering with parts, chapters, and starred headings", () => {
    const numbers = computeOutlineNumbers(sampleTree);
    expect(numbers.get("part:Theory:0")).toBe("I");
    expect(numbers.get("chapter:Introduction:0")).toBe("1");
    expect(numbers.get("section:Preface:0")).toBeUndefined();
    expect(numbers.get("section:Foundations:0")).toBe("1.1");
    expect(numbers.get("subsection:Axioms:0")).toBe("1.1.1");
    expect(numbers.get("label:sec:foundations:0")).toBeUndefined();
  });

  it("numbers sections without chapter prefix when document has no chapters", () => {
    const article: OutlineNode[] = [
      {
        id: "section:A:0",
        kind: "section",
        title: "A",
        level: 2,
        starred: false,
        lineNumber: 1,
        children: [
          {
            id: "subsection:A1:0",
            kind: "subsection",
            title: "A1",
            level: 3,
            starred: false,
            lineNumber: 5,
            children: [],
          },
        ],
      },
    ];
    const numbers = computeOutlineNumbers(article);
    expect(numbers.get("section:A:0")).toBe("1");
    expect(numbers.get("subsection:A1:0")).toBe("1.1");
  });

  it("simplifies common LaTeX text wrappers while preserving inline math", () => {
    expect(
      formatOutlineTitle("Definition of \\textbf{$f(x) = \\frac{1}{x}$} \\& \\emph{Limits}"),
    ).toBe("Definition of $f(x) = \\frac{1}{x}$ & Limits");
  });

  it("bubbles active section to nearest visible collapsed ancestor", () => {
    const collapsed = new Set(["section:Foundations:0"]);
    expect(
      findActiveVisibleOutlineId(sampleTree, 25, collapsed, false),
    ).toBe("section:Foundations:0");
    expect(
      findActiveVisibleOutlineId(sampleTree, 25, new Set(), false),
    ).toBe("subsection:Axioms:0");
  });
});

describe("OutlineView", () => {
  it("renders numbered hierarchy, hides labels by default, and toggles labels", async () => {
    invokeMock.mockResolvedValueOnce(sampleTree);
    renderView({});

    await waitFor(() => {
      expect(screen.getByText("Foundations of Sets")).toBeTruthy();
    });

    expect(screen.getByText("I")).toBeTruthy();
    expect(screen.getByText("1.1")).toBeTruthy();
    expect(screen.getByText("1.1.1")).toBeTruthy();
    expect(screen.queryByText("sec:foundations")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /show labels/i }));
    expect(screen.getByText("sec:foundations")).toBeTruthy();
  });

  it("separates chevron expand/collapse from clicking a heading to jump to its line", async () => {
    invokeMock.mockResolvedValueOnce(sampleTree);
    const onNavigate = vi.fn();
    renderView({ onNavigate });

    await waitFor(() => {
      expect(screen.getByText("Axioms")).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /collapse: foundations of sets/i }),
    );
    expect(screen.queryByText("Axioms")).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Foundations of Sets"));
    expect(onNavigate).toHaveBeenCalledWith(12);

    fireEvent.click(screen.getByRole("button", { name: /expand all/i }));
    expect(screen.getByText("Axioms")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /collapse all/i }));
    expect(screen.queryByText("Introduction")).toBeNull();
  });

  it("highlights the active section matching the editor cursor line", async () => {
    invokeMock.mockResolvedValueOnce(sampleTree);
    renderView({});

    await waitFor(() => {
      expect(screen.getByText("Axioms")).toBeTruthy();
    });

    act(() => {
      useCursorStore.setState({ lineNumber: 22, column: 1 });
    });

    const activeItem = screen
      .getByText("Axioms")
      .closest('[role="treeitem"]');
    expect(activeItem?.getAttribute("data-active")).toBe("true");
  });

  it("supports keyboard navigation and Enter to navigate", async () => {
    invokeMock.mockResolvedValueOnce(sampleTree);
    const onNavigate = vi.fn();
    renderView({ onNavigate });

    await waitFor(() => {
      expect(screen.getByText("Theory")).toBeTruthy();
    });

    const theoryItem = screen
      .getByText("Theory")
      .closest('[role="treeitem"]') as HTMLElement;
    theoryItem.focus();

    fireEvent.keyDown(theoryItem, { key: "ArrowLeft" });
    expect(screen.queryByText("Introduction")).toBeNull();

    fireEvent.keyDown(theoryItem, { key: "ArrowRight" });
    expect(screen.getByText("Introduction")).toBeTruthy();

    fireEvent.keyDown(theoryItem, { key: "ArrowDown" });
    const introItem = screen
      .getByText("Introduction")
      .closest('[role="treeitem"]') as HTMLElement;
    expect(document.activeElement).toBe(introItem);

    fireEvent.keyDown(introItem, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledWith(5);
  });

  it("keeps the previous outline visible during edits (stale-while-revalidate)", async () => {
    invokeMock.mockResolvedValueOnce(sampleTree);
    const { rerender } = renderView({ content: "\\section{First}" });

    await waitFor(() => {
      expect(screen.getByText("Theory")).toBeTruthy();
    });

    let resolveNext!: (value: OutlineNode[]) => void;
    invokeMock.mockImplementationOnce(
      () =>
        new Promise<OutlineNode[]>((resolve) => {
          resolveNext = resolve;
        }),
    );

    rerender(
      <MantineProvider>
        <OutlineView
          content="\\section{Second}"
          documentKey="doc1.tex"
          onNavigate={vi.fn()}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("Theory")).toBeTruthy();
    expect(screen.queryByText(/loading outline/i)).toBeNull();

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      resolveNext([
        {
          id: "section:Second:0",
          kind: "section",
          title: "Second",
          level: 2,
          starred: false,
          lineNumber: 1,
          children: [],
        },
      ]);
    });

    await waitFor(() => {
      expect(screen.getByText("Second")).toBeTruthy();
    });
  });

  it("shows error state with retry and empty state for blank content", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    invokeMock
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(sampleTree);

    renderView({ content: "\\section{Retry}" });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText("Theory")).toBeTruthy();
    });
    consoleSpy.mockRestore();

    cleanup();
    invokeMock.mockClear();
    renderView({ content: "   ", documentKey: "empty.tex" });
    await waitFor(() => {
      expect(screen.getByText(/no structure found/i)).toBeTruthy();
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
