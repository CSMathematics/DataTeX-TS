import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen } from "@tauri-apps/api/event";

const invokeMock = vi.hoisted(() => vi.fn());
const eventHandlers = vi.hoisted(
  () => new Map<string, Set<(event: any) => void>>(),
);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (eventName: string, handler: (event: any) => void) => {
    let handlers = eventHandlers.get(eventName);
    if (!handlers) {
      handlers = new Set();
      eventHandlers.set(eventName, handlers);
    }
    handlers.add(handler);
    return () => {
      handlers?.delete(handler);
    };
  }),
}));

vi.mock("@mantine/notifications", () => ({
  notifications: { show: vi.fn() },
}));

import { aiProxy, AgentRunStoppedError, stopCurrentAgentRun } from "../aiService";
import { useAIStore } from "../../stores/aiStore";
import { useAIApprovalStore } from "../../stores/aiApprovalStore";

function emit(eventName: string, payload: unknown) {
  for (const handler of Array.from(eventHandlers.get(eventName) ?? [])) {
    handler({ payload });
  }
}

async function waitForStartCall() {
  await vi.waitFor(() => {
    expect(
      invokeMock.mock.calls.some(([command]) => command === "start_agent_cmd"),
    ).toBe(true);
  });
  const startCall = invokeMock.mock.calls.find(
    ([command]) => command === "start_agent_cmd",
  );
  return startCall?.[1] as { runId: string };
}

beforeEach(() => {
  eventHandlers.clear();
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "start_agent_cmd") return Promise.resolve();
    if (command === "submit_agent_tool_result_cmd") return Promise.resolve();
    if (command === "stop_agent_cmd") return Promise.resolve();
    return Promise.resolve(null);
  });
  useAIStore.setState({ provider: "mock" });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("aiService tool bridge", () => {
  it("registers listeners concurrently and never launches a cancelled pending run", async () => {
    const unlisten = vi.fn();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(listen).mockImplementationOnce(async () => {
      await pending;
      return unlisten;
    });
    const chat = aiProxy.chat([{ role: "user", content: "stop" }], () => {});
    const stopped = expect(chat).rejects.toBeInstanceOf(AgentRunStoppedError);
    await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(6));
    await stopCurrentAgentRun();
    release();
    await stopped;
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce());
    expect(invokeMock).not.toHaveBeenCalledWith("start_agent_cmd", expect.anything());
    expect([...eventHandlers.values()].every(handlers => handlers.size === 0)).toBe(true);
  });

  it("forwards tool definitions and round-trips a frontend tool result", async () => {
    useAIStore.setState({ provider: "openai" });
    const chatPromise = aiProxy.chat(
      [{ role: "user", content: "list commands" }],
      () => {},
    );
    const startArgs = await waitForStartCall();
    expect(Array.isArray((startArgs as any).tools)).toBe(true);
    expect((startArgs as any).systemPrompt).toContain("RUNTIME TOOL INSTRUCTIONS");

    emit("agent-tool-call", {
      runId: startArgs.runId,
      callId: "call-1",
      name: "list_app_commands",
      arguments: JSON.stringify({ query: "git_status_cmd" }),
    });

    await vi.waitFor(() => {
      expect(
        invokeMock.mock.calls.some(
          ([command]) => command === "submit_agent_tool_result_cmd",
        ),
      ).toBe(true);
    });
    const submitArgs = invokeMock.mock.calls.find(
      ([command]) => command === "submit_agent_tool_result_cmd",
    )?.[1] as {
      runId: string;
      callId: string;
      content: string;
      isError: boolean;
    };
    expect(submitArgs.runId).toBe(startArgs.runId);
    expect(submitArgs.callId).toBe("call-1");
    expect(submitArgs.isError).toBe(false);
    expect(submitArgs.content).toContain("git_status_cmd");

    emit("agent-response", { runId: startArgs.runId, text: "All done" });
    emit("agent-finished", { runId: startArgs.runId, reason: "Done" });
    await expect(chatPromise).resolves.toBe("All done");
  });

  it("withholds tools from providers that do not support tool calling", async () => {
    useAIStore.setState({ provider: "perplexity" });
    const chatPromise = aiProxy.chat(
      [{ role: "user", content: "hello" }],
      () => {},
    );
    const startArgs = (await waitForStartCall()) as any;
    expect(startArgs.tools).toEqual([]);
    expect(startArgs.systemPrompt).not.toContain("RUNTIME TOOL INSTRUCTIONS");
    expect(startArgs.systemPrompt).toContain("TOOLS DISABLED FOR THIS PROVIDER");

    emit("agent-response", { runId: startArgs.runId, text: "Hi" });
    emit("agent-finished", { runId: startArgs.runId, reason: "Done" });
    await expect(chatPromise).resolves.toBe("Hi");
  });

  it("rejects the active run and removes listeners on stop", async () => {
    const chatPromise = aiProxy.chat(
      [{ role: "user", content: "wait" }],
      () => {},
    );
    const startArgs = await waitForStartCall();
    await stopCurrentAgentRun();
    await expect(chatPromise).rejects.toBeInstanceOf(AgentRunStoppedError);
    expect(invokeMock).toHaveBeenCalledWith("stop_agent_cmd", {
      runId: startArgs.runId,
    });
    const listenerCount = Array.from(eventHandlers.values()).reduce(
      (total, handlers) => total + handlers.size,
      0,
    );
    expect(listenerCount).toBe(0);
  });

  it("tracks retry and tool progress on the conversation run state", async () => {
    useAIStore.setState({
      provider: "openai",
      conversations: [
        {
          id: "conv-progress",
          title: "Progress",
          messages: [],
          createdAt: 0,
          updatedAt: 0,
          run: {
            status: "running",
            toolTrace: [],
            thoughts: [],
            startedAt: 1,
            updatedAt: 1,
          },
        },
      ],
      activeConversationId: "conv-progress",
    });
    try {
      const chatPromise = aiProxy.chat(
        [{ role: "user", content: "work" }],
        () => {},
        { conversationId: "conv-progress" },
      );
      const startArgs = await waitForStartCall();

      emit("agent-tool-call", {
        runId: startArgs.runId,
        callId: "call-progress",
        name: "read_file",
        arguments: JSON.stringify({ path: "/tmp/a" }),
      });
      emit("agent-retry", {
        runId: startArgs.runId,
        attempt: 2,
        maxRetries: 5,
        delayMs: 2000,
        error: "HTTP 503",
      });
      const retrying = useAIStore
        .getState()
        .conversations.find((c) => c.id === "conv-progress")?.run;
      expect(retrying?.status).toBe("retrying");
      expect(retrying?.retryAttempt).toBe(2);
      expect(retrying?.maxRetries).toBe(5);
      expect(retrying?.toolTrace[0]).toMatchObject({
        callId: "call-progress",
        name: "read_file",
        status: "running",
      });

      emit("agent-tool-result", {
        runId: startArgs.runId,
        callId: "call-progress",
        name: "read_file",
        content: JSON.stringify({ ok: true }),
        isError: false,
      });
      const afterTool = useAIStore
        .getState()
        .conversations.find((c) => c.id === "conv-progress")?.run;
      expect(afterTool?.toolTrace[0].status).toBe("success");
      expect(afterTool?.thoughts.length).toBeGreaterThan(0);

      emit("agent-finished", { runId: startArgs.runId, reason: "Done" });
      await chatPromise;
    } finally {
      useAIStore.setState({ conversations: [], activeConversationId: null });
    }
  });

  it("scopes approval requests to the conversation and its permission mode", async () => {
    useAIStore.setState({
      provider: "openai",
      conversations: [
        {
          id: "conv-bridge",
          title: "Bridge",
          messages: [],
          permissionMode: "plan",
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      activeConversationId: "conv-bridge",
    });
    try {
      const chatPromise = aiProxy.chat(
        [{ role: "user", content: "inspect" }],
        () => {},
        { conversationId: "conv-bridge" },
      );
      const startArgs = (await waitForStartCall()) as any;
      expect(startArgs.systemPrompt).toContain("Plan (read-only)");

      emit("agent-tool-call", {
        runId: startArgs.runId,
        callId: "call-plan",
        name: "invoke_app_command",
        arguments: JSON.stringify({
          command: "git_commit_cmd",
          args: { message: "blocked" },
        }),
      });
      await vi.waitFor(() => {
        const submit = invokeMock.mock.calls.find(
          ([command]) => command === "submit_agent_tool_result_cmd",
        );
        expect(submit).toBeTruthy();
        expect(String(submit?.[1]?.content)).toContain("Blocked by Plan mode");
      });
      expect(useAIApprovalStore.getState().pending).toBeNull();

      useAIStore.getState().setConversationPermissionMode("conv-bridge", "ask");
      emit("agent-tool-call", {
        runId: startArgs.runId,
        callId: "call-ask",
        name: "invoke_app_command",
        arguments: JSON.stringify({
          command: "git_commit_cmd",
          args: { message: "ask" },
        }),
      });
      await vi.waitFor(() =>
        expect(
          useAIApprovalStore.getState().pendingByConversation["conv-bridge"],
        ).toHaveLength(1),
      );
      const pending = useAIApprovalStore.getState().pending!;
      expect(pending.conversationId).toBe("conv-bridge");
      useAIApprovalStore.getState().approve(pending.id);

      emit("agent-finished", { runId: startArgs.runId, reason: "Done" });
      await expect(chatPromise).resolves.toBe("");
    } finally {
      useAIApprovalStore.getState().cancelAll();
      useAIStore.setState({ conversations: [], activeConversationId: null });
    }
  });
});
