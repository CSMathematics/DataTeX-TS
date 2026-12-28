import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import { StartPage } from "./StartPage";

void i18n.init({
  lng: "en",
  fallbackLng: "en",
  detection: { order: [], caches: [] },
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

const renderStartPage = (
  props: Partial<React.ComponentProps<typeof StartPage>> = {},
) => {
  const handlers = {
    onCreateEmpty: vi.fn(),
    onOpenPreambleLibrary: vi.fn(),
    onOpenDatabase: vi.fn(),
    onCreateDatabase: vi.fn(),
    onOpenFolderAsDatabase: vi.fn(),
    onOpenTemplateModal: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenRecent: vi.fn(),
    onOpenTool: vi.fn(),
  };
  render(
    <MantineProvider>
      <StartPage {...handlers} {...props} />
    </MantineProvider>,
  );
  return handlers;
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StartPage actions", () => {
  it("opens the template library from a card next to Empty File without preview thumbnails", () => {
    const handlers = renderStartPage();
    const emptyButton = screen.getByRole("button", { name: /Empty File/i });
    const templatesButton = screen.getByRole("button", { name: /^Templates/i });

    expect(emptyButton.compareDocumentPosition(templatesButton)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(document.querySelectorAll('img[src*="template-previews"]')).toHaveLength(0);

    fireEvent.click(templatesButton);
    expect(handlers.onOpenTemplateModal).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenTemplateModal).toHaveBeenCalledWith();
  });

  it("creates a new database from the database tools section", () => {
    const handlers = renderStartPage();
    fireEvent.click(screen.getByRole("button", { name: /New Database/i }));
    expect(handlers.onCreateDatabase).toHaveBeenCalledTimes(1);
  });

  it("opens a folder as a database from the database tools section", () => {
    const handlers = renderStartPage();
    fireEvent.click(
      screen.getByRole("button", { name: /Open Folder as Database/i }),
    );
    expect(handlers.onOpenFolderAsDatabase).toHaveBeenCalledTimes(1);
  });

  it("opens a recent project when its row is clicked", () => {
    const handlers = renderStartPage({
      recentProjects: ["/workspace/calculus"],
    });
    fireEvent.click(screen.getByRole("button", { name: /calculus/i }));
    expect(handlers.onOpenRecent).toHaveBeenCalledWith("/workspace/calculus");
  });

  it("keeps secondary tools behind More tools and hides the unwired exam generator", () => {
    const handlers = renderStartPage();
    expect(screen.queryByRole("button", { name: /Bibliography/i })).toBeNull();
    expect(screen.queryByText(/Exam Generator/i)).toBeNull();

    const toggle = screen.getByRole("button", { name: /More tools/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: /^Bibliography/i }));
    expect(handlers.onOpenTool).toHaveBeenCalledWith("bibliography");

    fireEvent.click(screen.getByRole("button", { name: /^Search/i }));
    expect(handlers.onOpenTool).toHaveBeenCalledWith("search");
  });

  it("lists all recent projects up to the visible limit", () => {
    const handlers = renderStartPage({
      recentProjects: [
        "/workspace/one",
        "/workspace/two",
        "/workspace/three",
        "/workspace/four",
        "/workspace/five",
        "/workspace/six",
      ],
    });
    for (const name of ["one", "two", "three", "four", "five"]) {
      expect(screen.getByRole("button", { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /six/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /two/i }));
    expect(handlers.onOpenRecent).toHaveBeenCalledWith("/workspace/two");
  });

  it("shows shortcut hints for the primary actions", () => {
    renderStartPage();
    expect(screen.getByText("Ctrl+Shift+N")).toBeInTheDocument();
    expect(screen.getByText("Ctrl+Alt+N")).toBeInTheDocument();
    expect(screen.getByText("Ctrl+Alt+O")).toBeInTheDocument();
  });
});
