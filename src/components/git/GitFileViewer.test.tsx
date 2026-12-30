import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import { GitFileViewer } from "./GitFileViewer";
import type { StructuredDiff } from "./DiffViewer";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

vi.mock("../../services/monacoLoader", () => ({
  loadLocalMonaco: vi.fn(async () => ({
    monaco: {},
    reactMonaco: {
      DiffEditor: (props: {
        original: string;
        modified: string;
        language: string;
        options: {
          renderSideBySide: boolean;
          wordWrap: string;
          hideUnchangedRegions: { enabled: boolean };
        };
        onMount?: (editor: unknown) => void;
      }) => {
        React.useEffect(() => {
          props.onMount?.({
            getLineChanges: () => [
              { originalStartLineNumber: 1, modifiedStartLineNumber: 1 },
            ],
            onDidUpdateDiff: () => ({ dispose: () => {} }),
            goToDiff: () => {},
          });
        }, [props.onMount]);
        return (
          <div
            data-testid="mock-diff-editor"
            data-language={props.language}
            data-split={String(props.options.renderSideBySide)}
            data-wrap={props.options.wordWrap}
            data-collapsed={String(props.options.hideUnchangedRegions.enabled)}
          >
            {props.original} =&gt; {props.modified}
          </div>
        );
      },
    },
  })),
}));

const mockedInvoke = vi.mocked(invoke);

const sampleDiff = (overrides: Partial<StructuredDiff> = {}): StructuredDiff => ({
  file_path: "chapters/intro.tex",
  old_content: "alpha\nbeta\n",
  new_content: "alpha\ngamma\ndelta\n",
  lines: [],
  stats: { additions: 2, deletions: 1 },
  ...overrides,
});

void i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

const renderViewer = (
  props: Partial<React.ComponentProps<typeof GitFileViewer>> = {},
) =>
  render(
    <MantineProvider>
      <GitFileViewer
        data={{
          repoPath: "/repo",
          filePath: "chapters/intro.tex",
          initialView: "diff",
        }}
        {...props}
      />
    </MantineProvider>,
  );

describe("GitFileViewer", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
  });

  it("renders a single unified toolbar with stats, controls, and Monaco diff", async () => {
    const onOpenFile = vi.fn();
    mockedInvoke.mockResolvedValueOnce(sampleDiff());

    renderViewer({ onOpenFile });

    const editor = await screen.findByTestId("mock-diff-editor");
    expect(editor).toHaveAttribute("data-language", "my-latex");
    expect(editor).toHaveAttribute("data-split", "true");
    expect(editor).toHaveAttribute("data-collapsed", "true");
    expect(editor).toHaveAttribute("data-wrap", "on");

    expect(screen.getByText("intro.tex")).toBeInTheDocument();
    expect(screen.getByText("chapters")).toBeInTheDocument();
    expect(screen.getByLabelText("2 additions")).toBeInTheDocument();
    expect(screen.getByLabelText("1 deletion")).toBeInTheDocument();
    expect(await screen.findByText("1 / 1")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Unified"));
    expect(editor).toHaveAttribute("data-split", "false");

    const collapseButton = screen.getByRole("button", {
      name: "Show changes only",
    });
    expect(collapseButton).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(collapseButton);
    expect(collapseButton).toHaveAttribute("aria-pressed", "false");
    expect(editor).toHaveAttribute("data-collapsed", "false");

    fireEvent.click(screen.getByRole("button", { name: "Word wrap" }));
    expect(editor).toHaveAttribute("data-wrap", "off");

    fireEvent.click(screen.getByRole("button", { name: "Open file" }));
    expect(onOpenFile).toHaveBeenCalledWith("/repo/chapters/intro.tex");
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  });

  it("stops on error instead of retrying forever and retries on click", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedInvoke
      .mockRejectedValueOnce(new Error("File not found"))
      .mockResolvedValueOnce(sampleDiff());

    renderViewer();

    await screen.findByRole("alert");
    expect(screen.getByText("Could not load diff")).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByTestId("mock-diff-editor");
    expect(mockedInvoke).toHaveBeenCalledTimes(2);
    consoleSpy.mockRestore();
  });

  it("shows empty state when file matches HEAD", async () => {
    mockedInvoke.mockResolvedValueOnce(
      sampleDiff({
        old_content: "same\n",
        new_content: "same\n",
        stats: { additions: 0, deletions: 0 },
      }),
    );

    renderViewer();

    expect(
      await screen.findByText("No changes compared to HEAD"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("mock-diff-editor")).not.toBeInTheDocument();
  });

  it("reloads diff cleanly when filePath changes", async () => {
    mockedInvoke
      .mockResolvedValueOnce(sampleDiff({ file_path: "a.tex", new_content: "one\n" }))
      .mockResolvedValueOnce(sampleDiff({ file_path: "b.tex", new_content: "two\n" }));

    const { rerender } = render(
      <MantineProvider>
        <GitFileViewer
          data={{ repoPath: "/repo", filePath: "a.tex", initialView: "diff" }}
        />
      </MantineProvider>,
    );

    expect(await screen.findByTestId("mock-diff-editor")).toHaveTextContent("one");

    rerender(
      <MantineProvider>
        <GitFileViewer
          data={{ repoPath: "/repo", filePath: "b.tex", initialView: "diff" }}
        />
      </MantineProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("mock-diff-editor")).toHaveTextContent("two"),
    );
    expect(mockedInvoke).toHaveBeenCalledTimes(2);
  });
});
