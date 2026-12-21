import type { EffortLevel, ProviderProtocol } from "./aiProviders";

export type ThinkingMode =
  | "effort"
  | "budget"
  | "thinkingLevel"
  | "toggle"
  | "none";

export interface EffortCapabilities {
  /** Whether the model can use reasoning / thinking at all. */
  supported: boolean;
  /** Selectable levels, always including "auto". Sorted by canonical order. */
  levels: EffortLevel[];
  mode: ThinkingMode;
  canDisable: boolean;
  supportsThinkingBudget: boolean;
  minThinkingBudget: number;
  maxThinkingBudget?: number;
  /** Token budgets used when effort maps to a thinking budget. */
  budgets: Partial<Record<EffortLevel, number>>;
  /** Wire values for APIs that accept an effort string. */
  wireEffort: Partial<Record<EffortLevel, string>>;
  /** Wire values for APIs that accept a thinking level string. */
  wireThinkingLevel: Partial<Record<EffortLevel, string>>;
}

const LEVEL_ORDER: EffortLevel[] = [
  "auto",
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const THINKING_RANK: Record<EffortLevel, number> = {
  auto: 0,
  off: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
};

const CANONICAL_WIRE: Partial<Record<EffortLevel, string>> = {
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

export const EFFORT_LEVELS: EffortLevel[] = [...LEVEL_ORDER];

function orderedLevels(levels: EffortLevel[]): EffortLevel[] {
  const set = new Set<EffortLevel>(["auto", ...levels]);
  return LEVEL_ORDER.filter((level) => set.has(level));
}

export function unsupportedCapabilities(): EffortCapabilities {
  return {
    supported: false,
    levels: ["auto"],
    mode: "none",
    canDisable: false,
    supportsThinkingBudget: false,
    minThinkingBudget: 1024,
    budgets: {},
    wireEffort: {},
    wireThinkingLevel: {},
  };
}

function makeCapabilities(
  levels: EffortLevel[],
  overrides: Partial<Omit<EffortCapabilities, "supported" | "levels">> = {},
): EffortCapabilities {
  const full = orderedLevels(levels);
  return {
    supported: true,
    levels: full,
    mode: overrides.mode ?? "effort",
    canDisable: overrides.canDisable ?? full.includes("off"),
    supportsThinkingBudget: overrides.supportsThinkingBudget ?? false,
    minThinkingBudget: overrides.minThinkingBudget ?? 1024,
    maxThinkingBudget: overrides.maxThinkingBudget,
    budgets: overrides.budgets ?? {},
    wireEffort: overrides.wireEffort ?? CANONICAL_WIRE,
    wireThinkingLevel: overrides.wireThinkingLevel ?? {},
  };
}

function modelLeaf(modelId: string): string {
  const lower = modelId.trim().toLowerCase();
  const afterSlash = lower.includes("/")
    ? lower.slice(lower.lastIndexOf("/") + 1)
    : lower;
  return afterSlash.split(":")[0];
}

function openAiCaps(leaf: string): EffortCapabilities | null {
  if (
    /(^|[/:-])(o1|o3|o4)([^0-9]|$)/.test(leaf) ||
    leaf.includes("codex-mini")
  ) {
    return makeCapabilities(["low", "medium", "high"], { mode: "effort" });
  }
  if (leaf.includes("gpt-5.2")) {
    return makeCapabilities(["off", "low", "medium", "high", "xhigh"], {
      mode: "effort",
      wireEffort: { ...CANONICAL_WIRE, off: "none" },
    });
  }
  if (leaf.includes("gpt-5.1")) {
    const levels: EffortLevel[] = leaf.includes("codex-max")
      ? ["off", "low", "medium", "high", "xhigh"]
      : ["off", "low", "medium", "high"];
    return makeCapabilities(levels, {
      mode: "effort",
      wireEffort: { ...CANONICAL_WIRE, off: "none" },
    });
  }
  if (leaf.includes("gpt-5")) {
    return makeCapabilities(["minimal", "low", "medium", "high"], {
      mode: "effort",
    });
  }
  return null;
}

function legacyAnthropicBudgetCaps(): EffortCapabilities {
  return makeCapabilities(["off", "low", "medium", "high"], {
    mode: "budget",
    canDisable: true,
    supportsThinkingBudget: true,
    minThinkingBudget: 1024,
    budgets: {
      minimal: 1024,
      low: 1024,
      medium: 4096,
      high: 8192,
      xhigh: 16384,
      max: 24576,
    },
  });
}

function anthropicCaps(leaf: string): EffortCapabilities | null {
  const nativeEffort =
    /claude-(?:opus|sonnet)-4[-.](?:5|6)/.test(leaf) ||
    /claude-4[-.](?:5|6)-(?:opus|sonnet)/.test(leaf);
  if (nativeEffort) {
    const levels: EffortLevel[] = ["off", "low", "medium", "high"];
    if (/opus-4[-.]6/.test(leaf) || /claude-4[-.]6-opus/.test(leaf)) {
      levels.push("max");
    }
    return makeCapabilities(levels, {
      mode: "effort",
      canDisable: true,
    });
  }
  if (leaf.includes("claude")) {
    return legacyAnthropicBudgetCaps();
  }
  return null;
}

function geminiCaps(leaf: string): EffortCapabilities | null {
  if (leaf.includes("gemini-3")) {
    if (leaf.includes("pro")) {
      return makeCapabilities(["low", "high"], {
        mode: "thinkingLevel",
        canDisable: false,
        wireThinkingLevel: { low: "low", high: "high" },
      });
    }
    return makeCapabilities(["minimal", "low", "medium", "high"], {
      mode: "thinkingLevel",
      canDisable: false,
      wireThinkingLevel: {
        minimal: "minimal",
        low: "low",
        medium: "medium",
        high: "high",
      },
    });
  }
  if (leaf.includes("gemini-2.5")) {
    if (leaf.includes("pro")) {
      return makeCapabilities(["low", "medium", "high"], {
        mode: "budget",
        canDisable: false,
        supportsThinkingBudget: true,
        minThinkingBudget: 128,
        budgets: { low: 1024, medium: 8192, high: 24576 },
      });
    }
    return makeCapabilities(["off", "low", "medium", "high"], {
      mode: "budget",
      canDisable: true,
      supportsThinkingBudget: true,
      minThinkingBudget: 0,
      budgets: { low: 1024, medium: 4096, high: 8192 },
    });
  }
  return null;
}

function geminiBudgetFallbackCaps(): EffortCapabilities {
  return makeCapabilities(["off", "low", "medium", "high"], {
    mode: "budget",
    canDisable: true,
    supportsThinkingBudget: true,
    minThinkingBudget: 0,
    budgets: { low: 1024, medium: 4096, high: 8192 },
  });
}

function ollamaCaps(leaf: string): EffortCapabilities | null {
  if (leaf.includes("gpt-oss")) {
    return makeCapabilities(["off", "low", "medium", "high"], {
      mode: "effort",
      canDisable: true,
      wireEffort: { low: "low", medium: "medium", high: "high" },
    });
  }
  if (
    leaf.includes("qwen3") ||
    leaf.includes("deepseek-r1") ||
    leaf.includes("deepseek-v3") ||
    leaf.includes("thinking") ||
    leaf.includes("reasoner") ||
    leaf.includes("magistral")
  ) {
    return makeCapabilities(["off"], {
      mode: "toggle",
      canDisable: true,
      wireEffort: {},
    });
  }
  return null;
}

function xaiCaps(leaf: string): EffortCapabilities | null {
  if (leaf.includes("grok-3-mini")) {
    return makeCapabilities(["low", "high"], { mode: "effort" });
  }
  if (leaf.includes("grok-4") || leaf.includes("grok-3")) {
    return makeCapabilities(["low", "medium", "high"], { mode: "effort" });
  }
  return null;
}

function deepseekCaps(leaf: string): EffortCapabilities | null {
  if (leaf.includes("reasoner") || leaf.includes("deepseek-v4")) {
    // DeepSeek's API reasons by default and does not expose effort levels.
    return makeCapabilities([], { mode: "none", canDisable: false });
  }
  return null;
}

function openWeightCaps(
  leaf: string,
  providerId: string,
): EffortCapabilities | null {
  if (leaf.includes("gpt-oss")) {
    return makeCapabilities(["low", "medium", "high"], { mode: "effort" });
  }
  if (
    leaf.includes("qwen3") ||
    leaf.includes("deepseek-r1") ||
    leaf.includes("thinking") ||
    leaf.includes("reasoner") ||
    leaf.includes("magistral")
  ) {
    const wireEffort: Partial<Record<EffortLevel, string>> =
      providerId === "groq" ? { off: "none" } : {};
    return makeCapabilities(["off"], {
      mode: "toggle",
      canDisable: true,
      wireEffort,
    });
  }
  if (
    leaf.includes("kimi") ||
    leaf.includes("glm-4.5") ||
    leaf.includes("glm-4.6") ||
    leaf.includes("glm-5")
  ) {
    // These models reason by default on generic OpenAI-compatible endpoints.
    // Only providers with a known wire-level disable value get an "off" toggle.
    if (providerId === "groq") {
      return makeCapabilities(["off"], {
        mode: "toggle",
        canDisable: true,
        wireEffort: { off: "none" },
      });
    }
    return makeCapabilities([], { mode: "none", canDisable: false });
  }
  return null;
}

function genericEffortCaps(): EffortCapabilities {
  return makeCapabilities(
    ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    {
      mode: "effort",
      canDisable: true,
    },
  );
}

export interface EffortCapabilityOptions {
  providerId: string;
  protocol: ProviderProtocol | string;
  modelId: string;
  supportsReasoning: boolean;
}

export function resolveEffortCapabilities(
  options: EffortCapabilityOptions,
): EffortCapabilities {
  const { providerId, protocol, modelId, supportsReasoning } = options;
  if (!supportsReasoning) return unsupportedCapabilities();

  const leaf = modelLeaf(modelId);

  if (providerId === "openrouter") {
    return makeCapabilities(
      ["off", "minimal", "low", "medium", "high", "xhigh"],
      {
        mode: "effort",
        canDisable: true,
        wireEffort: {
          minimal: "minimal",
          low: "low",
          medium: "medium",
          high: "high",
          xhigh: "xhigh",
        },
      },
    );
  }

  if (protocol === "anthropic") {
    return anthropicCaps(leaf) ?? legacyAnthropicBudgetCaps();
  }
  if (protocol === "gemini") {
    return geminiCaps(leaf) ?? geminiBudgetFallbackCaps();
  }
  if (protocol === "ollama") {
    return (
      ollamaCaps(leaf) ??
      makeCapabilities(["off"], {
        mode: "toggle",
        canDisable: true,
        wireEffort: {},
      })
    );
  }

  if (providerId === "openai") {
    return openAiCaps(leaf) ?? genericEffortCaps();
  }
  if (providerId === "xai") {
    return xaiCaps(leaf) ?? genericEffortCaps();
  }
  if (providerId === "deepseek") {
    return deepseekCaps(leaf) ?? genericEffortCaps();
  }
  if (providerId === "groq" || providerId === "mistral") {
    return openWeightCaps(leaf, providerId) ?? genericEffortCaps();
  }
  return openAiCaps(leaf) ?? openWeightCaps(leaf, providerId) ?? genericEffortCaps();
}

/**
 * Returns the effort that will actually be used for a model. Unsupported
 * selections are clamped to the nearest supported thinking level (preferring
 * the lower one on ties), or "auto" when no thinking level is available.
 */
export function resolveEffectiveEffort(
  selected: EffortLevel,
  capabilities: EffortCapabilities,
): EffortLevel {
  if (!capabilities.supported) return "auto";
  if (capabilities.levels.includes(selected)) return selected;
  if (selected === "auto" || selected === "off") return "auto";

  const thinkingLevels = capabilities.levels.filter(
    (level) => level !== "auto" && level !== "off",
  );
  if (thinkingLevels.length === 0) return "auto";

  const targetRank = THINKING_RANK[selected];
  let best = thinkingLevels[0];
  let bestDistance = Math.abs(THINKING_RANK[best] - targetRank);
  for (const level of thinkingLevels.slice(1)) {
    const distance = Math.abs(THINKING_RANK[level] - targetRank);
    if (
      distance < bestDistance ||
      (distance === bestDistance &&
        THINKING_RANK[level] < THINKING_RANK[best])
    ) {
      best = level;
      bestDistance = distance;
    }
  }
  return best;
}
