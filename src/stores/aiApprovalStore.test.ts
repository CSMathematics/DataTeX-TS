import { afterEach, describe, expect, it } from "vitest";
import {
  collectConversationApprovals,
  DEFAULT_APPROVAL_SCOPE,
  useAIApprovalStore,
} from "./aiApprovalStore";

afterEach(() => {
  useAIApprovalStore.getState().cancelAll();
  useAIApprovalStore.getState().clearResolved();
});

describe("AI approval store", () => {
  it("keeps pending approvals per conversation and resolves by id", async () => {
    const store = useAIApprovalStore.getState();
    const first = store.requestApproval({
      tool: "propose_file_change",
      title: "Edit a.tex",
      summary: "Edit a.tex",
      conversationId: "conv-a",
    });
    const second = store.requestApproval({
      tool: "delete_resource",
      title: "Delete b.tex",
      summary: "Delete b.tex",
      conversationId: "conv-a",
    });
    const other = store.requestApproval({
      tool: "update_app_setting",
      title: "Change setting",
      summary: "Change setting",
      conversationId: "conv-b",
    });

    const state = useAIApprovalStore.getState();
    expect(state.pendingByConversation["conv-a"]).toHaveLength(2);
    expect(state.pendingByConversation["conv-b"]).toHaveLength(1);
    expect(state.pending?.id).toBe(
      state.pendingByConversation["conv-a"][0].id,
    );

    const aEntries = collectConversationApprovals(
      state.pendingByConversation,
      state.resolvedByConversation,
      "conv-a",
    );
    expect(aEntries).toHaveLength(2);
    expect(aEntries.every((entry) => entry.kind === "pending")).toBe(true);

    const firstId = state.pendingByConversation["conv-a"][0].id;
    const secondId = state.pendingByConversation["conv-a"][1].id;
    const otherId = state.pendingByConversation["conv-b"][0].id;
    useAIApprovalStore.getState().approve(firstId);
    await expect(first).resolves.toBe(true);

    const afterFirst = useAIApprovalStore.getState();
    expect(afterFirst.pendingByConversation["conv-a"]).toHaveLength(1);
    expect(afterFirst.resolvedByConversation["conv-a"]).toHaveLength(1);
    expect(afterFirst.resolvedByConversation["conv-a"][0].status).toBe(
      "approved",
    );
    // The other conversation is untouched.
    expect(afterFirst.pendingByConversation["conv-b"]).toHaveLength(1);

    useAIApprovalStore.getState().reject(otherId);
    await expect(other).resolves.toBe(false);
    useAIApprovalStore.getState().reject(secondId);
    await expect(second).resolves.toBe(false);
    expect(useAIApprovalStore.getState().pending).toBeNull();
  });

  it("cancels only the requested conversation when scoped", async () => {
    const store = useAIApprovalStore.getState();
    const a = store.requestApproval({
      tool: "propose_file_change",
      title: "A",
      summary: "A",
      conversationId: "conv-a",
    });
    const b = store.requestApproval({
      tool: "propose_file_change",
      title: "B",
      summary: "B",
      conversationId: "conv-b",
    });

    useAIApprovalStore.getState().cancelAll("conv-a");
    await expect(a).resolves.toBe(false);
    expect(
      useAIApprovalStore.getState().pendingByConversation["conv-a"],
    ).toBeUndefined();
    expect(
      useAIApprovalStore.getState().pendingByConversation["conv-b"],
    ).toHaveLength(1);

    useAIApprovalStore.getState().cancelAll();
    await expect(b).resolves.toBe(false);
    expect(useAIApprovalStore.getState().pending).toBeNull();
  });

  it("keeps legacy unscoped requests in the default scope", async () => {
    const pending = useAIApprovalStore.getState().requestApproval({
      tool: "propose_file_change",
      title: "Legacy",
      summary: "Legacy",
    });
    const state = useAIApprovalStore.getState();
    expect(
      state.pendingByConversation[DEFAULT_APPROVAL_SCOPE],
    ).toHaveLength(1);

    const entries = collectConversationApprovals(
      state.pendingByConversation,
      state.resolvedByConversation,
      "any-conversation",
    );
    expect(entries.map((entry) => entry.approval.title)).toContain("Legacy");

    useAIApprovalStore.getState().approve();
    await expect(pending).resolves.toBe(true);
  });
});
