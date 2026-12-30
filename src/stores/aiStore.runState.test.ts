import { describe, expect, it } from "vitest";
import { useAIStore, type Conversation } from "./aiStore";

function conversationWithRun(status: "running" | "retrying"): Conversation {
  return {
    id: "conv-persist",
    title: "Persisted",
    messages: [{ role: "user", content: "Hi" }],
    createdAt: 1,
    updatedAt: 1,
    run: {
      status,
      toolTrace: [{ callId: "c1", name: "read_file", status: "success" }],
      thoughts: [{ kind: "tool", text: "read_file: success" }],
      startedAt: 1,
      updatedAt: 1,
    },
  };
}

describe("aiStore conversation run state", () => {
  it("stores and clears progress on a conversation", () => {
    useAIStore.setState({
      conversations: [conversationWithRun("running")],
      activeConversationId: "conv-persist",
    });

    useAIStore.getState().updateConversationRun("conv-persist", (run) => ({
      ...run,
      status: "failed",
      error: "boom",
    }));
    let conversation = useAIStore.getState().conversations[0];
    expect(conversation.run?.status).toBe("failed");
    expect(conversation.run?.toolTrace).toHaveLength(1);
    expect(conversation.run?.error).toBe("boom");

    useAIStore.getState().setConversationRun("conv-persist", undefined);
    conversation = useAIStore.getState().conversations[0];
    expect(conversation.run).toBeUndefined();
  });

  it("marks stale active runs as interrupted on rehydrate", async () => {
    localStorage.setItem(
      "datatex-ai-storage",
      JSON.stringify({
        state: {
          conversations: [
            conversationWithRun("running"),
            {
              ...conversationWithRun("retrying"),
              id: "conv-retrying",
            },
          ],
          activeConversationId: "conv-persist",
        },
        version: 2,
      }),
    );
    await useAIStore.persist.rehydrate();
    const conversations = useAIStore.getState().conversations;
    const stale = conversations.find((item) => item.id === "conv-persist");
    const retrying = conversations.find((item) => item.id === "conv-retrying");
    expect(stale?.run?.status).toBe("interrupted");
    expect(stale?.run?.toolTrace).toHaveLength(1);
    expect(retrying?.run?.status).toBe("interrupted");
    localStorage.removeItem("datatex-ai-storage");
  });
});
