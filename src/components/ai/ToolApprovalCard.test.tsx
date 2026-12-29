import React from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import {
  collectConversationApprovals,
  useAIApprovalStore,
} from "../../stores/aiApprovalStore";
import {
  ToolApprovalCard,
  ToolApprovalResolvedRow,
} from "./ToolApprovalCard";

function renderWithProviders(ui: React.ReactElement) {
  return render(<MantineProvider env="test">{ui}</MantineProvider>);
}

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  useAIApprovalStore.getState().cancelAll();
  useAIApprovalStore.getState().clearResolved();
});

describe("ToolApprovalCard", () => {
  it("stays visible on outside click and Escape and resolves only via buttons", async () => {
    const pending = useAIApprovalStore.getState().requestApproval({
      tool: "propose_file_change",
      title: "Approve file edit",
      summary: "Edit notes.tex",
      conversationId: "conv-1",
      details: [{ label: "Path", value: "/workspace/notes.tex" }],
      diff: { path: "/workspace/notes.tex", before: "old", after: "new" },
    });
    const state = useAIApprovalStore.getState();
    const entries = collectConversationApprovals(
      state.pendingByConversation,
      state.resolvedByConversation,
      "conv-1",
    );
    expect(entries).toHaveLength(1);
    const approval = entries[0].approval;

    renderWithProviders(<ToolApprovalCard approval={approval as any} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Approve file edit")).toBeInTheDocument();
    expect(screen.getByText("/workspace/notes.tex")).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(useAIApprovalStore.getState().pending).not.toBeNull();
    expect(
      useAIApprovalStore.getState().pendingByConversation["conv-1"],
    ).toHaveLength(1);
    expect(screen.getByText("Approve file edit")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^approve$/i }));
    await expect(pending).resolves.toBe(true);

    const after = useAIApprovalStore.getState();
    expect(after.pendingByConversation["conv-1"]).toBeUndefined();
    expect(after.resolvedByConversation["conv-1"]).toHaveLength(1);
    cleanup();

    const resolved = after.resolvedByConversation["conv-1"][0];
    renderWithProviders(<ToolApprovalResolvedRow approval={resolved} />);
    expect(screen.getByText("Approved: Approve file edit")).toBeInTheDocument();
  });

  it("resolves as rejected from the reject button", async () => {
    const pending = useAIApprovalStore.getState().requestApproval({
      tool: "delete_resource",
      title: "Delete notes.tex",
      summary: "Delete a resource",
      conversationId: "conv-2",
    });
    const state = useAIApprovalStore.getState();
    const entries = collectConversationApprovals(
      state.pendingByConversation,
      state.resolvedByConversation,
      "conv-2",
    );

    renderWithProviders(
      <ToolApprovalCard approval={entries[0].approval as any} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));
    await expect(pending).resolves.toBe(false);
    expect(
      useAIApprovalStore.getState().resolvedByConversation["conv-2"][0]
        .status,
    ).toBe("rejected");
  });
});
