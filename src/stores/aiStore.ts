import { create } from "zustand";
import { persist } from "zustand/middleware";
import { v4 as uuidv4 } from "uuid";

import { Agent, getBuiltInAgents } from "../services/agentService";
import {
  getDefaultProviderConfig,
  getProviderDefinition,
  GenerationSettings,
  ProviderConfigState,
} from "../services/aiProviders";
import {
  ModelOverride,
  modelOverrideKey,
  resolveModelInfo,
} from "../services/modelCatalog";
import type { ProviderModelEntry } from "../services/providerService";
import {
  addUsageToAggregate,
  dateKey,
  estimateCostUsd,
  splitUsageBucketKey,
  UsageAggregate,
  UsageInfo,
  usageBucketKey,
} from "../services/aiUsage";
import type { PermissionMode } from "../services/ai/permissionPolicy";

export type AIProviderId = string;

export interface ToolCallTrace {
  callId?: string;
  name: string;
  status: "running" | "success" | "error" | "rejected";
  argumentsPreview?: string;
  resultPreview?: string;
}

export type ConversationRunStatus =
  | "running"
  | "retrying"
  | "interrupted"
  | "failed";

export interface RunThought {
  kind: "thought" | "observation" | "tool";
  text: string;
}

export interface ConversationRunState {
  status: ConversationRunStatus;
  runId?: string;
  toolTrace: ToolCallTrace[];
  thoughts: RunThought[];
  usageEvents?: UsageInfo[];
  retryAttempt?: number;
  maxRetries?: number;
  error?: string;
  startedAt: number;
  updatedAt: number;
}

export interface ResourceAttachment {
  kind: "resource";
  resourceId: string;
  title: string;
  path: string;
  collection: string;
  resourceKind: string;
  content: string;
  truncated?: boolean;
  totalChars?: number;
}

export interface SkillAttachment {
  kind: "skill";
  id: string;
  name: string;
  description?: string;
  body: string;
  source: "project" | "global";
  path?: string;
  truncated?: boolean;
}

export type MessageAttachment = ResourceAttachment | SkillAttachment;

export interface Message {
  role: "user" | "assistant" | "system";
  content: string;
  createdAt?: number;
  model?: string;
  providerId?: string;
  modelId?: string;
  usage?: UsageInfo;
  contextTokens?: number;
  isError?: boolean;
  toolCalls?: ToolCallTrace[];
  /** Context loaded into the message with @ files or / skills. */
  attachments?: MessageAttachment[];
}

export interface PendingWrite {
  path: string;
  content: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  /** Progress of the active or last interrupted assistant run. */
  run?: ConversationRunState;
  /** Tool permission level for this conversation. Missing means "ask". */
  permissionMode?: PermissionMode;
  /** Rolling summary of compacted older messages. */
  summary?: string;
  summaryUpdatedAt?: number;
  summaryCoveredMessages?: number;
  createdAt: number;
  updatedAt: number;
}

export interface CompactionSettings {
  enabled: boolean;
  thresholdPercent: number;
  keepRecentMessages: number;
}

export interface RecentModelEntry {
  providerId: string;
  modelId: string;
}

export interface ProviderModelsCache {
  models: ProviderModelEntry[];
  fetchedAt: number;
  error?: string;
}

export interface LegacySecrets {
  openaiKey?: string;
  geminiKey?: string;
}

export function createDefaultProviderConfigs(): Record<
  string,
  ProviderConfigState
> {
  const configs: Record<string, ProviderConfigState> = {};
  for (const id of ["openai", "gemini", "ollama"]) {
    const definition = getProviderDefinition(id);
    if (definition) {
      configs[id] = getDefaultProviderConfig(definition);
    }
  }
  return configs;
}

interface AIState {
  provider: AIProviderId;
  providerConfigs: Record<string, ProviderConfigState>;
  /** Ephemeral: whether a key is stored in the OS keychain or session. */
  keyStatus: Record<string, boolean>;
  /** Ephemeral fallback when the OS keychain is unavailable. */
  sessionKeys: Record<string, string>;
  keychainAvailable: boolean | null;
  /** Keys migrated from v1 storage, removed once saved to the keychain. */
  legacySecrets: LegacySecrets | null;
  generation: GenerationSettings;
  modelOverrides: Record<string, ModelOverride>;
  usageDaily: Record<string, UsageAggregate>;
  compaction: CompactionSettings;
  providerModels: Record<string, ProviderModelsCache>;
  recentModels: RecentModelEntry[];
  favoriteModels: string[];

  // Agents
  builtInAgents: Agent[];
  agents: Agent[];
  activeAgentId: string | null;
  pendingWrite: PendingWrite | null;

  // Conversations
  conversations: Conversation[];
  activeConversationId: string | null;

  setProvider: (provider: AIProviderId) => void;
  updateProviderConfig: (
    providerId: AIProviderId,
    patch: Partial<ProviderConfigState>,
  ) => void;
  setKeyStatus: (providerId: AIProviderId, hasKey: boolean) => void;
  setSessionKey: (providerId: AIProviderId, key: string) => void;
  setKeychainAvailable: (available: boolean | null) => void;
  clearLegacySecret: (providerId: AIProviderId) => void;
  setGeneration: (patch: Partial<GenerationSettings>) => void;
  setModelOverride: (
    key: string,
    override: ModelOverride | null,
  ) => void;
  recordUsage: (
    providerId: string,
    modelId: string,
    usage: UsageInfo,
  ) => void;
  clearUsageHistory: () => void;
  setCompaction: (patch: Partial<CompactionSettings>) => void;
  setProviderModels: (
    providerId: string,
    models: ProviderModelEntry[],
    error?: string,
  ) => void;
  addRecentModel: (providerId: string, modelId: string) => void;
  toggleFavoriteModel: (key: string) => void;
  compactConversation: (
    id: string,
    summary: string,
    keptMessages: Message[],
    coveredCount: number,
  ) => void;

  createAgent: (agent: Agent) => void;
  updateAgent: (agent: Agent) => void;
  deleteAgent: (id: string) => void;
  setActiveAgent: (id: string | null) => void;
  setPendingWrite: (write: PendingWrite | null) => void;

  // Conversation Actions
  createConversation: (title?: string) => string;
  deleteConversation: (id: string) => void;
  deleteAllConversations: () => void;
  setActiveConversation: (id: string) => void;
  updateConversationTitle: (id: string, title: string) => void;
  setConversationPermissionMode: (id: string, mode: PermissionMode) => void;
  setConversationRun: (
    id: string,
    run: ConversationRunState | undefined,
  ) => void;
  updateConversationRun: (
    id: string,
    updater: (run: ConversationRunState) => ConversationRunState,
  ) => void;

  // Active Conversation Message Actions
  getMessages: () => Message[];
  addMessage: (msg: Message) => void;
  addMessageToConversation: (id: string, msg: Message) => void;
  setMessages: (msgs: Message[]) => void;
  deleteMessage: (index: number) => void;
  clearMessages: () => void;
}

const LEGACY_SECRET_FIELDS: Record<string, keyof LegacySecrets> = {
  openai: "openaiKey",
  gemini: "geminiKey",
};

export function migratePersistedAIState(
  persistedState: any,
  version: number,
): any {
  if (version >= 2) return persistedState;

  const old = persistedState ?? {};
  const providerConfigs = createDefaultProviderConfigs();
  if (typeof old.openaiModel === "string" && old.openaiModel.trim()) {
    providerConfigs.openai = {
      ...providerConfigs.openai,
      model: old.openaiModel,
    };
  }
  if (typeof old.geminiModel === "string" && old.geminiModel.trim()) {
    providerConfigs.gemini = {
      ...providerConfigs.gemini,
      model: old.geminiModel,
    };
  }
  if (typeof old.ollamaModel === "string" && old.ollamaModel.trim()) {
    providerConfigs.ollama = {
      ...providerConfigs.ollama,
      model: old.ollamaModel,
    };
  }
  if (typeof old.ollamaUrl === "string" && old.ollamaUrl.trim()) {
    providerConfigs.ollama = {
      ...providerConfigs.ollama,
      baseUrl: old.ollamaUrl,
    };
  }

  const legacySecrets: LegacySecrets = {};
  if (typeof old.openaiKey === "string" && old.openaiKey.trim()) {
    legacySecrets.openaiKey = old.openaiKey;
  }
  if (typeof old.geminiKey === "string" && old.geminiKey.trim()) {
    legacySecrets.geminiKey = old.geminiKey;
  }

  let provider = old.provider ?? "mock";
  if (provider === "openai" || provider === "gemini" || provider === "ollama") {
    if (!providerConfigs[provider]) {
      const definition = getProviderDefinition(provider);
      if (definition) providerConfigs[provider] = getDefaultProviderConfig(definition);
    }
  }

  let conversations = Array.isArray(old.conversations)
    ? old.conversations
    : [];
  let activeConversationId = old.activeConversationId ?? null;

  if (version === 0 || !version) {
    const oldMessages = Array.isArray(old.messages) ? old.messages : [];
    if (conversations.length === 0 && oldMessages.length > 0) {
      const newId = uuidv4();
      conversations = [
        {
          id: newId,
          title: "Previous Chat",
          messages: oldMessages,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ];
      activeConversationId = newId;
    }
  }

  return {
    provider,
    providerConfigs,
    legacySecrets:
      Object.keys(legacySecrets).length > 0 ? legacySecrets : null,
    agents: Array.isArray(old.agents) ? old.agents : [],
    activeAgentId: old.activeAgentId
      ? old.activeAgentId === "latex_expert"
        ? "builtin_latex_expert"
        : old.activeAgentId
      : "builtin_latex_expert",
    pendingWrite: old.pendingWrite ?? null,
    conversations,
    activeConversationId,
  };
}

export const useAIStore = create<AIState>()(
  persist(
    (set, get) => ({
      provider: "mock",
      providerConfigs: createDefaultProviderConfigs(),
      keyStatus: {},
      sessionKeys: {},
      keychainAvailable: null,
      legacySecrets: null,
      generation: { effort: "auto", showReasoning: true },
      modelOverrides: {},
      usageDaily: {},
      compaction: {
        enabled: true,
        thresholdPercent: 80,
        keepRecentMessages: 6,
      },
      providerModels: {},
      recentModels: [],
      favoriteModels: [],

      builtInAgents: getBuiltInAgents(),
      agents: [],
      activeAgentId: "builtin_latex_expert",
      pendingWrite: null,

      conversations: [],
      activeConversationId: null,

      setProvider: (provider) =>
        set((state) => {
          if (state.providerConfigs[provider]) {
            return { provider };
          }
          const definition = getProviderDefinition(provider);
          return {
            provider,
            providerConfigs: {
              ...state.providerConfigs,
              [provider]: definition
                ? getDefaultProviderConfig(definition)
                : { model: "" },
            },
          };
        }),

      updateProviderConfig: (providerId, patch) =>
        set((state) => {
          const existing =
            state.providerConfigs[providerId] ??
            (() => {
              const definition = getProviderDefinition(providerId);
              return definition
                ? getDefaultProviderConfig(definition)
                : { model: "" };
            })();
          return {
            providerConfigs: {
              ...state.providerConfigs,
              [providerId]: { ...existing, ...patch },
            },
          };
        }),

      setKeyStatus: (providerId, hasKey) =>
        set((state) => ({
          keyStatus: { ...state.keyStatus, [providerId]: hasKey },
        })),

      setSessionKey: (providerId, key) =>
        set((state) => {
          const next = { ...state.sessionKeys };
          if (key.trim()) {
            next[providerId] = key;
          } else {
            delete next[providerId];
          }
          return { sessionKeys: next };
        }),

      setKeychainAvailable: (keychainAvailable) => set({ keychainAvailable }),

      setGeneration: (patch) =>
        set((state) => ({
          generation: { ...state.generation, ...patch },
        })),

      setModelOverride: (key, override) =>
        set((state) => {
          const next = { ...state.modelOverrides };
          if (
            !override ||
            (override.contextWindow === undefined &&
              override.maxOutputTokens === undefined &&
              override.supportsReasoning === undefined)
          ) {
            delete next[key];
          } else {
            next[key] = override;
          }
          return { modelOverrides: next };
        }),

      recordUsage: (providerId, modelId, usage) =>
        set((state) => {
          const override =
            state.modelOverrides[modelOverrideKey(providerId, modelId)];
          const info = resolveModelInfo(
            providerId,
            modelId,
            override,
            state.providerModels[providerId]?.models.find(
              (entry) => entry.id === modelId,
            ),
          );
          const cost = estimateCostUsd(info, usage);
          const bucket = usageBucketKey(providerId, modelId, dateKey());
          const next: Record<string, UsageAggregate> = {
            ...state.usageDaily,
            [bucket]: addUsageToAggregate(state.usageDaily[bucket], usage, cost),
          };

          const cutoff = new Date();
          cutoff.setDate(cutoff.getDate() - 120);
          const cutoffKey = dateKey(cutoff);
          for (const key of Object.keys(next)) {
            if (splitUsageBucketKey(key).date < cutoffKey) {
              delete next[key];
            }
          }
          return { usageDaily: next };
        }),

      clearUsageHistory: () => set({ usageDaily: {} }),

      setCompaction: (patch) =>
        set((state) => ({
          compaction: { ...state.compaction, ...patch },
        })),

      setProviderModels: (providerId, models, error) =>
        set((state) => ({
          providerModels: {
            ...state.providerModels,
            [providerId]: {
              models,
              fetchedAt: Date.now(),
              ...(error ? { error } : {}),
            },
          },
        })),

      addRecentModel: (providerId, modelId) =>
        set((state) => {
          if (!modelId.trim()) return {};
          const next = [
            { providerId, modelId },
            ...state.recentModels.filter(
              (entry) =>
                !(
                  entry.providerId === providerId &&
                  entry.modelId === modelId
                ),
            ),
          ].slice(0, 10);
          return { recentModels: next };
        }),

      toggleFavoriteModel: (key) =>
        set((state) => ({
          favoriteModels: state.favoriteModels.includes(key)
            ? state.favoriteModels.filter((item) => item !== key)
            : [...state.favoriteModels, key],
        })),

      compactConversation: (id, summary, keptMessages, coveredCount) =>
        set((state) => ({
          conversations: state.conversations.map((conversation) =>
            conversation.id === id
              ? {
                  ...conversation,
                  summary,
                  summaryUpdatedAt: Date.now(),
                  summaryCoveredMessages:
                    (conversation.summaryCoveredMessages ?? 0) + coveredCount,
                  messages: keptMessages.map((message) => ({
                    ...message,
                    contextTokens: undefined,
                  })),
                  updatedAt: Date.now(),
                }
              : conversation,
          ),
        })),

      clearLegacySecret: (providerId) =>
        set((state) => {
          const field = LEGACY_SECRET_FIELDS[providerId];
          if (!field || !state.legacySecrets?.[field]) return {};
          const next: LegacySecrets = { ...state.legacySecrets };
          delete next[field];
          return {
            legacySecrets: Object.keys(next).length > 0 ? next : null,
          };
        }),

      createAgent: (agent) =>
        set((state) => ({ agents: [...state.agents, agent] })),
      updateAgent: (agent) =>
        set((state) => ({
          agents: state.agents.map((a) => (a.id === agent.id ? agent : a)),
        })),
      deleteAgent: (id) =>
        set((state) => ({
          agents: state.agents.filter((a) => a.id !== id),
          activeAgentId:
            state.activeAgentId === id ? null : state.activeAgentId,
        })),
      setActiveAgent: (id) => set({ activeAgentId: id }),
      setPendingWrite: (write) => set({ pendingWrite: write }),

      createConversation: (title) => {
        const id = uuidv4();
        const newConv: Conversation = {
          id,
          title: title || "New Chat",
          messages: [],
          permissionMode: "ask",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set((state) => ({
          conversations: [newConv, ...state.conversations],
          activeConversationId: id,
        }));
        return id;
      },

      deleteConversation: (id) =>
        set((state) => {
          const newConvs = state.conversations.filter((c) => c.id !== id);
          let newActiveId = state.activeConversationId;
          if (state.activeConversationId === id) {
            newActiveId = newConvs.length > 0 ? newConvs[0].id : null;
          }
          return {
            conversations: newConvs,
            activeConversationId: newActiveId,
          };
        }),

      deleteAllConversations: () =>
        set({ conversations: [], activeConversationId: null }),

      setActiveConversation: (id) => set({ activeConversationId: id }),

      updateConversationTitle: (id, title) =>
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, title } : c,
          ),
        })),

      setConversationPermissionMode: (id, mode) =>
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, permissionMode: mode } : c,
          ),
        })),

      setConversationRun: (id, run) =>
        set((state) => ({
          conversations: state.conversations.map((c) => {
            if (c.id !== id) return c;
            if (!run) {
              const { run: _removed, ...rest } = c;
              return rest;
            }
            return { ...c, run };
          }),
        })),

      updateConversationRun: (id, updater) =>
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === id && c.run ? { ...c, run: updater(c.run) } : c,
          ),
        })),

      getMessages: () => {
        const state = get();
        const active = state.conversations.find(
          (c) => c.id === state.activeConversationId,
        );
        return active ? active.messages : [];
      },

      addMessage: (msg) =>
        set((state) => {
          if (!state.activeConversationId) {
            const id = uuidv4();
            const newConv: Conversation = {
              id,
              title: "New Chat",
              messages: [msg],
              permissionMode: "ask",
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            return {
              conversations: [newConv, ...state.conversations],
              activeConversationId: id,
            };
          }

          return {
            conversations: state.conversations.map((c) =>
              c.id === state.activeConversationId
                ? {
                    ...c,
                    messages: [...c.messages, msg],
                    updatedAt: Date.now(),
                  }
                : c,
            ),
          };
        }),

      addMessageToConversation: (id, msg) =>
        set((state) => ({
          conversations: state.conversations.map((conversation) =>
            conversation.id === id
              ? {
                  ...conversation,
                  messages: [...conversation.messages, msg],
                  updatedAt: Date.now(),
                }
              : conversation,
          ),
        })),

      setMessages: (msgs) =>
        set((state) => {
          if (!state.activeConversationId) return {};
          return {
            conversations: state.conversations.map((c) =>
              c.id === state.activeConversationId
                ? { ...c, messages: msgs, updatedAt: Date.now() }
                : c,
            ),
          };
        }),

      deleteMessage: (index) =>
        set((state) => {
          if (!state.activeConversationId) return {};
          return {
            conversations: state.conversations.map((c) =>
              c.id === state.activeConversationId
                ? {
                    ...c,
                    messages: c.messages.filter((_, i) => i !== index),
                    updatedAt: Date.now(),
                  }
                : c,
            ),
          };
        }),

      clearMessages: () =>
        set((state) => {
          if (!state.activeConversationId) return {};
          return {
            conversations: state.conversations.map((c) =>
              c.id === state.activeConversationId
                ? {
                    ...c,
                    messages: [],
                    summary: undefined,
                    summaryUpdatedAt: undefined,
                    summaryCoveredMessages: undefined,
                    updatedAt: Date.now(),
                  }
                : c,
            ),
          };
        }),
    }),
    {
      name: "datatex-ai-storage",
      version: 2,
      partialize: (state) => ({
        provider: state.provider,
        providerConfigs: state.providerConfigs,
        legacySecrets: state.legacySecrets ?? undefined,
        generation: state.generation,
        modelOverrides: state.modelOverrides,
        usageDaily: state.usageDaily,
        compaction: state.compaction,
        providerModels: state.providerModels,
        recentModels: state.recentModels,
        favoriteModels: state.favoriteModels,
        agents: state.agents,
        activeAgentId: state.activeAgentId,
        pendingWrite: state.pendingWrite,
        conversations: state.conversations,
        activeConversationId: state.activeConversationId,
      }),
      migrate: (persistedState: any, version: number) =>
        migratePersistedAIState(persistedState, version),
      // A run that was still marked active when the app closed cannot be
      // running anymore; keep its progress as interrupted so it can continue.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        for (const conversation of state.conversations ?? []) {
          if (
            conversation.run &&
            (conversation.run.status === "running" ||
              conversation.run.status === "retrying")
          ) {
            state.setConversationRun(conversation.id, {
              ...conversation.run,
              status: "interrupted",
              updatedAt: Date.now(),
            });
          }
        }
      },
    },
  ),
);
