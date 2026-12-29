import { afterEach, describe, expect, it } from "vitest";
import { useAIStore } from "./aiStore";

afterEach(() => {
  useAIStore.setState({ conversations: [], activeConversationId: null });
});

describe("AI conversation permission mode", () => {
  it("defaults new conversations to ask and stores updates per conversation", () => {
    const store = useAIStore.getState();
    const firstId = store.createConversation("first");
    const secondId = useAIStore.getState().createConversation("second");

    expect(
      useAIStore.getState().conversations.find((c) => c.id === firstId)
        ?.permissionMode,
    ).toBe("ask");

    useAIStore.getState().setConversationPermissionMode(firstId, "plan");
    useAIStore.getState().setConversationPermissionMode(secondId, "full");

    const conversations = useAIStore.getState().conversations;
    expect(
      conversations.find((c) => c.id === firstId)?.permissionMode,
    ).toBe("plan");
    expect(
      conversations.find((c) => c.id === secondId)?.permissionMode,
    ).toBe("full");
  });
});
