import { getProviderDefinition } from "./aiProviders";
import {
  EffortCapabilities,
  resolveEffortCapabilities,
  unsupportedCapabilities,
} from "./effortCapabilities";

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion?: number;
}

export interface ModelOverride {
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsReasoning?: boolean;
}

export interface ModelDiscoveryInfo {
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  supportsReasoning?: boolean | null;
  supportsTools?: boolean | null;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}

export interface ModelInfo {
  id: string;
  providerId: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsReasoning: boolean;
  supportsTools: boolean;
  supportsTemperature: boolean;
  supportsThinkingBudget: boolean;
  effortCapabilities: EffortCapabilities;
  pricing?: ModelPricing;
  source: "catalog" | "heuristic" | "user";
}

interface CatalogModel {
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsReasoning: boolean;
  supportsTemperature?: boolean;
  pricing?: ModelPricing;
}

const CATALOG: Record<string, Record<string, CatalogModel>> = {
  openai: {
    "gpt-4o": {
      contextWindow: 128_000,
      maxOutputTokens: 16_384,
      supportsReasoning: false,
      pricing: { inputPerMillion: 2.5, outputPerMillion: 10, cachedInputPerMillion: 1.25 },
    },
    "gpt-4o-mini": {
      contextWindow: 128_000,
      maxOutputTokens: 16_384,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0.15, outputPerMillion: 0.6, cachedInputPerMillion: 0.075 },
    },
    "gpt-4.1": {
      contextWindow: 1_047_576,
      maxOutputTokens: 32_768,
      supportsReasoning: false,
      pricing: { inputPerMillion: 2, outputPerMillion: 8, cachedInputPerMillion: 0.5 },
    },
    "o3-mini": {
      contextWindow: 200_000,
      maxOutputTokens: 100_000,
      supportsReasoning: true,
      supportsTemperature: false,
      pricing: { inputPerMillion: 1.1, outputPerMillion: 4.4, cachedInputPerMillion: 0.55 },
    },
  },
  gemini: {
    "gemini-2.5-flash": {
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsReasoning: true,
      pricing: { inputPerMillion: 0.3, outputPerMillion: 2.5, cachedInputPerMillion: 0.075 },
    },
    "gemini-2.5-pro": {
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsReasoning: true,
      pricing: { inputPerMillion: 1.25, outputPerMillion: 10, cachedInputPerMillion: 0.3125 },
    },
    "gemini-2.0-flash": {
      contextWindow: 1_048_576,
      maxOutputTokens: 8192,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0.1, outputPerMillion: 0.4, cachedInputPerMillion: 0.025 },
    },
    "gemini-1.5-flash": {
      contextWindow: 1_048_576,
      maxOutputTokens: 8192,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0.075, outputPerMillion: 0.3, cachedInputPerMillion: 0.01875 },
    },
  },
  anthropic: {
    "claude-sonnet-4-20250514": {
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      supportsReasoning: true,
      pricing: { inputPerMillion: 3, outputPerMillion: 15 },
    },
    "claude-3-7-sonnet-latest": {
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      supportsReasoning: true,
      pricing: { inputPerMillion: 3, outputPerMillion: 15 },
    },
    "claude-3-5-haiku-latest": {
      contextWindow: 200_000,
      maxOutputTokens: 8192,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0.8, outputPerMillion: 4 },
    },
  },
  openrouter: {
    "openai/gpt-4o-mini": {
      contextWindow: 128_000,
      maxOutputTokens: 16_384,
      supportsReasoning: false,
    },
    "anthropic/claude-sonnet-4": {
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      supportsReasoning: true,
    },
    "google/gemini-2.5-flash": {
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsReasoning: true,
    },
    "meta-llama/llama-3.3-70b-instruct": {
      contextWindow: 131_072,
      maxOutputTokens: 16_384,
      supportsReasoning: false,
    },
  },
  groq: {
    "llama-3.3-70b-versatile": {
      contextWindow: 131_072,
      maxOutputTokens: 32_768,
      supportsReasoning: false,
    },
    "llama-3.1-8b-instant": {
      contextWindow: 131_072,
      maxOutputTokens: 8192,
      supportsReasoning: false,
    },
    "qwen/qwen3-32b": {
      contextWindow: 131_072,
      maxOutputTokens: 32_768,
      supportsReasoning: true,
    },
  },
  mistral: {
    "mistral-large-latest": {
      contextWindow: 128_000,
      supportsReasoning: false,
    },
    "mistral-small-latest": {
      contextWindow: 128_000,
      supportsReasoning: false,
    },
    "codestral-latest": {
      contextWindow: 256_000,
      supportsReasoning: false,
    },
  },
  deepseek: {
    "deepseek-chat": {
      contextWindow: 65_536,
      maxOutputTokens: 8192,
      supportsReasoning: false,
    },
    "deepseek-reasoner": {
      contextWindow: 65_536,
      maxOutputTokens: 65_536,
      supportsReasoning: true,
      supportsTemperature: false,
    },
  },
  xai: {
    "grok-3-mini": {
      contextWindow: 131_072,
      supportsReasoning: true,
      supportsTemperature: false,
    },
    "grok-3": {
      contextWindow: 131_072,
      supportsReasoning: true,
    },
    "grok-2-latest": {
      contextWindow: 131_072,
      supportsReasoning: false,
    },
  },
  ollama: {
    llama3: {
      contextWindow: 8192,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
    },
    "llama3.1": {
      contextWindow: 131_072,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
    },
    mistral: {
      contextWindow: 32_768,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
    },
    "qwen2.5-coder": {
      contextWindow: 32_768,
      supportsReasoning: false,
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
    },
  },
};

export function modelOverrideKey(providerId: string, modelId: string): string {
  return `${providerId}::${modelId}`;
}

function heuristicContextWindow(providerId: string, modelId: string): number | undefined {
  const model = modelId.toLowerCase();
  if (
    model.includes("gemini-2.5") ||
    model.includes("gemini-2.0") ||
    model.includes("gemini-1.5") ||
    model.includes("gemini-3")
  ) {
    return 1_048_576;
  }
  if (model.includes("gpt-4.1")) return 1_047_576;
  if (model.includes("gpt-4o") || model.includes("gpt-4-turbo")) return 128_000;
  if (
    model.startsWith("o1") ||
    model.startsWith("o3") ||
    model.startsWith("o4") ||
    model.includes("/o1") ||
    model.includes("/o3") ||
    model.includes("/o4")
  ) {
    return 200_000;
  }
  if (model.includes("claude")) return 200_000;
  if (model.includes("grok")) return 131_072;
  if (model.includes("deepseek-v4")) return 1_048_576;
  if (model.includes("deepseek")) return 65_536;
  if (model.includes("llama-3.3") || model.includes("llama3.1")) return 131_072;
  if (model.includes("llama3") && !model.includes("llama3.1")) return 8192;
  if (model.includes("codestral")) return 256_000;
  if (model.includes("mistral")) return 128_000;
  if (providerId === "ollama") return 8192;
  return undefined;
}

function heuristicSupportsReasoning(modelId: string): boolean {
  const model = modelId.toLowerCase();
  if (model.includes("haiku-3-5") || model.includes("instant")) return false;
  return (
    model.includes("claude") ||
    model.includes("gemini-2.5") ||
    model.includes("gemini-3") ||
    model.includes("deepseek-reasoner") ||
    model.includes("deepseek-v4") ||
    model.includes("qwen3") ||
    model.includes("kimi") ||
    model.includes("glm-4.5") ||
    model.includes("glm-4.6") ||
    model.includes("glm-5") ||
    model.includes("grok-3") ||
    model.includes("grok-4") ||
    model.includes("gpt-oss") ||
    model.includes("magistral") ||
    model.includes("reasoner") ||
    model.includes("thinking") ||
    /(^|[\/:-])(o1|o3|o4)([^0-9]|$)/.test(model) ||
    model.includes("gpt-5")
  );
}

function positiveNumber(value: number | null | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function finiteNumber(value: number | null | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function resolveModelInfo(
  providerId: string,
  modelId: string,
  override?: ModelOverride,
  discovered?: ModelDiscoveryInfo | null,
): ModelInfo {
  const definition = getProviderDefinition(providerId);
  const provider = definition?.protocol ?? "openai";
  const id = modelId.trim();
  const catalogEntry = id ? CATALOG[providerId]?.[id] : undefined;
  const discoveredEntry = discovered ?? undefined;
  const hasOverride =
    override !== undefined &&
    (override.contextWindow !== undefined ||
      override.maxOutputTokens !== undefined ||
      override.supportsReasoning !== undefined);

  const supportsReasoning =
    override?.supportsReasoning !== undefined
      ? override.supportsReasoning
      : discoveredEntry?.supportsReasoning != null
        ? Boolean(discoveredEntry.supportsReasoning)
        : catalogEntry
          ? catalogEntry.supportsReasoning
          : id
            ? heuristicSupportsReasoning(id)
            : false;

  const effortCapabilities = id
    ? resolveEffortCapabilities({
        providerId,
        protocol: provider,
        modelId: id,
        supportsReasoning,
      })
    : unsupportedCapabilities();

  const supportsThinkingBudget = effortCapabilities.supportsThinkingBudget;
  const supportsTools =
    discoveredEntry?.supportsTools != null
      ? Boolean(discoveredEntry.supportsTools)
      : definition
        ? definition.capabilities.tools
        : true;
  const supportsTemperature = catalogEntry?.supportsTemperature ?? true;

  let pricing = catalogEntry?.pricing;
  if (!pricing && discoveredEntry) {
    const input = finiteNumber(discoveredEntry.inputPricePerMillion);
    const output = finiteNumber(discoveredEntry.outputPricePerMillion);
    if (input !== undefined && output !== undefined) {
      pricing = { inputPerMillion: input, outputPerMillion: output };
    }
  }
  if (!pricing && providerId === "ollama") {
    pricing = { inputPerMillion: 0, outputPerMillion: 0 };
  }

  const source: ModelInfo["source"] = hasOverride
    ? "user"
    : catalogEntry
      ? "catalog"
      : "heuristic";

  return {
    id,
    providerId,
    contextWindow:
      override?.contextWindow ??
      positiveNumber(discoveredEntry?.contextWindow) ??
      catalogEntry?.contextWindow ??
      (id ? heuristicContextWindow(providerId, id) : undefined),
    maxOutputTokens:
      override?.maxOutputTokens ??
      positiveNumber(discoveredEntry?.maxOutputTokens) ??
      catalogEntry?.maxOutputTokens,
    supportsReasoning: effortCapabilities.supported,
    supportsTools,
    supportsTemperature,
    supportsThinkingBudget,
    effortCapabilities,
    pricing,
    source,
  };
}

export function supportsEffort(modelInfo: ModelInfo): boolean {
  return modelInfo.effortCapabilities.supported;
}
