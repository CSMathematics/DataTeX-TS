import { invoke } from "@tauri-apps/api/core";
import { useAIStore, LegacySecrets } from "../stores/aiStore";
import {
  getProviderDefinition,
  normalizeBaseUrl,
  PROVIDER_DEFINITIONS,
  providerSupportsKey,
  RuntimeProviderConfig,
} from "./aiProviders";
import { modelOverrideKey, resolveModelInfo } from "./modelCatalog";
import { resolveEffectiveEffort } from "./effortCapabilities";
import type { UsageInfo } from "./aiUsage";

export interface ProviderDraft {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  customName?: string;
}

export interface ProviderModelEntry {
  id: string;
  name?: string | null;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  supportsReasoning?: boolean | null;
  supportsTools?: boolean | null;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  latency_ms: number;
  model_count?: number | null;
}

export interface SaveKeyResult {
  persisted: boolean;
  error?: string;
}

export interface SummaryResponse {
  summary: string;
  usage?: UsageInfo | null;
}

export interface ProviderQuota {
  available: boolean;
  kind: string;
  balance?: number | null;
  currency?: string | null;
  total?: number | null;
  used?: number | null;
  message?: string | null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export function toErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown error";
  }
}

function legacySecretFor(
  legacySecrets: LegacySecrets | null,
  providerId: string,
): string | undefined {
  if (!legacySecrets) return undefined;
  if (providerId === "openai") return legacySecrets.openaiKey;
  if (providerId === "gemini") return legacySecrets.geminiKey;
  return undefined;
}

export function buildRuntimeProviderConfig(
  providerId: string,
  draft: ProviderDraft = {},
  options: { includeGeneration?: boolean } = {},
): RuntimeProviderConfig {
  const state = useAIStore.getState();
  const definition = getProviderDefinition(providerId);
  const stored = state.providerConfigs[providerId];

  if (!definition) {
    return {
      provider: providerId,
      protocol: "openai",
      model: draft.model ?? stored?.model,
      url: draft.baseUrl ?? stored?.baseUrl,
    };
  }

  const model = (draft.model ?? stored?.model ?? definition.defaultModel).trim();
  const rawBaseUrl =
    draft.baseUrl ?? stored?.baseUrl ?? definition.defaultBaseUrl;
  const url = rawBaseUrl ? normalizeBaseUrl(rawBaseUrl) : undefined;
  const apiKey =
    draft.apiKey?.trim() ||
    state.sessionKeys[providerId] ||
    legacySecretFor(state.legacySecrets, providerId) ||
    undefined;

  const embeddingModel = (
    stored?.embeddingModel ??
    definition.defaultEmbeddingModel ??
    ""
  ).trim();

  const config: RuntimeProviderConfig = {
    provider: providerId,
    protocol: definition.protocol,
    ...(apiKey ? { api_key: apiKey } : {}),
    ...(model ? { model } : {}),
    ...(url ? { url } : {}),
  };
  if (embeddingModel) {
    config.embedding_model = embeddingModel;
  }

  if (options.includeGeneration !== false) {
    const generation = state.generation;
    const override = state.modelOverrides[modelOverrideKey(providerId, model)];
    const discovered = state.providerModels[providerId]?.models.find(
      (entry) => entry.id === model,
    );
    const modelInfo = resolveModelInfo(providerId, model, override, discovered);

    if (generation.maxOutputTokens && generation.maxOutputTokens > 0) {
      config.max_output_tokens = generation.maxOutputTokens;
    }

    if (modelInfo.supportsReasoning) {
      const capabilities = modelInfo.effortCapabilities;
      const effectiveEffort = resolveEffectiveEffort(
        generation.effort,
        capabilities,
      );

      if (effectiveEffort === "off") {
        config.thinking = false;
        const wireOff = capabilities.wireEffort.off;
        if (wireOff) {
          config.reasoning_effort = wireOff;
        }
      } else if (effectiveEffort !== "auto") {
        config.effort = effectiveEffort;
        config.thinking = true;

        if (capabilities.mode === "effort") {
          config.reasoning_effort =
            capabilities.wireEffort[effectiveEffort] ?? effectiveEffort;
        } else if (capabilities.mode === "thinkingLevel") {
          config.thinking_level =
            capabilities.wireThinkingLevel[effectiveEffort] ?? effectiveEffort;
        } else if (capabilities.mode === "budget") {
          const minBudget = Math.max(1024, capabilities.minThinkingBudget);
          const requestedBudget =
            generation.thinkingBudget &&
            generation.thinkingBudget >= minBudget
              ? generation.thinkingBudget
              : undefined;
          const mappedBudget = capabilities.budgets[effectiveEffort];
          config.thinking_budget = Math.max(
            1024,
            capabilities.minThinkingBudget,
            requestedBudget ?? mappedBudget ?? 4096,
          );
        }
      }
    }

    if (
      override?.contextWindow &&
      override.contextWindow > 0 &&
      definition.protocol === "ollama"
    ) {
      config.context_window = override.contextWindow;
    }
  }

  return config;
}

export function buildActiveEmbeddingConfig(): RuntimeProviderConfig {
  const providerId = useAIStore.getState().provider;
  return buildRuntimeProviderConfig(providerId);
}

export async function saveProviderKey(
  providerId: string,
  apiKey: string,
  options: { keepLegacyOnFailure?: boolean } = {},
): Promise<SaveKeyResult> {
  const key = apiKey.trim();
  if (!key) return { persisted: true };
  const state = useAIStore.getState();

  if (isTauriRuntime()) {
    try {
      await invoke("save_provider_key", { providerId, apiKey: key });
      state.setKeychainAvailable(true);
      state.setKeyStatus(providerId, true);
      state.setSessionKey(providerId, "");
      state.clearLegacySecret(providerId);
      return { persisted: true };
    } catch (error) {
      state.setKeychainAvailable(false);
      state.setSessionKey(providerId, key);
      state.setKeyStatus(providerId, true);
      if (!options.keepLegacyOnFailure) {
        state.clearLegacySecret(providerId);
      }
      return { persisted: false, error: toErrorMessage(error) };
    }
  }

  state.setKeychainAvailable(false);
  state.setSessionKey(providerId, key);
  state.setKeyStatus(providerId, true);
  if (!options.keepLegacyOnFailure) {
    state.clearLegacySecret(providerId);
  }
  return { persisted: false };
}

export async function deleteProviderKey(providerId: string): Promise<void> {
  const state = useAIStore.getState();
  if (isTauriRuntime()) {
    try {
      await invoke("delete_provider_key", { providerId });
    } catch (error) {
      state.setKeychainAvailable(false);
      console.warn("Could not delete provider key from keychain", error);
    }
  }
  state.setSessionKey(providerId, "");
  state.setKeyStatus(providerId, false);
  state.clearLegacySecret(providerId);
}

function applyLegacyKeyStatus(): void {
  const state = useAIStore.getState();
  const legacy = state.legacySecrets;
  if (legacy?.openaiKey) state.setKeyStatus("openai", true);
  if (legacy?.geminiKey) state.setKeyStatus("gemini", true);
}

let pendingKeyCheck: Promise<void> | undefined;

export function initializeProviderKeys(): Promise<void> {
  return pendingKeyCheck ??= checkProviderKeys().finally(() => {
    pendingKeyCheck = undefined;
  });
}

async function checkProviderKeys(): Promise<void> {
  const state = useAIStore.getState();

  if (!isTauriRuntime()) {
    state.setKeychainAvailable(false);
    applyLegacyKeyStatus();
    return;
  }

  let available = true;
  const legacy = state.legacySecrets;

  if (legacy?.openaiKey) {
    const result = await saveProviderKey("openai", legacy.openaiKey, {
      keepLegacyOnFailure: true,
    });
    if (!result.persisted) available = false;
  }
  if (legacy?.geminiKey) {
    const result = await saveProviderKey("gemini", legacy.geminiKey, {
      keepLegacyOnFailure: true,
    });
    if (!result.persisted) available = false;
  }

  if (available) {
    const providerIds = PROVIDER_DEFINITIONS.filter(providerSupportsKey).map(d => d.id);
    const before = useAIStore.getState().keyStatus;
    const statuses = await invoke<Record<string, boolean>>("provider_key_statuses", {
      providerIds,
    }).catch(() => ({} as Record<string, boolean>));
    const current = useAIStore.getState();
    const keyStatus = { ...current.keyStatus };
    for (const id of providerIds) {
      if (typeof statuses[id] !== "boolean") {
        available = false;
      } else if (keyStatus[id] === before[id]) {
        // A save/delete that completed during the scan takes precedence.
        keyStatus[id] = Boolean(current.sessionKeys[id]) || statuses[id];
      }
    }
    useAIStore.setState({ keyStatus, keychainAvailable: available });
  } else {
    state.setKeychainAvailable(false);
  }

  applyLegacyKeyStatus();
}

export async function listProviderModels(
  providerId: string,
  draft: ProviderDraft = {},
): Promise<string[]> {
  const definition = getProviderDefinition(providerId);
  if (definition && definition.supportsModelDiscovery === false) {
    return [...definition.suggestedModels];
  }
  if (!isTauriRuntime()) {
    if (definition && definition.suggestedModels.length > 0) {
      return [...definition.suggestedModels];
    }
    throw new Error(
      "Model discovery is available in the desktop app. Enter a model manually.",
    );
  }

  try {
    const models = await invoke<string[]>("list_provider_models", {
      config: buildRuntimeProviderConfig(providerId, draft),
    });
    return Array.isArray(models) ? models.filter(Boolean) : [];
  } catch (error) {
    throw new Error(toErrorMessage(error));
  }
}

export async function listProviderModelDetails(
  providerId: string,
  draft: ProviderDraft = {},
): Promise<ProviderModelEntry[]> {
  const definition = getProviderDefinition(providerId);
  if (definition && definition.supportsModelDiscovery === false) {
    return definition.suggestedModels.map((id) => ({ id }));
  }
  if (!isTauriRuntime()) {
    return (definition?.suggestedModels ?? []).map((id) => ({ id }));
  }

  try {
    const models = await invoke<ProviderModelEntry[]>(
      "list_provider_model_details",
      {
        config: buildRuntimeProviderConfig(providerId, draft, {
          includeGeneration: false,
        }),
      },
    );
    return Array.isArray(models) ? models.filter((model) => Boolean(model?.id)) : [];
  } catch (error) {
    throw new Error(toErrorMessage(error));
  }
}

export async function testProviderConnection(
  providerId: string,
  draft: ProviderDraft = {},
): Promise<ProviderTestResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      message: "Connection tests are available in the desktop app.",
      latency_ms: 0,
      model_count: null,
    };
  }

  try {
    return await invoke<ProviderTestResult>("test_provider_connection", {
      config: buildRuntimeProviderConfig(providerId, draft),
    });
  } catch (error) {
    return {
      ok: false,
      message: toErrorMessage(error),
      latency_ms: 0,
      model_count: null,
    };
  }
}

export async function getProviderQuota(
  providerId: string,
): Promise<ProviderQuota> {
  if (!isTauriRuntime()) {
    return { available: false, kind: "none", message: null };
  }
  try {
    return await invoke<ProviderQuota>("get_provider_quota", {
      config: buildRuntimeProviderConfig(providerId, {}, { includeGeneration: false }),
    });
  } catch (error) {
    return {
      available: false,
      kind: "none",
      message: toErrorMessage(error),
    };
  }
}

export async function summarizeConversationChunk(
  providerId: string,
  messages: Array<{ role: string; content: string }>,
  previousSummary?: string,
): Promise<SummaryResponse> {
  if (!isTauriRuntime()) {
    throw new Error("Summarization is only available in the desktop app.");
  }
  try {
    return await invoke<SummaryResponse>("summarize_conversation", {
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content,
        tool_calls: null,
        tool_call_id: null,
      })),
      config: buildRuntimeProviderConfig(providerId, {}, { includeGeneration: false }),
      previousSummary: previousSummary ?? null,
    });
  } catch (error) {
    throw new Error(toErrorMessage(error));
  }
}
