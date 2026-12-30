import { currentProvider } from "../aiService";
import {
  ConversationRunState,
  Message,
  useAIStore,
} from "../../stores/aiStore";
import { combineUsage } from "../aiUsage";

export interface StartConversationRunArgs {
  conversationId: string;
  history: Message[];
  userText: string;
  isFirstMessage: boolean;
  modelLabel: string;
  fallbackError?: string;
}

export interface ResumeConversationRunArgs {
  conversationId: string;
  history: Message[];
  modelLabel: string;
  fallbackError?: string;
}

export function isRunStatusActive(
  status: ConversationRunState["status"] | undefined,
): boolean {
  return status === "running" || status === "retrying";
}

export function isConversationRunning(conversationId: string): boolean {
  const conversation = useAIStore
    .getState()
    .conversations.find((item) => item.id === conversationId);
  return isRunStatusActive(conversation?.run?.status);
}

function ensureRunState(conversationId: string, preserveProgress: boolean) {
  const store = useAIStore.getState();
  const conversation = store.conversations.find((item) => item.id === conversationId);
  if (!conversation) return;
  const now = Date.now();
  if (preserveProgress && conversation.run) {
    store.setConversationRun(conversationId, {
      ...conversation.run,
      status: "running",
      error: undefined,
      retryAttempt: undefined,
      maxRetries: undefined,
      updatedAt: now,
    });
    return;
  }
  store.setConversationRun(conversationId, {
    status: "running",
    toolTrace: [],
    thoughts: [],
    usageEvents: [],
    startedAt: now,
    updatedAt: now,
  });
}

function finalizeSuccess(
  conversationId: string,
  response: string,
  options: {
    userText: string;
    isFirstMessage: boolean;
    modelLabel: string;
    requestProvider: string;
    requestModel: string;
  },
) {
  const store = useAIStore.getState();
  const conversation = store.conversations.find(
    (item) => item.id === conversationId,
  );
  const run = conversation?.run;
  const usageEvents = run?.usageEvents ?? [];
  const combined = combineUsage(usageEvents);
  const lastUsage = usageEvents[usageEvents.length - 1];
  const lastTotal =
    (lastUsage?.promptTokens ?? 0) + (lastUsage?.completionTokens ?? 0);
  const contextTokens =
    lastTotal > 0 ? lastTotal : (lastUsage?.totalTokens ?? undefined);

  for (const eventUsage of usageEvents) {
    store.recordUsage(options.requestProvider, options.requestModel, eventUsage);
  }

  store.addMessageToConversation(conversationId, {
    role: "assistant",
    content: response,
    createdAt: Date.now(),
    model: options.modelLabel,
    providerId: options.requestProvider,
    modelId: options.requestModel,
    usage: combined,
    contextTokens: contextTokens ?? undefined,
    toolCalls:
      run && run.toolTrace.length > 0 ? [...run.toolTrace] : undefined,
  });

  if (options.isFirstMessage) {
    const title = options.userText.trim().split(/\s+/).slice(0, 5).join(" ");
    if (title) store.updateConversationTitle(conversationId, title);
  }

  store.setConversationRun(conversationId, undefined);
}

function handleFailure(
  conversationId: string,
  error: any,
  fallbackError: string,
) {
  const store = useAIStore.getState();
  if (error?.name === "AgentRunStoppedError") {
    store.updateConversationRun(conversationId, (run) => ({
      ...run,
      status: "interrupted",
      updatedAt: Date.now(),
    }));
    return;
  }
  const message = error?.message || fallbackError;
  store.updateConversationRun(conversationId, (run) => ({
    ...run,
    status: "failed",
    error: message,
    updatedAt: Date.now(),
  }));
  store.addMessageToConversation(conversationId, {
    role: "assistant",
    content: message,
    isError: true,
    createdAt: Date.now(),
  });
}

export async function startConversationRun(
  args: StartConversationRunArgs,
): Promise<void> {
  const { conversationId } = args;
  if (isConversationRunning(conversationId)) return;
  ensureRunState(conversationId, false);
  const store = useAIStore.getState();
  const requestProvider = store.provider;
  const requestModel =
    store.providerConfigs[requestProvider]?.model ?? "";
  try {
    const response = await currentProvider.chat(args.history, {
      conversationId,
    });
    finalizeSuccess(conversationId, response, {
      userText: args.userText,
      isFirstMessage: args.isFirstMessage,
      modelLabel: args.modelLabel,
      requestProvider,
      requestModel,
    });
  } catch (error: any) {
    handleFailure(
      conversationId,
      error,
      args.fallbackError || "Something went wrong while contacting the AI provider.",
    );
  }
}

export async function resumeConversationRun(
  args: ResumeConversationRunArgs,
): Promise<void> {
  const { conversationId } = args;
  if (isConversationRunning(conversationId)) return;
  const conversation = useAIStore
    .getState()
    .conversations.find((item) => item.id === conversationId);
  if (!conversation) return;
  ensureRunState(conversationId, true);
  const store = useAIStore.getState();
  const requestProvider = store.provider;
  const requestModel =
    store.providerConfigs[requestProvider]?.model ?? "";
  try {
    const response = await currentProvider.chat(args.history, {
      conversationId,
      resume: true,
    });
    finalizeSuccess(conversationId, response, {
      userText: "",
      isFirstMessage: false,
      modelLabel: args.modelLabel,
      requestProvider,
      requestModel,
    });
  } catch (error: any) {
    handleFailure(
      conversationId,
      error,
      args.fallbackError || "Something went wrong while contacting the AI provider.",
    );
  }
}
