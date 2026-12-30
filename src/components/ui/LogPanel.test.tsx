import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import { LogPanel } from "./LogPanel";
import type { LogEntry } from "../../utils/logParser";

void i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

const renderLogPanel = (
  entries: LogEntry[],
  onJump = vi.fn(),
  onClose = vi.fn(),
) => {
  render(
    <MantineProvider>
      <LogPanel entries={entries} onJump={onJump} onClose={onClose} />
    </MantineProvider>,
  );
  return { onJump, onClose };
};

describe("LogPanel", () => {
  it("filters entries and jumps with both line and file", () => {
    const entries: LogEntry[] = [
      {
        type: "error",
        line: 42,
        file: "./chapters/intro.tex",
        message: "Undefined control sequence.",
      },
      {
        type: "warning",
        line: 12,
        file: "./main.tex",
        message: "Reference undefined.",
      },
    ];
    const { onJump, onClose } = renderLogPanel(entries);

    fireEvent.click(
      screen.getByRole("button", {
        name: /Error, \.\/chapters\/intro\.tex, line 42/,
      }),
    );
    expect(onJump).toHaveBeenCalledWith(42, "./chapters/intro.tex");

    fireEvent.click(screen.getByText("Warnings (1)"));
    expect(screen.queryByText("Undefined control sequence.")).not.toBeInTheDocument();
    expect(screen.getByText("Reference undefined.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close log panel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders entries without line or file as non-interactive text", () => {
    renderLogPanel([
      {
        type: "error",
        line: 0,
        message: "pdflatex not found",
      },
    ]);

    expect(screen.getByText("pdflatex not found")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /pdflatex not found/ }),
    ).not.toBeInTheDocument();
  });
});
