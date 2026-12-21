export type ProviderProtocol =
  | "openai"
  | "anthropic"
  | "gemini"
  | "ollama"
  | "mock";

export type ProviderAuthType = "api-key" | "url" | "none";

export type ProviderCategory =
  | "frontier"
  | "gateway"
  | "local"
  | "custom"
  | "developer";

export interface ProviderCapabilities {
  chat: boolean;
  tools: boolean;
  embeddings: boolean;
}

export interface ProviderDefinition {
  id: string;
  name: string;
  /** Optional i18n key for providers whose label should be translated. */
  labelKey?: string;
  aliases: string[];
  protocol: ProviderProtocol;
  authType: ProviderAuthType;
  /** Keys are optional (e.g. local OpenAI-compatible servers). */
  keyOptional?: boolean;
  defaultBaseUrl: string;
  defaultModel: string;
  /** Default model for embeddings when the provider supports them. */
  defaultEmbeddingModel?: string;
  suggestedModels: string[];
  capabilities: ProviderCapabilities;
  category: ProviderCategory;
  popular?: boolean;
  /** Whether the provider exposes a GET /models endpoint for live model discovery. */
  supportsModelDiscovery?: boolean;
  /** Whether the user may edit the base URL in provider settings. */
  editableUrl?: boolean;
  /** Whether the user may edit the provider display name. */
  editableName?: boolean;
  descriptionKey: string;
}

export interface ProviderConfigState {
  model: string;
  baseUrl?: string;
  customName?: string;
  embeddingModel?: string;
}

export type EffortLevel =
  | "auto"
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export interface GenerationSettings {
  effort: EffortLevel;
  thinkingBudget?: number;
  maxOutputTokens?: number;
  showReasoning: boolean;
}

export interface RuntimeProviderConfig {
  provider: string;
  protocol: ProviderProtocol;
  api_key?: string;
  model?: string;
  embedding_model?: string;
  url?: string;
  /** Canonical effort level selected by the user. */
  effort?: string;
  /** Concrete wire-level effort value (e.g. "none", "xhigh") for effort-based APIs. */
  reasoning_effort?: string;
  /** Wire-level thinking level (e.g. Gemini 3 "low" / "high"). */
  thinking_level?: string;
  thinking?: boolean;
  thinking_budget?: number;
  max_output_tokens?: number;
  context_window?: number;
}

export const PROVIDER_CATEGORIES: ProviderCategory[] = [
  "frontier",
  "gateway",
  "local",
  "custom",
  "developer",
];

export const PROVIDER_DEFINITIONS: ProviderDefinition[] = [
  {
    id: "openai",
    name: "OpenAI",
    aliases: ["gpt", "chatgpt", "codex"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    defaultEmbeddingModel: "text-embedding-3-small",
    suggestedModels: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o3-mini"],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "frontier",
    popular: true,
    descriptionKey: "ai.settings.providerInfo.openai",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    aliases: ["google", "gemini", "google ai"],
    protocol: "gemini",
    authType: "api-key",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-1.5-flash",
    defaultEmbeddingModel: "text-embedding-004",
    suggestedModels: [
      "gemini-2.5-flash",
      "gemini-2.5-pro",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
    ],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "frontier",
    popular: true,
    descriptionKey: "ai.settings.providerInfo.gemini",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    aliases: ["claude"],
    protocol: "anthropic",
    authType: "api-key",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    suggestedModels: [
      "claude-sonnet-4-20250514",
      "claude-3-7-sonnet-latest",
      "claude-3-5-haiku-latest",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    popular: true,
    descriptionKey: "ai.settings.providerInfo.anthropic",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    aliases: ["router", "open router"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    suggestedModels: [
      "openai/gpt-4o-mini",
      "anthropic/claude-sonnet-4",
      "google/gemini-2.5-flash",
      "meta-llama/llama-3.3-70b-instruct",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    popular: true,
    descriptionKey: "ai.settings.providerInfo.openrouter",
  },
  {
    id: "groq",
    name: "Groq",
    aliases: ["groqcloud"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    suggestedModels: [
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
      "qwen/qwen3-32b",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    descriptionKey: "ai.settings.providerInfo.groq",
  },
  {
    id: "cerebras",
    name: "Cerebras",
    aliases: ["cerebras cloud"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "llama-3.3-70b",
    suggestedModels: [
      "llama-3.3-70b",
      "llama3.1-8b",
      "qwen-3-32b",
      "gpt-oss-120b",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    descriptionKey: "ai.settings.providerInfo.cerebras",
  },
  {
    id: "together",
    name: "Together AI",
    aliases: ["together", "togetherai"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    suggestedModels: [
      "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen2.5-Coder-32B-Instruct",
      "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    descriptionKey: "ai.settings.providerInfo.together",
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    aliases: ["fireworks", "fireworks ai"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    suggestedModels: [
      "accounts/fireworks/models/llama-v3p3-70b-instruct",
      "accounts/fireworks/models/deepseek-r1",
      "accounts/fireworks/models/qwen2p5-coder-32b-instruct",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    descriptionKey: "ai.settings.providerInfo.fireworks",
  },
  {
    id: "tokenrouter",
    name: "TokenRouter",
    aliases: ["token router"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.tokenrouter.com/v1",
    defaultModel: "deepseek/deepseek-v4.1-flash-1017-free",
    suggestedModels: [
      "deepseek/deepseek-v4.1-flash-1017-free",
      "moonshotai/kimi-k3.1-pro",
      "z-ai/glm-5.3",
      "openai/gpt-5.4-mini",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "gateway",
    descriptionKey: "ai.settings.providerInfo.tokenrouter",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    aliases: ["mistral", "codestral"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    suggestedModels: [
      "mistral-large-latest",
      "mistral-small-latest",
      "codestral-latest",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.mistral",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    aliases: ["deep seek"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.deepseek",
  },
  {
    id: "xai",
    name: "xAI",
    aliases: ["grok", "x ai"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    suggestedModels: ["grok-3-mini", "grok-3", "grok-2-latest"],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.xai",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    aliases: ["sonar"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.perplexity.ai",
    defaultModel: "sonar",
    suggestedModels: [
      "sonar",
      "sonar-pro",
      "sonar-reasoning",
      "sonar-deep-research",
    ],
    supportsModelDiscovery: false,
    capabilities: { chat: true, tools: false, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.perplexity",
  },
  {
    id: "moonshot",
    name: "Moonshot AI",
    aliases: ["kimi", "moonshot"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.moonshot.ai/v1",
    defaultModel: "kimi-k2-0711-preview",
    suggestedModels: [
      "kimi-k2-0711-preview",
      "kimi-k2-turbo-preview",
      "moonshot-v1-8k",
      "moonshot-v1-32k",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.moonshot",
  },
  {
    id: "zai",
    name: "Z.ai",
    aliases: ["z.ai", "glm", "zhipu"],
    protocol: "openai",
    authType: "api-key",
    defaultBaseUrl: "https://api.z.ai/api/paas/v4",
    defaultModel: "glm-4.6",
    suggestedModels: [
      "glm-4.6",
      "glm-4.5",
      "glm-4.5-air",
      "glm-4.5-flash",
    ],
    capabilities: { chat: true, tools: true, embeddings: false },
    category: "frontier",
    descriptionKey: "ai.settings.providerInfo.zai",
  },
  {
    id: "ollama",
    name: "Ollama",
    labelKey: "ai.settings.providerInfo.ollamaTitle",
    aliases: ["local", "llama", "localhost"],
    protocol: "ollama",
    authType: "url",
    defaultBaseUrl: "http://localhost:11434",
    defaultModel: "llama3",
    defaultEmbeddingModel: "nomic-embed-text",
    suggestedModels: ["llama3", "llama3.1", "mistral", "qwen2.5-coder"],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "local",
    popular: true,
    editableUrl: true,
    descriptionKey: "ai.settings.providerInfo.ollama",
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    aliases: ["lm studio", "local openai"],
    protocol: "openai",
    authType: "url",
    defaultBaseUrl: "http://localhost:1234/v1",
    defaultModel: "",
    suggestedModels: [],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "local",
    editableUrl: true,
    descriptionKey: "ai.settings.providerInfo.lmstudio",
  },
  {
    id: "vllm",
    name: "vLLM",
    aliases: ["vllm server", "local server"],
    protocol: "openai",
    authType: "api-key",
    keyOptional: true,
    defaultBaseUrl: "http://localhost:8000/v1",
    defaultModel: "",
    suggestedModels: [],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "local",
    editableUrl: true,
    descriptionKey: "ai.settings.providerInfo.vllm",
  },
  {
    id: "custom",
    name: "Custom provider",
    labelKey: "ai.provider.custom",
    aliases: ["openai compatible", "local server", "lm studio", "vllm", "gateway"],
    protocol: "openai",
    authType: "api-key",
    keyOptional: true,
    defaultBaseUrl: "",
    defaultModel: "",
    suggestedModels: [],
    capabilities: { chat: true, tools: true, embeddings: true },
    category: "custom",
    popular: true,
    editableUrl: true,
    editableName: true,
    descriptionKey: "ai.settings.providerInfo.custom",
  },
  {
    id: "mock",
    name: "Mock AI (Debug)",
    labelKey: "ai.provider.mock",
    aliases: ["debug", "test", "mock"],
    protocol: "mock",
    authType: "none",
    defaultBaseUrl: "",
    defaultModel: "",
    suggestedModels: [],
    capabilities: { chat: true, tools: false, embeddings: false },
    category: "developer",
    descriptionKey: "ai.settings.providerInfo.mock",
  },
];

const PROVIDER_MAP = new Map(
  PROVIDER_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export function getProviderDefinition(
  providerId: string,
): ProviderDefinition | undefined {
  return PROVIDER_MAP.get(providerId);
}

export function getProviderDisplayName(
  definition: ProviderDefinition,
  translate: (key: string) => string,
  config?: ProviderConfigState,
): string {
  if (definition.editableName && config?.customName?.trim()) {
    return config.customName.trim();
  }
  if (definition.labelKey) {
    const translated = translate(definition.labelKey);
    if (translated && translated !== definition.labelKey) return translated;
  }
  return definition.name;
}

export function getDefaultProviderConfig(
  definition: ProviderDefinition,
): ProviderConfigState {
  return {
    model: definition.defaultModel,
    baseUrl: definition.editableUrl ? definition.defaultBaseUrl : undefined,
    customName: undefined,
  };
}

export function getProviderBaseUrl(
  definition: ProviderDefinition,
  config?: ProviderConfigState,
): string {
  return (config?.baseUrl?.trim() || definition.defaultBaseUrl).replace(
    /\/+$/,
    "",
  );
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function isValidBaseUrl(url: string): boolean {
  const normalized = normalizeBaseUrl(url);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isLocalBaseUrl(url: string): boolean {
  try {
    const { hostname } = new URL(normalizeBaseUrl(url));
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]" ||
      hostname === "0.0.0.0" ||
      hostname.endsWith(".local")
    );
  } catch {
    return false;
  }
}

export function providerRequiresKey(
  definition: ProviderDefinition,
): boolean {
  return definition.authType === "api-key" && !definition.keyOptional;
}

export function providerSupportsKey(
  definition: ProviderDefinition,
): boolean {
  return definition.protocol !== "mock" && definition.authType !== "url" && definition.authType !== "none";
}

export function matchesProviderSearch(
  definition: ProviderDefinition,
  query: string,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return (
    definition.name.toLowerCase().includes(normalized) ||
    definition.id.toLowerCase().includes(normalized) ||
    definition.aliases.some((alias) => alias.includes(normalized))
  );
}
