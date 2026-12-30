import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const chatMock = vi.hoisted(() => vi.fn());

vi.mock("../aiService", () => ({
  currentProvider: { chat: chatMock },
}));

import {
  isConversationRunning,
  resumeConversationRun,
  startConversationRun,
} from "./agentRunManager";
import {
  createDefaultProviderConfigs,
  useAIStore,
  type Conversation,
} from "../../stores/aiStore";

function seedConversation(messages: Conversation["messages"] = []) {
  const conversation: Conversation = {
    id: "conv-run",
    title: "Run",
    messages,
    createdAt: 1,
    updatedAt: 1,
  };
  useAIStore.setState({
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    conversations: [conversation],
    activeConversationId: "conv-run",
  });
  return conversation;
}

beforeEach(() => {
  chatMock.mockReset();
  useAIStore.setState({
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    conversations: [],
    activeConversationId: null,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("agent run manager", () => {
  it("stores the assistant reply and clears run progress on success", async () => {
    seedConversation([{ role: "user", content: "Hi" }]);
    chatMock.mockImplementation(async () => {
      useAIStore.getState().updateConversationRun("conv-run", (run) => ({
        ...run,
        toolTrace: [{ callId: "c1", name: "read_file", status: "running" }],
        thoughts: [{ kind: "tool", text: "Calling read_file" }],
      }));
      return "Answer";
    });

    await startConversationRun({
      conversationId: "conv-run",
      history: [
        { role: "user", content: "Hi" },
        { role: "user", content: "Hi" },
      ],
      userText: "Hi",
      isFirstMessage: false,
      modelLabel: "mock",
    });

    const conversation = useAIStore
      .getState()
      .conversations.find((item) => item.id === "conv-run")!;
    expect(conversation.run).toBeUndefined();
    const assistant = conversation.messages[conversation.messages.length - 1];
    expect(assistant?.role).toBe("assistant");
    expect(assistant?.content).toBe("Answer");
    expect(assistant?.toolCalls?.[0].name).toBe("read_file");
  });

  it("keeps progress and preserves user message on failure and resume", async () => {
    seedConversation([{ role: "user", content: "Do the work" }]);
    chatMock.mockImplementationOnce(async () => {
      useAIStore.getState().updateConversationRun("conv-run", (run) => ({
        ...run,
        toolTrace: [
          { callId: "c1", name: "read_file", status: "success" },
        ],
        thoughts: [{ kind: "tool", text: "read_file: success" }],
      }));
      throw new Error("HTTP 503: down");
    });

    await startConversationRun({
      conversationId: "conv-run",
      history: [{ role: "user", content: "Do the work" }],
      userText: "Do the work",
      isFirstMessage: false,
      modelLabel: "mock",
    });

    let conversation = useAIStore
      .getState()
      .conversations.find((item) => item.id === "conv-run")!;
    expect(conversation.run?.status).toBe("failed");
    expect(conversation.run?.error).toContain("HTTP 503");
    expect(conversation.run?.toolTrace[0].status).toBe("success");
    const userMessages = conversation.messages.filter((m) => m.role === "user");
    expect(userMessages).toHaveLength(1);

    chatMock.mockImplementationOnce(async () => "Finished");
    await resumeConversationRun({
      conversationId: "conv-run",
      history: [{ role: "user", content: "Do the work" }],
      modelLabel: "mock",
    });

    expect(chatMock).toHaveBeenLastCalledWith(
      [{ role: "user", content: "Do the work" }],
      { conversationId: "conv-run", resume: true },
    );
    conversation = useAIStore
      .getState()
      .conversations.find((item) => item.id === "conv-run")!;
    expect(conversation.run).toBeUndefined();
    expect(
      conversation.messages.filter((m) => m.role === "user"),
    ).toHaveLength(1);
    const lastMessage = conversation.messages[conversation.messages.length - 1];
    expect(lastMessage?.content).toBe("Finished");
    expect(lastMessage?.toolCalls?.[0].name).toBe("read_file");
  });

  it("marks stopped runs as interrupted without an error message", async () => {
    seedConversation([{ role: "user", content: "Stop me" }]);
    chatMock.mockImplementationOnce(async () => {
      useAIStore.getState().updateConversationRun("conv-run", (run) => ({
        ...run,
        thoughts: [{ kind: "thought", text: "Working" }],
      }));
      const stopped = new Error("Agent stopped");
      stopped.name = "AgentRunStoppedError";
      throw stopped;
    });

    await startConversationRun({
      conversationId: "conv-run",
      history: [{ role: "user", content: "Stop me" }],
      userText: "Stop me",
      isFirstMessage: false,
      modelLabel: "mock",
    });

    const conversation = useAIStore
      .getState()
      .conversations.find((item) => item.id === "conv-run")!;
    expect(conversation.run?.status).toBe("interrupted");
    expect(conversation.run?.thoughts[0].text).toBe("Working");
    expect(conversation.messages).toHaveLength(1);
    expect(isConversationRunning("conv-run")).toBe(false);
  });

  it("blocks a second run on the same conversation while one is active", async () => {
    seedConversation([{ role: "user", content: "Once" }]);
    let release!: (value: string) => void;
    chatMock.mockImplementation(
      () => new Promise<string>((resolve) => (release = resolve)),
    );

    const first = startConversationRun({
      conversationId: "conv-run",
      history: [{ role: "user", content: "Once" }],
      userText: "Once",
      isFirstMessage: false,
      modelLabel: "mock",
    });
    await startConversationRun({
      conversationId: "conv-run",
      history: [{ role: "user", content: "Twice" }],
      userText: "Twice",
      isFirstMessage: false,
      modelLabel: "mock",
    });
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(isConversationRunning("conv-run")).toBe(true);
    release("Done");
    await first;
    expect(isConversationRunning("conv-run")).toBe(false);
  });
});
