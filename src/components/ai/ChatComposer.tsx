import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { List, useDynamicRowHeight, useListRef, type RowComponentProps } from "react-window";
import {
  ActionIcon,
  Button,
  Loader,
  NumberInput,
  Popover,
  Progress,
  Switch,
  TextInput,
  Textarea,
  Tooltip,
} from "@mantine/core";
import {
  IconArrowUp,
  IconBrain,
  IconChartBar,
  IconCheck,
  IconChevronDown,
  IconGauge,
  IconPlugConnected,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSearch,
  IconSparkles,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import {
  EffortLevel,
  GenerationSettings,
  getProviderDefinition,
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
  ProviderDefinition,
  providerRequiresKey,
} from "../../services/aiProviders";
import { resolveEffectiveEffort } from "../../services/effortCapabilities";
import {
  ContextUsage,
  dateKey,
  estimateCostUsd,
  formatTokenCount,
  formatUsd,
  splitUsageBucketKey,
  UsageInfo,
} from "../../services/aiUsage";
import {
  modelOverrideKey,
  ModelInfo,
  resolveModelInfo,
} from "../../services/modelCatalog";
import {
  listProviderModelDetails,
  ProviderModelEntry,
  toErrorMessage,
} from "../../services/providerService";
import { useAIStore } from "../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { ProviderIcon } from "./settings/ProviderIcon";
import { EffortLevelSelector } from "./EffortLevelSelector";
import { PermissionModePicker } from "./PermissionModePicker";
import type { PermissionMode } from "../../services/ai/permissionPolicy";
import {
  ComposerSuggestions,
  type ComposerSuggestion,
} from "./ComposerSuggestions";
import { ComposerAttachments } from "./ComposerAttachments";
import { useComposerSuggestions } from "./useComposerSuggestions";
import {
  commandExpectsArguments,
  expandPromptCommand,
  type SkillDefinition,
} from "../../services/ai/aiAssets";
import type { BuiltInCommandId } from "../../services/ai/builtInCommands";
import {
  findComposerTrigger,
  replaceTriggerRange,
} from "../../services/ai/composerTriggers";
import type {
  DatabaseSuggestion,
  DraftAttachment,
} from "../../services/ai/databaseMentions";
import styles from "./ChatPanel.module.css";

export interface ModelOptionGroup {
  group: string;
  items: { value: string; label: string }[];
}

type PickerTab = "models" | "effort" | "context" | "stats";

interface ChatComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  loading: boolean;
  modelValue: string;
  modelOptions: ModelOptionGroup[];
  onModelChange: (value: string | null) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  contextUsage?: ContextUsage;
  generation?: GenerationSettings;
  modelInfo?: ModelInfo;
  onGenerationChange?: (patch: Partial<GenerationSettings>) => void;
  onCompact?: () => void;
  canCompact?: boolean;
  compacting?: boolean;
  onOpenSettings?: (target?: "providers" | "usage") => void;
  pendingAttachments?: DraftAttachment[];
  attachmentsLoading?: boolean;
  onRemoveAttachment?: (key: string) => void;
  onSelectResource?: (suggestion: DatabaseSuggestion) => void;
  onAttachSkill?: (skill: SkillDefinition) => void;
  onRunBuiltInCommand?: (id: BuiltInCommandId) => void;
  modelPickerSignal?: number;
  permissionMode?: PermissionMode;
  onPermissionModeChange?: (mode: PermissionMode) => void;
}

interface PickerStoreState {
  provider: string;
  providerConfigs: ReturnType<typeof useAIStore.getState>["providerConfigs"];
  keyStatus: ReturnType<typeof useAIStore.getState>["keyStatus"];
  legacySecrets: ReturnType<typeof useAIStore.getState>["legacySecrets"];
  modelOverrides: ReturnType<typeof useAIStore.getState>["modelOverrides"];
  providerModels: ReturnType<typeof useAIStore.getState>["providerModels"];
  recentModels: ReturnType<typeof useAIStore.getState>["recentModels"];
  favoriteModels: string[];
  conversations: ReturnType<typeof useAIStore.getState>["conversations"];
  activeConversationId: string | null;
  usageDaily: ReturnType<typeof useAIStore.getState>["usageDaily"];
  toggleFavoriteModel: ReturnType<typeof useAIStore.getState>["toggleFavoriteModel"];
}

function cleanModelName(name: string): string {
  const separator = name.indexOf(": ");
  return (separator >= 0 ? name.slice(separator + 2) : name).trim();
}

function modelDisplayName(
  providerId: string,
  entry: ProviderModelEntry,
  mockLabel: string,
): string {
  if (entry.name?.trim()) return cleanModelName(entry.name);
  if (providerId === "mock") return mockLabel;
  return entry.id;
}

function resolveContextBadgeLabel(
  providerId: string,
  entry: ProviderModelEntry,
  modelOverrides: PickerStoreState["modelOverrides"],
): string | null {
  const direct = formatContextBadge(entry.contextWindow);
  if (direct) return direct;
  const info = resolveModelInfo(
    providerId,
    entry.id,
    modelOverrides[modelOverrideKey(providerId, entry.id)],
    entry,
  );
  return formatContextBadge(info.contextWindow);
}

function formatContextBadge(tokens?: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const value = tokens / 1_000_000;
    const rounded = Number.isInteger(value)
      ? String(value)
      : value.toFixed(1).replace(/\.0$/, "");
    return `${rounded}M`;
  }
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

interface ModelPickerRowProps {
  providerId: string;
  entry: ProviderModelEntry;
  isSelected: boolean;
  isFavorite: boolean;
  modelOverrides: PickerStoreState["modelOverrides"];
  onSelect: (providerId: string, modelId: string) => void;
  onToggleFavorite: (key: string) => void;
}

const ModelPickerRow: React.FC<ModelPickerRowProps> = React.memo(
  ({
    providerId,
    entry,
    isSelected,
    isFavorite,
    modelOverrides,
    onSelect,
    onToggleFavorite,
  }) => {
    const { t } = useTranslation();
    const favoriteKey = modelOverrideKey(providerId, entry.id);
    const displayName = modelDisplayName(providerId, entry, t("ai.provider.mock"));
    const contextBadge = resolveContextBadgeLabel(
      providerId,
      entry,
      modelOverrides,
    );

    return (
      <div
        className={`${styles.pickerModelItem} ${
          isSelected ? styles.pickerModelItemActive : ""
        }`}
      >
        <button
          type="button"
          className={styles.pickerModelMain}
          onClick={() => onSelect(providerId, entry.id)}
          aria-label={`${displayName}${contextBadge ? `, ${contextBadge}` : ""}${
            isSelected ? `, ${t("ai.picker.selected")}` : ""
          }`}
        >
          <span className={styles.pickerModelIcon} aria-hidden="true">
            <ProviderIcon providerId={providerId} size={13} />
          </span>
          <span className={styles.pickerModelName}>{displayName}</span>
          {contextBadge && (
            <span className={styles.pickerModelContext}>{contextBadge}</span>
          )}
          {isSelected && (
            <IconCheck
              size={13}
              className={styles.pickerModelCheck}
              aria-hidden="true"
            />
          )}
        </button>
        {providerId !== "mock" && (
          <button
            type="button"
            className={`${styles.pickerStarButton} ${
              isFavorite ? styles.pickerStarButtonActive : ""
            }`}
            onClick={() => onToggleFavorite(favoriteKey)}
            aria-label={
              isFavorite
                ? t("ai.picker.removeFavorite", { model: displayName })
                : t("ai.picker.addFavorite", { model: displayName })
            }
            aria-pressed={isFavorite}
          >
            {isFavorite ? (
              <IconStarFilled size={12} aria-hidden="true" />
            ) : (
              <IconStar size={12} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    );
  },
);
ModelPickerRow.displayName = "ModelPickerRow";

type PickerRow = React.ReactElement | { providerId: string; entry: ProviderModelEntry };

interface PickerRowsProps {
  rows: PickerRow[];
  activeProviderId: string;
  activeModelId: string;
  favoriteModels: string[];
  modelOverrides: PickerStoreState["modelOverrides"];
  onSelect: ModelPickerRowProps["onSelect"];
  onToggleFavorite: ModelPickerRowProps["onToggleFavorite"];
}

function PickerListRow({
  ariaAttributes, index, style, rows, activeProviderId, activeModelId,
  favoriteModels, modelOverrides, onSelect, onToggleFavorite,
}: RowComponentProps<PickerRowsProps>) {
  const row = rows[index];
  return (
    <div {...ariaAttributes} style={style} className={styles.pickerListRow}>
      {"entry" in row ? (
        <ModelPickerRow
          providerId={row.providerId}
          entry={row.entry}
          isSelected={row.providerId === activeProviderId && row.entry.id === activeModelId}
          isFavorite={favoriteModels.includes(modelOverrideKey(row.providerId, row.entry.id))}
          modelOverrides={modelOverrides}
          onSelect={onSelect}
          onToggleFavorite={onToggleFavorite}
        />
      ) : row}
    </div>
  );
}

interface ChatComposerPickerProps {
  opened: boolean;
  tab: PickerTab;
  onTabChange: (tab: PickerTab) => void;
  activeProviderId: string;
  activeModelId: string;
  selectedLabel: string;
  onModelChange: (value: string | null) => void;
  contextUsage?: ContextUsage;
  contextDanger: boolean;
  contextWarn: boolean;
  generation?: GenerationSettings;
  modelInfo?: ModelInfo;
  onGenerationChange?: (patch: Partial<GenerationSettings>) => void;
  onCompact?: () => void;
  canCompact: boolean;
  compacting: boolean;
  onOpenSettings?: (target?: "providers" | "usage") => void;
  onRequestClose: () => void;
}

const ChatComposerPicker: React.FC<ChatComposerPickerProps> = ({
  opened,
  tab,
  onTabChange,
  activeProviderId,
  activeModelId,
  selectedLabel,
  onModelChange,
  contextUsage,
  contextDanger,
  contextWarn,
  generation,
  modelInfo,
  onGenerationChange,
  onCompact,
  canCompact,
  compacting,
  onOpenSettings,
  onRequestClose,
}) => {
  const { t } = useTranslation();
  const {
    provider,
    providerConfigs,
    keyStatus,
    legacySecrets,
    modelOverrides,
    providerModels,
    recentModels,
    favoriteModels,
    conversations,
    activeConversationId,
    usageDaily,
    toggleFavoriteModel,
  } = useAIStore(
    useShallow((state): PickerStoreState => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      keyStatus: state.keyStatus,
      legacySecrets: state.legacySecrets,
      modelOverrides: state.modelOverrides,
      providerModels: state.providerModels,
      recentModels: state.recentModels,
      favoriteModels: state.favoriteModels,
      conversations: state.conversations,
      activeConversationId: state.activeConversationId,
      usageDaily: state.usageDaily,
      toggleFavoriteModel: state.toggleFavoriteModel,
    })),
  );

  const [modelQuery, setModelQuery] = useState("");
  const modelList = useListRef(null);
  // Provider errors can wrap to several lines.
  const rowHeight = useDynamicRowHeight({ defaultRowHeight: 32 });
  const [loadingProviders, setLoadingProviders] = useState<
    Record<string, boolean>
  >({});
  const [collapsedProviders, setCollapsedProviders] = useState<Set<string>>(
    () => new Set(),
  );
  const attemptedRefreshRef = useRef<Set<string>>(new Set());

  const toggleProviderCollapsed = useCallback((providerId: string) => {
    setCollapsedProviders((previous) => {
      const next = new Set(previous);
      if (next.has(providerId)) {
        next.delete(providerId);
      } else {
        next.add(providerId);
      }
      return next;
    });
  }, []);

  const effortCapabilities = modelInfo?.effortCapabilities;
  const effectiveEffort =
    generation && effortCapabilities
      ? resolveEffectiveEffort(generation.effort, effortCapabilities)
      : "auto";
  const effortActive = Boolean(
    effortCapabilities?.supported &&
      effectiveEffort !== "auto" &&
      effectiveEffort !== "off",
  );

  const isProviderConnected = (definition: ProviderDefinition): boolean => {
    if (definition.id === "mock") {
      return provider === "mock" || Boolean(providerConfigs.mock);
    }
    if (definition.id === "custom") {
      return Boolean(providerConfigs.custom?.baseUrl?.trim());
    }
    if (!providerConfigs[definition.id]) return false;
    // URL-only and optional-key providers (Ollama, LM Studio, vLLM) need no key.
    if (!providerRequiresKey(definition)) return true;
    const hasLegacyKey =
      (definition.id === "openai" && Boolean(legacySecrets?.openaiKey)) ||
      (definition.id === "gemini" && Boolean(legacySecrets?.geminiKey));
    return Boolean(keyStatus[definition.id]) || hasLegacyKey;
  };

  const refreshModels = async (providerId: string) => {
    setLoadingProviders((prev) => ({ ...prev, [providerId]: true }));
    try {
      const entries = await listProviderModelDetails(providerId);
      useAIStore.getState().setProviderModels(providerId, entries);
    } catch (error) {
      const existing =
        useAIStore.getState().providerModels[providerId]?.models ?? [];
      useAIStore
        .getState()
        .setProviderModels(providerId, existing, toErrorMessage(error));
    } finally {
      setLoadingProviders((prev) => ({ ...prev, [providerId]: false }));
    }
  };

  useEffect(() => {
    if (!opened) {
      attemptedRefreshRef.current.clear();
      return;
    }
    if (tab !== "models") return;
    const now = Date.now();
    for (const definition of PROVIDER_DEFINITIONS) {
      if (!isProviderConnected(definition)) continue;
      const cache = providerModels[definition.id];
      const stale = !cache || now - cache.fetchedAt > 10 * 60 * 1000;
      if (
        !stale ||
        loadingProviders[definition.id] ||
        attemptedRefreshRef.current.has(definition.id)
      ) {
        continue;
      }
      attemptedRefreshRef.current.add(definition.id);
      void refreshModels(definition.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    opened,
    tab,
    providerModels,
    providerConfigs,
    keyStatus,
    legacySecrets,
    provider,
    loadingProviders,
  ]);

  const handleSelectModel = useCallback(
    (providerId: string, modelId: string) => {
      onModelChange(`${providerId}:${modelId}`);
      onRequestClose();
    },
    [onModelChange, onRequestClose],
  );

  const modelEntriesFor = (
    definition: ProviderDefinition,
  ): ProviderModelEntry[] => {
    if (definition.id === "mock") {
      return [{ id: "", name: t("ai.provider.mock") }];
    }
    const cache = providerModels[definition.id];
    if (cache?.models.length) return cache.models;
    const ids = Array.from(
      new Set(
        [
          providerConfigs[definition.id]?.model ?? "",
          definition.defaultModel,
          ...definition.suggestedModels,
        ].filter((id) => Boolean(id)),
      ),
    );
    return ids.map((id) => ({ id }));
  };

  const normalizedQuery = modelQuery.trim().toLowerCase();

  // Reset the virtualized list when the search text changes.
  useEffect(() => {
    if (modelList.current?.element) modelList.current.element.scrollTop = 0;
  }, [normalizedQuery]);

  const recentEntries = useMemo(() => {
    if (tab !== "models" || normalizedQuery) return [];
    return recentModels
      .map((entry) => {
        const definition = getProviderDefinition(entry.providerId);
        if (!definition || !entry.modelId) return null;
        const cacheEntry = providerModels[entry.providerId]?.models.find(
          (model) => model.id === entry.modelId,
        );
        return {
          providerId: entry.providerId,
          modelId: entry.modelId,
          definition,
          model: cacheEntry ?? { id: entry.modelId },
        };
      })
      .filter(
        (
          entry,
        ): entry is {
          providerId: string;
          modelId: string;
          definition: ProviderDefinition;
          model: ProviderModelEntry;
        } => entry !== null,
      )
      .slice(0, 5);
  }, [recentModels, providerModels, normalizedQuery, tab]);

  const filteredGroups = useMemo(() => {
    if (tab !== "models") return [];
    const connectedDefinitions = PROVIDER_DEFINITIONS.filter(
      isProviderConnected,
    );
    const mockLabel = t("ai.provider.mock");
    return connectedDefinitions
      .map((definition) => {
        const entries = modelEntriesFor(definition);
        if (!normalizedQuery || definition.name.toLowerCase().includes(normalizedQuery)) {
          return { definition, entries };
        }
        return {
          definition,
          entries: entries.filter((entry) =>
            entry.id.toLowerCase().includes(normalizedQuery) ||
            modelDisplayName(definition.id, entry, mockLabel).toLowerCase().includes(normalizedQuery),
          ),
        };
      })
      .filter(({ definition, entries }) =>
        entries.length > 0 ||
        (!normalizedQuery && (loadingProviders[definition.id] || providerModels[definition.id]?.error)),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    provider,
    providerConfigs,
    keyStatus,
    legacySecrets,
    providerModels,
    modelOverrides,
    normalizedQuery,
    loadingProviders,
    t,
    tab,
  ]);

  const conversationStats = useMemo(() => {
    if (tab !== "stats" || !opened) return null;
    const conversation = conversations.find(
      (item) => item.id === activeConversationId,
    );
    const messages = conversation?.messages ?? [];
    let requests = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let reasoningTokens = 0;
    let cachedTokens = 0;
    let totalTokens = 0;
    let costUsd = 0;
    let totalLatencyMs = 0;
    let lastUsage: UsageInfo | undefined;

    for (const message of messages) {
      if (message.role !== "assistant" || !message.usage || message.isError) {
        continue;
      }
      requests += 1;
      lastUsage = message.usage;
      promptTokens += message.usage.promptTokens ?? 0;
      completionTokens += message.usage.completionTokens ?? 0;
      reasoningTokens += message.usage.reasoningTokens ?? 0;
      cachedTokens += message.usage.cachedTokens ?? 0;
      totalTokens +=
        message.usage.totalTokens ??
        (message.usage.promptTokens ?? 0) +
          (message.usage.completionTokens ?? 0);
      totalLatencyMs += message.usage.latencyMs ?? 0;
      const statProvider = message.providerId ?? provider;
      const statModel = message.modelId ?? activeModelId;
      const info = resolveModelInfo(
        statProvider,
        statModel,
        modelOverrides[modelOverrideKey(statProvider, statModel)],
      );
      costUsd += estimateCostUsd(info, message.usage) ?? 0;
    }

    const today = dateKey();
    let todayRequests = 0;
    let todayTokens = 0;
    let todayCostUsd = 0;
    for (const [key, aggregate] of Object.entries(usageDaily)) {
      if (splitUsageBucketKey(key).date !== today) continue;
      todayRequests += aggregate.requests;
      todayTokens += aggregate.totalTokens;
      todayCostUsd += aggregate.costUsd;
    }

    return {
      requests,
      promptTokens,
      completionTokens,
      reasoningTokens,
      cachedTokens,
      totalTokens,
      costUsd,
      avgLatencyMs: requests > 0 ? totalLatencyMs / requests : 0,
      lastUsage,
      todayRequests,
      todayTokens,
      todayCostUsd,
    };
  }, [
    tab,
    opened,
    conversations,
    activeConversationId,
    provider,
    activeModelId,
    modelOverrides,
    usageDaily,
  ]);

  const renderModelsTab = () => {
    const rows: PickerRow[] = [];
    if (recentEntries.length) {
      rows.push(<div className={styles.pickerSectionLabel}>{t("ai.picker.recent")}</div>);
      for (const { providerId, model } of recentEntries) {
        rows.push({ providerId, entry: model });
      }
    }
    for (const { definition, entries } of filteredGroups) {
      const { id } = definition;
      const cache = providerModels[id];
      const isLoading = Boolean(loadingProviders[id]);
      const providerName = getProviderDisplayName(definition, t, providerConfigs[id]);
      const isCollapsed = collapsedProviders.has(id);
      rows.push(
        <div className={styles.pickerGroupHeader}>
          <button
            type="button"
            className={styles.pickerGroupToggle}
            onClick={() => toggleProviderCollapsed(id)}
            aria-expanded={!isCollapsed}
          >
            <span className={styles.pickerGroupTitle}>
              <ProviderIcon providerId={id} size={13} />
              <span>{providerName}</span>
            </span>
            <span className={styles.pickerGroupCount}>{entries.length}</span>
            <IconChevronDown
              size={12}
              className={`${styles.pickerGroupChevron} ${
                isCollapsed ? styles.pickerGroupChevronCollapsed : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {id !== "mock" && (
            <button
              type="button"
              className={styles.pickerRefreshButton}
              disabled={isLoading}
              onClick={() => void refreshModels(id)}
              aria-label={t("ai.picker.refreshModels", { provider: providerName })}
              title={t("ai.picker.refreshModels", { provider: providerName })}
            >
              {isLoading ? <Loader size={10} /> : <IconRefresh size={11} aria-hidden="true" />}
            </button>
          )}
        </div>,
      );
      if (isCollapsed) continue;
      if (isLoading && !entries.length) {
        rows.push(<div className={styles.pickerStatus}>{t("ai.picker.loadingModels")}</div>);
      }
      if (cache?.error && !isLoading) {
        rows.push(
          <div className={styles.pickerStatusError}>
            {t("ai.picker.modelsError", { message: cache.error })}
          </div>,
        );
      }
      for (const entry of entries) rows.push({ providerId: id, entry });
    }

    return <>
      <div className={styles.pickerSearchRow}>
        <TextInput
          className={styles.pickerSearch}
          size="xs"
          radius="md"
          leftSection={<IconSearch size={13} aria-hidden="true" />}
          placeholder={t("ai.picker.searchModels")}
          aria-label={t("ai.picker.searchModels")}
          value={modelQuery}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setModelQuery(value);
            if (value.trim() && collapsedProviders.size > 0) {
              setCollapsedProviders(new Set());
            }
          }}
        />
        <button
          type="button"
          className={styles.pickerAddProvider}
          onClick={() => {
            onRequestClose();
            onOpenSettings?.("providers");
          }}
        >
          <IconPlus size={12} aria-hidden="true" />
          <span>{t("ai.picker.addProvider")}</span>
        </button>
      </div>

      {rows.length ? (
        <List
          listRef={modelList}
          className={styles.pickerList}
          defaultHeight={390}
          rowCount={rows.length}
          rowHeight={rowHeight}
          rowComponent={PickerListRow}
          rowProps={{
            rows, activeProviderId, activeModelId, favoriteModels, modelOverrides,
            onSelect: handleSelectModel,
            onToggleFavorite: toggleFavoriteModel,
          }}
          overscanCount={4}
        />
      ) : (
        <div className={styles.pickerEmpty}>
          {normalizedQuery ? t("ai.picker.noModels") : t("ai.picker.noConnectedProviders")}
        </div>
      )}
    </>;
  };

  const renderEffortTab = () => {
    if (!generation || !modelInfo || !onGenerationChange) {
      return (
        <div className={styles.pickerBody}>
          <div className={styles.pickerEmpty}>
            {t("ai.picker.effortUnavailable")}
          </div>
        </div>
      );
    }
    const capabilities = modelInfo.effortCapabilities;
    const effective = resolveEffectiveEffort(
      generation.effort,
      capabilities,
    );
    const thinkingActive =
      capabilities.supported && effective !== "auto" && effective !== "off";
    const overrideKey = modelOverrideKey(activeProviderId, activeModelId);
    const enableReasoning = () => {
      const existing = modelOverrides[overrideKey] ?? {};
      useAIStore.getState().setModelOverride(overrideKey, {
        ...existing,
        supportsReasoning: true,
      });
    };

    return (
      <div className={styles.pickerBody}>
        <div className={styles.pickerPaneTitle}>
          {t("ai.generation.title")}
        </div>
        <div className={styles.pickerHint}>
          {activeModelId || selectedLabel}
          <span className={styles.pickerModelContext}>
            {resolveContextBadgeLabel(
              activeProviderId,
              { id: activeModelId },
              modelOverrides,
            ) ?? ""}
          </span>
        </div>

        <div className={styles.pickerField}>
          <span className={styles.popoverLabel}>
            {t("ai.generation.effort")}
          </span>
          {capabilities.supported ? (
            <>
              <EffortLevelSelector
                levels={capabilities.levels}
                value={effective}
                onChange={(value) =>
                  onGenerationChange({ effort: value as EffortLevel })
                }
                ariaLabel={t("ai.generation.effort")}
              />
              <span className={styles.popoverHint}>
                {t("ai.settings.modelBehavior.effortHint")}
              </span>
            </>
          ) : (
            <>
              <span className={styles.popoverHint}>
                {t("ai.generation.unsupportedEffort")}
              </span>
              {activeModelId.trim() && (
                <Button
                  size="xs"
                  variant="light"
                  fullWidth
                  onClick={enableReasoning}
                >
                  {t("ai.generation.enableReasoning")}
                </Button>
              )}
            </>
          )}
        </div>

        {capabilities.supportsThinkingBudget &&
          capabilities.supported &&
          thinkingActive && (
            <NumberInput
              size="xs"
              label={t("ai.generation.thinkingBudget")}
              placeholder="4096"
              min={Math.max(1024, capabilities.minThinkingBudget)}
              step={1024}
              value={generation.thinkingBudget ?? ""}
              onChange={(value) =>
                onGenerationChange({
                  thinkingBudget:
                    typeof value === "number" && value > 0 ? value : undefined,
                })
              }
            />
          )}

        <NumberInput
          size="xs"
          label={t("ai.generation.maxOutputTokens")}
          placeholder={t("ai.generation.autoPlaceholder")}
          min={64}
          step={256}
          value={generation.maxOutputTokens ?? ""}
          onChange={(value) =>
            onGenerationChange({
              maxOutputTokens:
                typeof value === "number" && value > 0 ? value : undefined,
            })
          }
        />

        <Switch
          size="xs"
          label={t("ai.generation.showReasoning")}
          checked={generation.showReasoning}
          onChange={(event) =>
            onGenerationChange({
              showReasoning: event.currentTarget.checked,
            })
          }
        />
      </div>
    );
  };

  const renderContextTab = () => {
    if (!contextUsage) {
      return (
        <div className={styles.pickerBody}>
          <div className={styles.pickerEmpty}>
            {t("ai.picker.contextUnavailable")}
          </div>
        </div>
      );
    }
    return (
      <div className={styles.pickerBody}>
        <div className={styles.pickerPaneTitle}>{t("ai.context.title")}</div>

        {contextUsage.percent !== undefined && (
          <Progress
            value={contextUsage.percent}
            size="sm"
            radius="xl"
            color={contextDanger ? "red" : contextWarn ? "yellow" : "blue"}
            aria-label={t("ai.context.used")}
          />
        )}

        <div className={styles.popoverRows}>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>
              {t("ai.context.used")}
            </span>
            <span className={styles.popoverValue}>
              {contextUsage.estimated ? "~" : ""}
              {formatTokenCount(contextUsage.usedTokens)}
            </span>
          </div>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>
              {t("ai.context.reserved")}
            </span>
            <span className={styles.popoverValue}>
              {formatTokenCount(contextUsage.reservedTokens)}
            </span>
          </div>
          {contextUsage.limitTokens !== undefined && (
            <>
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.context.limit")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(contextUsage.limitTokens)}
                </span>
              </div>
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.context.remaining")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(contextUsage.remainingTokens ?? 0)}
                </span>
              </div>
            </>
          )}
        </div>

        {contextUsage.overLimit && (
          <div className={styles.popoverWarning}>
            {t("ai.context.overLimit")}
          </div>
        )}
        {contextWarn && !contextUsage.overLimit && (
          <div className={styles.popoverWarning}>
            {t("ai.context.nearLimit")}
          </div>
        )}
        <div className={styles.popoverHint}>
          {contextUsage.limitTokens === undefined
            ? t("ai.context.unknownLimit")
            : t("ai.context.estimateHint")}
        </div>
        {onCompact && (
          <Button
            size="xs"
            variant="light"
            fullWidth
            mt="sm"
            leftSection={<IconSparkles size={13} />}
            loading={compacting}
            disabled={!canCompact}
            onClick={onCompact}
          >
            {t("ai.context.compactNow")}
          </Button>
        )}
      </div>
    );
  };

  const renderStatsTab = () => {
    if (!conversationStats) return null;
    return (
      <div className={styles.pickerBody}>
        <div className={styles.pickerPaneTitle}>{t("ai.picker.statsTitle")}</div>
        <div className={styles.pickerSectionLabel}>
          {t("ai.picker.thisConversation")}
        </div>
        <div className={styles.pickerStatGrid}>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>{t("ai.settings.usage.requests")}</span>
            <span className={styles.pickerStatValue}>
              {conversationStats.requests}
            </span>
          </div>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>{t("ai.settings.usage.totalTokens")}</span>
            <span className={styles.pickerStatValue}>
              {formatTokenCount(conversationStats.totalTokens)}
            </span>
          </div>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.estimatedCost")}
            </span>
            <span className={styles.pickerStatValue}>
              {conversationStats.costUsd > 0
                ? `~${formatUsd(conversationStats.costUsd)}`
                : "—"}
            </span>
          </div>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>{t("ai.settings.usage.avgLatency")}</span>
            <span className={styles.pickerStatValue}>
              {conversationStats.requests > 0
                ? `${(conversationStats.avgLatencyMs / 1000).toFixed(1)}s`
                : "—"}
            </span>
          </div>
        </div>

        {conversationStats.lastUsage && (
          <div className={styles.pickerUsageDetail}>
            <div className={styles.pickerSectionLabel}>
              {t("ai.picker.lastResponse")}
            </div>
            <div className={styles.popoverRow}>
              <span className={styles.popoverLabel}>{t("ai.usage.in")}</span>
              <span className={styles.popoverValue}>
                {formatTokenCount(conversationStats.lastUsage.promptTokens ?? 0)}
              </span>
            </div>
            <div className={styles.popoverRow}>
              <span className={styles.popoverLabel}>{t("ai.usage.out")}</span>
              <span className={styles.popoverValue}>
                {formatTokenCount(
                  conversationStats.lastUsage.completionTokens ?? 0,
                )}
              </span>
            </div>
            {(conversationStats.lastUsage.reasoningTokens ?? 0) > 0 && (
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.usage.thinking")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(
                    conversationStats.lastUsage.reasoningTokens ?? 0,
                  )}
                </span>
              </div>
            )}
            {(conversationStats.lastUsage.cachedTokens ?? 0) > 0 && (
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.usage.cached")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(
                    conversationStats.lastUsage.cachedTokens ?? 0,
                  )}
                </span>
              </div>
            )}
          </div>
        )}

        <div className={styles.pickerSectionLabel}>{t("ai.picker.today")}</div>
        <div className={styles.pickerStatGrid}>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>{t("ai.settings.usage.requests")}</span>
            <span className={styles.pickerStatValue}>
              {conversationStats.todayRequests}
            </span>
          </div>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>{t("ai.settings.usage.totalTokens")}</span>
            <span className={styles.pickerStatValue}>
              {formatTokenCount(conversationStats.todayTokens)}
            </span>
          </div>
          <div className={styles.pickerStatCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.estimatedCost")}
            </span>
            <span className={styles.pickerStatValue}>
              {conversationStats.todayCostUsd > 0
                ? `~${formatUsd(conversationStats.todayCostUsd)}`
                : "—"}
            </span>
          </div>
        </div>

        <Button
          size="xs"
          variant="light"
          fullWidth
          mt="sm"
          leftSection={<IconChartBar size={13} />}
          onClick={() => {
            onRequestClose();
            onOpenSettings?.("usage");
          }}
        >
          {t("ai.picker.openStats")}
        </Button>
        <div className={styles.popoverHint}>{t("ai.settings.usage.costHint")}</div>
      </div>
    );
  };

  return (
    <div className={styles.picker}>
      <div
        className={styles.pickerRail}
        role="tablist"
        aria-orientation="vertical"
        aria-label={t("ai.picker.tabsLabel")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "models"}
          aria-label={t("ai.picker.tabs.models")}
          title={t("ai.picker.tabs.models")}
          className={`${styles.pickerRailButton} ${
            tab === "models" ? styles.pickerRailButtonActive : ""
          }`}
          onClick={() => onTabChange("models")}
        >
          <IconRobot size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "effort"}
          aria-label={t("ai.picker.tabs.effort")}
          title={
            effortCapabilities?.supported
              ? `${t("ai.picker.tabs.effort")} · ${t(
                  `ai.effort.${effectiveEffort}`,
                )}`
              : t("ai.picker.tabs.effort")
          }
          className={`${styles.pickerRailButton} ${
            tab === "effort" ? styles.pickerRailButtonActive : ""
          } ${effortActive ? styles.pickerRailButtonOn : ""}`}
          data-effort-active={effortActive ? "true" : "false"}
          onClick={() => onTabChange("effort")}
        >
          <IconBrain size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "context"}
          aria-label={t("ai.picker.tabs.context")}
          title={t("ai.picker.tabs.context")}
          className={`${styles.pickerRailButton} ${
            tab === "context" ? styles.pickerRailButtonActive : ""
          }`}
          onClick={() => onTabChange("context")}
        >
          <IconGauge size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "stats"}
          aria-label={t("ai.picker.tabs.stats")}
          title={t("ai.picker.tabs.stats")}
          className={`${styles.pickerRailButton} ${
            tab === "stats" ? styles.pickerRailButtonActive : ""
          }`}
          onClick={() => onTabChange("stats")}
        >
          <IconChartBar size={15} aria-hidden="true" />
        </button>
        <div className={styles.pickerRailSpacer} />
        <button
          type="button"
          className={styles.pickerRailButton}
          aria-label={t("ai.picker.tabs.providers")}
          title={t("ai.picker.tabs.providers")}
          onClick={() => {
            onRequestClose();
            onOpenSettings?.("providers");
          }}
        >
          <IconPlugConnected size={15} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.pickerMain} role="tabpanel">
        {tab === "models" && renderModelsTab()}
        {tab === "effort" && renderEffortTab()}
        {tab === "context" && renderContextTab()}
        {tab === "stats" && renderStatsTab()}
        <div className={styles.pickerFooter}>{t("ai.picker.footer")}</div>
      </div>
    </div>
  );
};
ChatComposerPicker.displayName = "ChatComposerPicker";

export const ChatComposer: React.FC<ChatComposerProps> = ({
  input,
  onInputChange,
  onSend,
  onStop,
  loading,
  modelValue,
  modelOptions,
  onModelChange,
  textareaRef,
  contextUsage,
  generation,
  modelInfo,
  onGenerationChange,
  onCompact,
  canCompact = false,
  compacting = false,
  onOpenSettings,
  pendingAttachments,
  attachmentsLoading = false,
  onRemoveAttachment,
  onSelectResource,
  onAttachSkill,
  onRunBuiltInCommand,
  modelPickerSignal,
  permissionMode,
  onPermissionModeChange,
}) => {
  const { t } = useTranslation();
  const { provider, providerConfigs, providerModels } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      providerModels: state.providerModels,
    })),
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>("models");
  const [caret, setCaret] = useState(input.length);
  const [dismissedTriggerKey, setDismissedTriggerKey] = useState<string | null>(
    null,
  );
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [pendingCaret, setPendingCaret] = useState<number | null>(null);

  useEffect(() => {
    if (modelPickerSignal && modelPickerSignal > 0) {
      setPickerTab("models");
      setPickerOpen(true);
    }
  }, [modelPickerSignal]);

  const trigger = useMemo(
    () => findComposerTrigger(input, caret),
    [input, caret],
  );
  const triggerKey = trigger
    ? `${trigger.type}:${trigger.start}:${trigger.query}`
    : null;
  const suggestionsOpen = Boolean(trigger) && dismissedTriggerKey !== triggerKey;

  useEffect(() => {
    if (dismissedTriggerKey && dismissedTriggerKey !== triggerKey) {
      setDismissedTriggerKey(null);
    }
  }, [dismissedTriggerKey, triggerKey]);

  useEffect(() => {
    setActiveSuggestionIndex(0);
  }, [triggerKey]);

  useEffect(() => {
    setCaret((current) => Math.min(current, input.length));
  }, [input.length]);

  useEffect(() => {
    if (pendingCaret === null) return;
    const element = textareaRef?.current;
    const position = Math.min(pendingCaret, input.length);
    if (element) {
      element.focus();
      try {
        element.setSelectionRange(position, position);
      } catch {
        // Ignore selection errors in non-text contexts.
      }
    }
    setCaret(position);
    setPendingCaret(null);
  }, [pendingCaret, input.length, textareaRef]);

  const attachedResourceIds = useMemo(
    () =>
      (pendingAttachments ?? []).flatMap((draft) =>
        draft.attachment?.kind === "resource"
          ? [draft.attachment.resourceId]
          : [],
      ),
    [pendingAttachments],
  );
  const attachedSkillIds = useMemo(
    () =>
      (pendingAttachments ?? []).flatMap((draft) =>
        draft.attachment?.kind === "skill" ? [draft.attachment.id] : [],
      ),
    [pendingAttachments],
  );

  const {
    groups: suggestionGroups,
    loading: suggestionsLoading,
    emptyLabel: suggestionsEmptyLabel,
  } = useComposerSuggestions({
    trigger: suggestionsOpen ? trigger : null,
    attachedResourceIds,
    attachedSkillIds,
  });

  const suggestionItems = useMemo<ComposerSuggestion[]>(
    () => suggestionGroups.flatMap((group) => group.items),
    [suggestionGroups],
  );
  const safeActiveSuggestionIndex =
    suggestionItems.length === 0
      ? 0
      : Math.min(activeSuggestionIndex, suggestionItems.length - 1);

  const handleSelectSuggestion = useCallback(
    (item: ComposerSuggestion) => {
      if (!trigger) return;
      if (trigger.type === "mention") {
        if (!item.resource) return;
        const next = replaceTriggerRange(input, trigger, "");
        onInputChange(next.text);
        setPendingCaret(next.caret);
        setDismissedTriggerKey(null);
        onSelectResource?.(item.resource);
        return;
      }
      if (item.type === "builtin" && item.builtinId) {
        const next = replaceTriggerRange(input, trigger, "");
        onInputChange(next.text);
        setPendingCaret(next.caret);
        setDismissedTriggerKey(null);
        onRunBuiltInCommand?.(item.builtinId);
        return;
      }
      if (item.type === "command" && item.command) {
        const replacement = commandExpectsArguments(item.command)
          ? `/${item.command.id} `
          : expandPromptCommand(item.command, "");
        const next = replaceTriggerRange(input, trigger, replacement);
        onInputChange(next.text);
        setPendingCaret(next.caret);
        setDismissedTriggerKey(null);
        return;
      }
      if (item.type === "skill" && item.skill) {
        const next = replaceTriggerRange(input, trigger, "");
        onInputChange(next.text);
        setPendingCaret(next.caret);
        setDismissedTriggerKey(null);
        onAttachSkill?.(item.skill);
      }
    },
    [
      trigger,
      input,
      onInputChange,
      onSelectResource,
      onRunBuiltInCommand,
      onAttachSkill,
    ],
  );

  const handleTextareaKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.nativeEvent.isComposing) return;
    if (suggestionsOpen && trigger) {
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissedTriggerKey(triggerKey);
        return;
      }
      if (suggestionItems.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setActiveSuggestionIndex(
            (safeActiveSuggestionIndex + 1) % suggestionItems.length,
          );
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setActiveSuggestionIndex(
            (safeActiveSuggestionIndex - 1 + suggestionItems.length) %
              suggestionItems.length,
          );
          return;
        }
        if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
          event.preventDefault();
          handleSelectSuggestion(suggestionItems[safeActiveSuggestionIndex]);
          return;
        }
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSend();
    }
  };

  const canSend =
    Boolean(input.trim()) && !loading && !attachmentsLoading;
  const contextDanger = Boolean(
    (contextUsage?.percent ?? 0) >= 90 || contextUsage?.overLimit,
  );
  const contextWarn =
    !contextDanger && (contextUsage?.percent ?? 0) >= 75;

  const contextLabel = contextUsage
    ? contextUsage.limitTokens !== undefined
      ? `${formatTokenCount(contextUsage.usedTokens)} / ${formatTokenCount(
          contextUsage.limitTokens,
        )}`
      : `${contextUsage.estimated ? "~" : ""}${formatTokenCount(
          contextUsage.usedTokens,
        )}`
    : "";

  const separator = modelValue.indexOf(":");
  const activeProviderId =
    separator >= 0 ? modelValue.slice(0, separator) : provider;
  const activeModelId =
    separator >= 0 ? modelValue.slice(separator + 1) : modelValue;

  const selectedLabel = useMemo(() => {
    const cachedActiveModel = providerModels[activeProviderId]?.models.find(
      (entry) => entry.id === activeModelId,
    );
    const cachedName = cachedActiveModel?.name
      ? cleanModelName(cachedActiveModel.name)
      : "";
    if (cachedName) return cachedName;
    const optionLabel = modelOptions
      .flatMap((group) => group.items)
      .find((item) => item.value === modelValue)?.label;
    if (optionLabel) return optionLabel;
    if (activeModelId) return activeModelId;
    const definition = getProviderDefinition(activeProviderId);
    return definition
      ? getProviderDisplayName(
          definition,
          t,
          providerConfigs[activeProviderId],
        )
      : activeProviderId;
  }, [
    activeProviderId,
    activeModelId,
    modelValue,
    providerModels,
    modelOptions,
    providerConfigs,
    t,
  ]);

  const effortCapabilities = modelInfo?.effortCapabilities;
  const effectiveEffort =
    generation && effortCapabilities
      ? resolveEffectiveEffort(generation.effort, effortCapabilities)
      : "auto";
  const effortLabel = t(`ai.effort.${effectiveEffort}`);
  const effortActive =
    Boolean(effortCapabilities?.supported) &&
    effectiveEffort !== "auto" &&
    effectiveEffort !== "off";

  const handleClosePicker = useCallback(() => {
    setPickerOpen(false);
  }, []);

  const togglePickerTab = useCallback(
    (targetTab: PickerTab) => {
      if (pickerOpen && pickerTab === targetTab) {
        setPickerOpen(false);
        return;
      }
      setPickerTab(targetTab);
      setPickerOpen(true);
    },
    [pickerOpen, pickerTab],
  );

  return (
    <div className={styles.composer}>
      <ComposerSuggestions
        id="composer-suggestions"
        open={suggestionsOpen}
        groups={suggestionGroups}
        activeIndex={safeActiveSuggestionIndex}
        loading={suggestionsLoading}
        emptyLabel={suggestionsEmptyLabel}
        onHover={setActiveSuggestionIndex}
        onSelect={handleSelectSuggestion}
      />
      <div className={styles.composerBox}>
        {pendingAttachments && pendingAttachments.length > 0 && (
          <ComposerAttachments
            attachments={pendingAttachments}
            onRemove={(key) => onRemoveAttachment?.(key)}
          />
        )}
        <Textarea
          ref={textareaRef}
          classNames={{ input: styles.textarea }}
          variant="unstyled"
          placeholder={t("ai.inputPlaceholder")}
          aria-label={t("ai.inputPlaceholder")}
          aria-expanded={suggestionsOpen}
          aria-controls={suggestionsOpen ? "composer-suggestions" : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            suggestionsOpen && suggestionItems.length > 0
              ? `composer-suggestions-option-${safeActiveSuggestionIndex}`
              : undefined
          }
          value={input}
          onBlur={() => {
            if (suggestionsOpen && triggerKey) {
              setDismissedTriggerKey(triggerKey);
            }
          }}
          onChange={(e) => {
            const element = e.currentTarget;
            setCaret(element.selectionStart ?? element.value.length);
            onInputChange(element.value);
          }}
          onSelect={(e) =>
            setCaret(
              e.currentTarget.selectionStart ?? e.currentTarget.value.length,
            )
          }
          onClick={(e) =>
            setCaret(
              e.currentTarget.selectionStart ?? e.currentTarget.value.length,
            )
          }
          onKeyUp={(e) => {
            if (
              !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(
                e.key,
              )
            ) {
              setCaret(
                e.currentTarget.selectionStart ?? e.currentTarget.value.length,
              );
            }
          }}
          onKeyDown={handleTextareaKeyDown}
          autosize
          minRows={1}
          maxRows={8}
          size="sm"
        />
        <div className={styles.composerToolbar}>
          <Popover
            opened={pickerOpen}
            onChange={setPickerOpen}
            position="top-start"
            shadow="md"
            radius="md"
            withinPortal
            offset={8}
          >
            <Popover.Target>
              <div
                className={styles.pickerTargets}
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  className={styles.modelPickerButton}
                  onClick={() => togglePickerTab("models")}
                  aria-label={t("ai.picker.openModels", {
                    model: selectedLabel,
                  })}
                  aria-expanded={pickerOpen && pickerTab === "models"}
                >
                  <span className={styles.modelPickerIcon} aria-hidden="true">
                    <ProviderIcon providerId={activeProviderId} size={13} />
                  </span>
                  <span className={styles.modelPickerLabel}>
                    {selectedLabel}
                  </span>
                  <IconChevronDown
                    size={13}
                    className={styles.modelPickerChevron}
                    aria-hidden="true"
                  />
                </button>

                <Tooltip label={`${t("ai.generation.effort")}: ${effortLabel}`}>
                  <button
                    type="button"
                    className={`${styles.contextButton} ${
                      styles.effortChip
                    } ${effortActive ? styles.effortChipActive : ""}`}
                    aria-label={`${t("ai.generation.effort")}: ${effortLabel}`}
                    aria-expanded={pickerOpen && pickerTab === "effort"}
                    onClick={() => togglePickerTab("effort")}
                  >
                    <IconBrain size={12} aria-hidden="true" />
                    <span>{effortLabel}</span>
                  </button>
                </Tooltip>

                {contextUsage && (
                  <button
                    type="button"
                    className={`${styles.contextButton} ${
                      contextDanger
                        ? styles.contextButtonDanger
                        : contextWarn
                          ? styles.contextButtonWarn
                          : ""
                    }`}
                    aria-label={`${t("ai.context.title")}: ${contextLabel}`}
                    aria-expanded={pickerOpen && pickerTab === "context"}
                    onClick={() => togglePickerTab("context")}
                  >
                    <IconGauge size={12} aria-hidden="true" />
                    <span>{contextLabel}</span>
                  </button>
                )}
              </div>
            </Popover.Target>

            <Popover.Dropdown
              className={styles.pickerDropdown}
              p={0}
              w={370}
              maw="calc(100vw - 24px)"
            >
              <ChatComposerPicker
                opened={pickerOpen}
                tab={pickerTab}
                onTabChange={setPickerTab}
                activeProviderId={activeProviderId}
                activeModelId={activeModelId}
                selectedLabel={selectedLabel}
                onModelChange={onModelChange}
                contextUsage={contextUsage}
                contextDanger={contextDanger}
                contextWarn={contextWarn}
                generation={generation}
                modelInfo={modelInfo}
                onGenerationChange={onGenerationChange}
                onCompact={onCompact}
                canCompact={canCompact}
                compacting={compacting}
                onOpenSettings={onOpenSettings}
                onRequestClose={handleClosePicker}
              />
            </Popover.Dropdown>
          </Popover>

          {permissionMode && onPermissionModeChange && (
            <PermissionModePicker
              mode={permissionMode}
              onChange={onPermissionModeChange}
            />
          )}

          <span className={styles.composerHint}>{t("ai.sendHint")}</span>
          {(() => {
            const stopMode = Boolean(onStop) && loading;
            const actionLabel = stopMode ? t("ai.stopRun") : t("ai.send");
            return (
              <Tooltip label={actionLabel}>
                <ActionIcon
                  className={`${styles.sendButton}`}
                  variant="filled"
                  radius="xl"
                  size="md"
                  onClick={stopMode ? onStop : onSend}
                  disabled={stopMode ? false : !canSend}
                  aria-label={actionLabel}
                  aria-busy={loading && !stopMode}
                >
                  {stopMode ? (
                    <IconPlayerStop size={16} />
                  ) : loading ? (
                    <Loader size={14} color="var(--app-text-on-accent)" />
                  ) : (
                    <IconArrowUp size={16} />
                  )}
                </ActionIcon>
              </Tooltip>
            );
          })()}
        </div>
      </div>
      {permissionMode === "plan" && (
        <div
          className={`${styles.permissionNotice} ${styles.permissionNoticePlan}`}
          role="status"
        >
          {t("ai.permission.notice.plan")}
        </div>
      )}
      {permissionMode === "full" && (
        <div
          className={`${styles.permissionNotice} ${styles.permissionNoticeFull}`}
          role="status"
        >
          {t("ai.permission.notice.full")}
        </div>
      )}
      <div className={styles.disclaimer}>{t("ai.disclaimer")}</div>
    </div>
  );
};
