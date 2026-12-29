import { useAIStore, Message } from "../stores/aiStore";
import { buildRuntimeProviderConfig } from "./providerService";
import { getProviderDefinition } from "./aiProviders";
import { modelOverrideKey, resolveModelInfo } from "./modelCatalog";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { notifications } from "@mantine/notifications";
import { buildAgentSystemPrompt } from "./ai/agentPrompt";
import { useAIApprovalStore } from "../stores/aiApprovalStore";
import {
  executeAgentTool,
  getAgentToolDefinitions,
  resolveConversationPermissionMode,
  serializeToolResultForModel,
} from "./ai/toolRegistry";

export interface AIChatRunOptions {
  conversationId?: string;
}

export interface AIProvider {
  id: string;
  name: string;
  chat(messages: Message[]): Promise<string>;
  explainError(log: string): Promise<string>;
  getEmbedding(text: string): Promise<number[]>;
  getModels?(): Promise<string[]>;
}

let currentRunId: string | null = null;
let activeRunStop: (() => void) | null = null;

export class AgentRunStoppedError extends Error {
  constructor() {
    super("Agent stopped");
    this.name = "AgentRunStoppedError";
  }
}

export function getCurrentAgentRunId(): string | null {
  return currentRunId;
}

export async function stopCurrentAgentRun(runIdOverride?: string): Promise<void> {
  const runId = runIdOverride ?? currentRunId;
  if (!runId) {
    useAIApprovalStore.getState().cancelAll();
    return;
  }
  if (currentRunId === runId) {
    const stop = activeRunStop;
    activeRunStop = null;
    currentRunId = null;
    stop?.();
  } else {
    useAIApprovalStore.getState().cancelAll();
  }
  try {
    await invoke("stop_agent_cmd", { runId });
  } catch {
    // Tauri may be unavailable or the run may already have ended.
  }
}

function createRunId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `run-${crypto.randomUUID()}`;
  }
  return `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function payloadMatchesRun(payload: any, runId: string): boolean {
  if (payload && typeof payload === "object" && "runId" in payload) {
    return payload.runId === runId;
  }
  // Legacy string payloads (older backend fallback) are accepted.
  return true;
}

async function openLegacyProposal(payload: { path: string; new_content: string }) {
  const { path, new_content } = payload;
  let old_content = "";
  try {
    const fs = await import("@tauri-apps/plugin-fs");
    old_content = await fs.readTextFile(path);
  } catch {
    old_content = "";
  }
  const { useTabsStore } = await import("../stores/useTabsStore");
  useTabsStore.getState().openTab({
    id: `diff-${path}`,
    title: `Diff: ${path.split("/").pop()}`,
    type: "diff-view",
    diffData: {
      original: old_content,
      modified: new_content,
      originalPath: path,
    },
  });
  notifications.show({
    title: "Review Changes",
    message: "Agent proposed edits. Review in the new Diff tab.",
    color: "blue",
  });
}

export const aiProxy = {
  async chat(
    history: Message[],
    onStream: (chunk: string) => void,
    options?: AIChatRunOptions,
  ): Promise<string> {
    const store = useAIStore.getState();
    const conversationId = options?.conversationId;
    const permissionMode = resolveConversationPermissionMode(conversationId);
    const config = buildRuntimeProviderConfig(store.provider);
    // Tear down any previous run before starting a new one.
    if (activeRunStop) {
      const previousStop = activeRunStop;
      activeRunStop = null;
      previousStop();
    }
    const runId = createRunId();
    currentRunId = runId;
    const definition = getProviderDefinition(store.provider);
    const model = (
      store.providerConfigs[store.provider]?.model ??
      definition?.defaultModel ??
      ""
    ).trim();
    const modelInfo = resolveModelInfo(
      store.provider,
      model,
      store.modelOverrides[modelOverrideKey(store.provider, model)],
      store.providerModels[store.provider]?.models.find(
        (entry) => entry.id === model,
      ),
    );
    const toolsEnabled = modelInfo.supportsTools;
    const tools = toolsEnabled ? getAgentToolDefinitions() : [];
    let systemPrompt: string;
    try {
      systemPrompt = await buildAgentSystemPrompt({
        toolsEnabled,
        permissionMode,
      });
    } catch (error) {
      if (currentRunId === runId) currentRunId = null;
      throw error;
    }
    if (currentRunId !== runId) {
      throw new AgentRunStoppedError();
    }

    let fullResponse = "";
    const listeners: Array<() => void> = [];
    let cleanupDone = false;
    let stopCurrent: (() => void) | null = null;

    const teardown = () => {
      if (cleanupDone) return;
      cleanupDone = true;
      listeners.forEach((unlisten) => unlisten());
      if (activeRunStop === stopCurrent) activeRunStop = null;
      if (currentRunId === runId) currentRunId = null;
    };

    return new Promise(async (resolve, reject) => {
      stopCurrent = () => {
        useAIApprovalStore.getState().cancelAll();
        teardown();
        reject(new AgentRunStoppedError());
      };
      activeRunStop = stopCurrent;
      try {
        const runStillActive = () => currentRunId === runId && !cleanupDone;
        const register = async (
          eventName: string,
          handler: (event: any) => void,
        ) => {
          const unlisten = await listen(eventName, handler);
          if (cleanupDone) {
            unlisten();
          } else {
            listeners.push(unlisten);
          }
        };

        const response = register("agent-response", (event: any) => {
          const payload = event?.payload;
          if (!payloadMatchesRun(payload, runId)) return;
          const text =
            typeof payload === "string" ? payload : String(payload?.text ?? "");
          if (!text) return;
          fullResponse += text;
          onStream(text);
        });

        const finished = register("agent-finished", (event: any) => {
          const payload = event?.payload;
          if (payload && typeof payload === "object" && payload.runId && payload.runId !== runId) {
            return;
          }
          teardown();
          resolve(fullResponse);
        });

        const errorListener = register("agent-error", (event: any) => {
          const payload = event?.payload;
          if (!payloadMatchesRun(payload, runId)) return;
          const message =
            typeof payload === "string"
              ? payload
              : String(payload?.error ?? "Agent error");
          console.error("[Event] agent-error:", message);
          useAIApprovalStore.getState().cancelAll();
          teardown();
          notifications.show({
            title: "Agent Error",
            message,
            color: "red",
          });
          reject(new Error(message));
        });

        const toolCall = register("agent-tool-call", (event: any) => {
          const payload = event?.payload;
          if (!payload || typeof payload !== "object") return;
          if (!payloadMatchesRun(payload, runId) || !runStillActive()) return;
          const callId = String(payload.callId ?? "");
          const name = String(payload.name ?? "");
          const rawArgs = payload.arguments;
          void (async () => {
            let result;
            try {
              result = await executeAgentTool(name, rawArgs, {
                conversationId,
              });
            } catch (error: any) {
              result = {
                ok: false,
                message: `Tool '${name}' failed.`,
                error: String(error?.message ?? error),
              };
            }
            if (!runStillActive()) return;
            try {
              await invoke("submit_agent_tool_result_cmd", {
                runId,
                callId,
                content: serializeToolResultForModel(result),
                isError: !result.ok,
              });
            } catch (error) {
              if (!runStillActive()) return;
              console.error("Failed to submit tool result:", error);
              notifications.show({
                title: "Agent Tool Error",
                message: `Could not return the result of '${name}' to the agent.`,
                color: "red",
              });
            }
          })();
        });

        const proposal = register("agent-proposal", (event: any) => {
          const payload = event?.payload;
          if (!payload || typeof payload !== "object") return;
          if (payload.runId && payload.runId !== runId) return;
          if (typeof payload.path === "string") {
            void openLegacyProposal(payload);
          }
        });

        await Promise.all([response, finished, errorListener, toolCall, proposal]);
        if (!runStillActive()) return;

        // Map frontend messages to backend AgentMessage format.
        const chatHistory = history.map((msg) => ({
          role: msg.role,
          content: msg.content,
          tool_calls: null,
          tool_call_id: null,
        }));

        await invoke("start_agent_cmd", {
          chatHistory,
          config,
          runId,
          systemPrompt,
          tools,
        });
      } catch (e: any) {
        if (cleanupDone) return;
        console.error("[AIProxy] Invoke failed:", e);
        useAIApprovalStore.getState().cancelAll();
        teardown();
        reject(e);
      }
    });
  },

  async getEmbedding(_text: string): Promise<number[]> {
    return [];
  },
};

// Compatibility Shim for legacy components
export const currentProvider = {
  getModels: async (): Promise<string[]> => {
    const providerId = useAIStore.getState().provider;
    try {
      const { listProviderModels } = await import("./providerService");
      return await listProviderModels(providerId);
    } catch {
      const { getProviderDefinition } = await import("./aiProviders");
      return getProviderDefinition(providerId)?.suggestedModels ?? [];
    }
  },
  chat: async (
    messages: Message[],
    options?: AIChatRunOptions,
  ): Promise<string> => {
    return await aiProxy.chat(messages, (_chunk) => {}, options);
  },
};
