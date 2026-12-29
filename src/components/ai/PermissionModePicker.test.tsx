import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { ChatComposer } from "./ChatComposer";
import type { PermissionMode } from "../../services/ai/permissionPolicy";

function renderWithProviders(ui: React.ReactElement) {
  return render(<MantineProvider env="test">{ui}</MantineProvider>);
}

const baseProps = {
  input: "Hello",
  onInputChange: vi.fn(),
  onSend: vi.fn(),
  loading: false,
  modelValue: "mock:",
  modelOptions: [{ group: "Mock", items: [{ value: "mock:", label: "Mock" }] }],
  onModelChange: vi.fn(),
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
});

describe("PermissionModePicker", () => {
  it("lists all permission modes and reports the selected one", async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        permissionMode="ask"
        onPermissionModeChange={onChange}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: /permissions: ask/i,
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const listbox = await screen.findByRole("listbox", {
      name: /permissions/i,
    });
    const options = Array.from(
      listbox.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    );
    expect(options.map((option) => option.dataset.mode)).toEqual([
      "plan",
      "ask",
      "auto-edit",
      "full",
    ]);
    expect(
      listbox.querySelector('[data-mode="ask"]'),
    ).toHaveAttribute("aria-selected", "true");

    fireEvent.click(listbox.querySelector('[data-mode="plan"]')!);
    expect(onChange).toHaveBeenCalledWith("plan");
  });

  it("shows notices for plan and full access modes", () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(
      <ChatComposer
        {...baseProps}
        permissionMode="plan"
        onPermissionModeChange={onChange}
      />,
    );
    expect(
      screen.getByText(/plan mode is read-only/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /permissions: plan/i }),
    ).toBeInTheDocument();

    const rerenderWith = (mode: PermissionMode) =>
      rerender(
        <MantineProvider env="test">
          <ChatComposer
            {...baseProps}
            permissionMode={mode}
            onPermissionModeChange={onChange}
          />
        </MantineProvider>,
      );

    rerenderWith("full");
    expect(
      screen.getByText(/full access: the ai can make changes without asking/i),
    ).toBeInTheDocument();

    rerenderWith("auto-edit");
    expect(
      screen.queryByText(/full access: the ai can make changes without asking/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /permissions: auto edits/i }),
    ).toBeInTheDocument();
  });
});
