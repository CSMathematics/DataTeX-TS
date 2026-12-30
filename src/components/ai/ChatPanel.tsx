import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollArea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconSparkles,
} from "@tabler/icons-react";
import { stopCurrentAgentRun } from "../../services/aiService";
import {
  resumeConversationRun,
  startConversationRun,
} from "../../services/ai/agentRunManager";
import {
  getProviderDefinition,
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
} from "../../services/aiProviders";
import {
  Message,
  MessageAttachment,
  useAIStore,
} from "../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { useAIAssetsStore } from "../../stores/aiAssetsStore";
import {
  collectConversationApprovals,
  useAIApprovalStore,
} from "../../stores/aiApprovalStore";
import type { SkillDefinition } from "../../services/ai/aiAssets";
import type { BuiltInCommandId } from "../../services/ai/builtInCommands";
import {
  normalizePermissionMode,
  type PermissionMode,
} from "../../services/ai/permissionPolicy";
import { resolveSlashInput } from "../../services/ai/composerTriggers";
import {
  buildModelContent,
  buildResourceAttachment,
  buildSkillAttachment,
  estimateAttachmentsTokens,
  MAX_RESOURCE_ATTACHMENTS,
  MAX_SKILL_ATTACHMENTS,
  readDatabaseResourceText,
  type DatabaseSuggestion,
  type DraftAttachment,
} from "../../services/ai/databaseMentions";
import {
  computeContextUsage,
  ContextUsage,
  estimateTokens,
} from "../../services/aiUsage";
import {
  modelOverrideKey,
  resolveModelInfo,
} from "../../services/modelCatalog";
import { toErrorMessage } from "../../services/providerService";
import {
  splitMessagesForCompaction,
  summarizeConversationForCompaction,
} from "../../services/conversationCompaction";
import { MessageItem } from "./MessageItem";
import { ConversationSummary } from "./ConversationSummary";
import { WorkLog, WorkLogEntry } from "./WorkLog";
import { ChatComposer, ModelOptionGroup } from "./ChatComposer";
import {
  ToolApprovalCard,
  ToolApprovalResolvedRow,
} from "./ToolApprovalCard";
import styles from "./ChatPanel.module.css";

interface ChatPanelProps {
  onInsertCode: (code: string) => void;
  onOpenSettings?: (target?: "providers" | "usage") => void;
  onRequestClear?: () => void;
}

const SUGGESTION_KEYS = [
  "ai.suggestion1",
  "ai.suggestion2",
  "ai.suggestion3",
] as const;

const SUMMARY_HISTORY_PREFIX =
  "Summary of earlier conversation (older messages were compacted):";

const EMPTY_MESSAGES = [] as Message[];
const EMPTY_THOUGHTS = [] as WorkLogEntry[];
const HISTORY_PAGE_SIZE = 16;

function contentWithToolHistory(message: Message): string {
  const baseContent = buildModelContent(message);
  if (message.role !== "assistant" || !message.toolCalls?.length) {
    return baseContent;
  }
  const traceLines = message.toolCalls
    .map((trace) => {
      const result = (trace.resultPreview ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 800);
      return `- ${trace.name} [${trace.status}]${result ? `: ${result}` : ""}`;
    })
    .join("\n")
    .slice(0, 3000);
  if (!traceLines) return baseContent;
  return `${baseContent}\n\n[Tool executions from this turn]\n${traceLines}`;
}

function applyDraftToContextUsage(
  base: ContextUsage,
  draftInput: string,
  draftAttachmentTokens = 0,
): ContextUsage {
  const trimmedDraft = draftInput.trim();
  if (!trimmedDraft && draftAttachmentTokens <= 0) return base;
  const draftTokens =
    (trimmedDraft ? estimateTokens(draftInput) + 4 : 0) +
    Math.max(0, draftAttachmentTokens);
  const usedTokens = base.usedTokens + draftTokens;
  const limitTokens = base.limitTokens;
  const reservedTokens = base.reservedTokens;
  const remainingTokens =
    limitTokens !== undefined
      ? Math.max(0, limitTokens - usedTokens - reservedTokens)
      : undefined;
  const percent =
    limitTokens && limitTokens > 0
      ? Math.min(100, (usedTokens / limitTokens) * 100)
      : undefined;
  return {
    usedTokens,
    limitTokens,
    reservedTokens,
    remainingTokens,
    percent,
    estimated: true,
    overLimit:
      limitTokens !== undefined && usedTokens + reservedTokens > limitTokens,
  };
}

function usedResourceChars(drafts: DraftAttachment[]): number {
  return drafts.reduce((total, draft) => {
    if (draft.status !== "ready" || draft.attachment?.kind !== "resource") {
      return total;
    }
    return total + draft.attachment.content.length;
  }, 0);
}

function usedSkillChars(drafts: DraftAttachment[]): number {
  return drafts.reduce((total, draft) => {
    if (draft.attachment?.kind !== "skill") return total;
    return total + draft.attachment.body.length;
  }, 0);
}

const ChatPanelComponent: React.FC<ChatPanelProps> = ({
  onInsertCode,
  onOpenSettings,
  onRequestClear,
}) => {
  const { t } = useTranslation();
  const {
    activeConversationId,
    activeMessages,
    activeRun,
    activeSummary,
    activeSummaryCovered,
    activeSummaryUpdatedAt,
    activePermissionMode,
    hasConversations,
    addMessageToConversation,
    deleteMessage,
    provider,
    setProvider,
    providerConfigs,
    updateProviderConfig,
    generation,
    setGeneration,
    modelOverrides,
    providerModels,
    compaction,
    createConversation,
  } = useAIStore(
    useShallow((state) => {
      const active = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      return {
        activeConversationId: state.activeConversationId,
        activeMessages: active ? active.messages : EMPTY_MESSAGES,
        activeRun: active?.run,
        activeSummary: active?.summary,
        activeSummaryCovered: active?.summaryCoveredMessages,
        activeSummaryUpdatedAt: active?.summaryUpdatedAt,
        activePermissionMode: normalizePermissionMode(active?.permissionMode),
        hasConversations: state.conversations.length > 0,
        addMessageToConversation: state.addMessageToConversation,
        deleteMessage: state.deleteMessage,
        provider: state.provider,
        setProvider: state.setProvider,
        providerConfigs: state.providerConfigs,
        updateProviderConfig: state.updateProviderConfig,
        generation: state.generation,
        setGeneration: state.setGeneration,
        modelOverrides: state.modelOverrides,
        providerModels: state.providerModels,
        compaction: state.compaction,
        createConversation: state.createConversation,
      };
    }),
  );
  const currentModel = providerConfigs[provider]?.model ?? "";
  const currentModelValue = `${provider}:${currentModel}`;

  const pendingByConversation = useAIApprovalStore(
    (state) => state.pendingByConversation,
  );
  const resolvedByConversation = useAIApprovalStore(
    (state) => state.resolvedByConversation,
  );
  const clearResolvedApprovals = useAIApprovalStore(
    (state) => state.clearResolved,
  );
  const approvalEntries = useMemo(
    () =>
      collectConversationApprovals(
        pendingByConversation,
        resolvedByConversation,
        activeConversationId,
      ),
    [pendingByConversation, resolvedByConversation, activeConversationId],
  );
  const approvalEntriesKey = approvalEntries
    .map((entry) => `${entry.kind}:${entry.approval.id}`)
    .join("|");

  const modelInfo = useMemo(
    () =>
      resolveModelInfo(
        provider,
        currentModel,
        modelOverrides[modelOverrideKey(provider, currentModel)],
        providerModels[provider]?.models.find(
          (entry) => entry.id === currentModel,
        ),
      ),
    [provider, currentModel, modelOverrides, providerModels],
  );

  const modelOptions = useMemo<ModelOptionGroup[]>(() => {
    return PROVIDER_DEFINITIONS.filter(
      (definition) =>
        definition.id === provider ||
        Boolean(providerConfigs[definition.id]) ||
        definition.id === "mock",
    )
      .map((definition) => {
        const config = providerConfigs[definition.id];
        const models = new Set<string>();
        if (definition.id === "mock") models.add("");
        if (config?.model) models.add(config.model);
        if (definition.id !== "mock" && definition.id !== "custom") {
          for (const suggested of definition.suggestedModels) {
            models.add(suggested);
          }
        }
        const groupLabel = getProviderDisplayName(definition, t, config);
        return {
          group: groupLabel,
          items: Array.from(models).map((model) => ({
            value: `${definition.id}:${model}`,
            label: model || groupLabel,
          })),
        };
      })
      .filter((group) => group.items.length > 0);
  }, [provider, providerConfigs, t]);

  const modelLabel = useMemo(
    () =>
      modelOptions
        .flatMap((group) => group.items)
        .find((item) => item.value === currentModelValue)?.label ||
      currentModel ||
      getProviderDefinition(provider)?.name ||
      provider,
    [modelOptions, currentModelValue, currentModel, provider],
  );

  const handleModelChange = useCallback(
    (val: string | null) => {
      if (!val) return;
      const separator = val.indexOf(":");
      if (separator < 0) return;
      const newProvider = val.slice(0, separator);
      const newModel = val.slice(separator + 1);
      setProvider(newProvider);
      updateProviderConfig(newProvider, { model: newModel });
      useAIStore.getState().addRecentModel(newProvider, newModel);
    },
    [setProvider, updateProviderConfig],
  );

  const handlePermissionModeChange = useCallback(
    (mode: PermissionMode) => {
      if (!activeConversationId) return;
      useAIStore
        .getState()
        .setConversationPermissionMode(activeConversationId, mode);
    },
    [activeConversationId],
  );

  // Initialize ONLY if absolutely no conversations exist
  useEffect(() => {
    if (!hasConversations) {
      createConversation();
    }
  }, [hasConversations, createConversation]);

  const [input, setInput] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<
    DraftAttachment[]
  >([]);
  const pendingAttachmentsRef = useRef<DraftAttachment[]>([]);
  const [modelPickerSignal, setModelPickerSignal] = useState(0);
  const [compactingId, setCompactingId] = useState<string | null>(null);
  const updatePendingAttachments = useCallback(
    (updater: (previous: DraftAttachment[]) => DraftAttachment[]) => {
      const next = updater(pendingAttachmentsRef.current);
      pendingAttachmentsRef.current = next;
      setPendingAttachments(next);
    },
    [],
  );
  const onInsertCodeRef = useRef(onInsertCode);
  onInsertCodeRef.current = onInsertCode;
  const handleInsertCode = useCallback((code: string) => {
    onInsertCodeRef.current(code);
  }, []);
  const loading =
    activeRun?.status === "running" || activeRun?.status === "retrying";
  const compacting =
    compactingId !== null && compactingId === activeConversationId;
  const showContinue =
    Boolean(activeRun) &&
    !loading &&
    !compacting &&
    (activeRun?.status === "failed" || activeRun?.status === "interrupted");
  const thoughts: WorkLogEntry[] = activeRun?.thoughts ?? EMPTY_THOUGHTS;
  const [showJump, setShowJump] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Only page the rendered transcript. Context, retries and deletes use the full history.
  const latestStart = Math.max(0, activeMessages.length - HISTORY_PAGE_SIZE);
  const [history, setHistory] = useState({ id: activeConversationId, start: latestStart });
  if (history.id !== activeConversationId || history.start > latestStart) {
    setHistory({ id: activeConversationId, start: latestStart });
  }
  const prependAnchor = useRef<number | null>(null);
  const showOlder = useCallback(() => {
    const el = viewport.current;
    if (!el || !history.start || prependAnchor.current !== null) return;
    prependAnchor.current = el.scrollHeight - el.scrollTop;
    setHistory({ ...history, start: Math.max(0, history.start - HISTORY_PAGE_SIZE) });
  }, [history]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (el && prependAnchor.current !== null) {
      el.scrollTop = el.scrollHeight - prependAnchor.current;
    }
    prependAnchor.current = null;
  }, [history]);

  const contextMessages = useMemo(
    () =>
      activeMessages.map((message) =>
        message.attachments?.length
          ? { ...message, content: buildModelContent(message) }
          : message,
      ),
    [activeMessages],
  );

  const contextBaseUsage = useMemo(
    () =>
      computeContextUsage(
        contextMessages,
        "",
        modelInfo,
        generation,
        activeSummary,
      ),
    [contextMessages, modelInfo, generation, activeSummary],
  );

  const readyAttachments = useMemo(
    () =>
      pendingAttachments
        .filter(
          (
            draft,
          ): draft is DraftAttachment & { attachment: MessageAttachment } =>
            draft.status === "ready" && Boolean(draft.attachment),
        )
        .map((draft) => draft.attachment),
    [pendingAttachments],
  );

  const draftAttachmentTokens = useMemo(
    () => estimateAttachmentsTokens(readyAttachments),
    [readyAttachments],
  );

  const contextUsage = useMemo(
    () =>
      applyDraftToContextUsage(
        contextBaseUsage,
        input,
        draftAttachmentTokens,
      ),
    [contextBaseUsage, input, draftAttachmentTokens],
  );

  const attachmentsLoading = pendingAttachments.some(
    (draft) => draft.status === "loading",
  );

  // Reset per-conversation composer state when switching chats.
  // Active runs keep going and store their progress on the conversation.
  useEffect(() => {
    setInput("");
    updatePendingAttachments(() => []);
    nearBottomRef.current = true;
    setShowJump(false);
  }, [activeConversationId, updatePendingAttachments]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = viewport.current;
    if (!el) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !reduceMotion ? "smooth" : "auto",
    });
    nearBottomRef.current = true;
    setShowJump(false);
  }, []);

  const handleViewportScroll = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    nearBottomRef.current = nearBottom;
    if (nearBottom) setShowJump(false);
    if (!nearBottom && el.scrollTop < 80) showOlder();
  }, [showOlder]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.addEventListener("scroll", handleViewportScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleViewportScroll);
  }, [handleViewportScroll, activeMessages.length, loading]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom(false);
      setShowJump(false);
    } else if (activeMessages.length > 0) {
      setShowJump(true);
    }
  }, [activeMessages, loading, thoughts, scrollToBottom, approvalEntriesKey]);

  useEffect(() => {
    if (!loading) clearResolvedApprovals();
  }, [loading, clearResolvedApprovals]);

  const performCompaction = async (
    conversationId: string,
    messages: Message[],
    previousSummary: string | undefined,
    keepRecent: number,
  ): Promise<{ kept: Message[]; summary: string } | null> => {
    const split = splitMessagesForCompaction(messages, keepRecent);
    const summarizable = split.toSummarize
      .filter((message) => !message.isError)
      .map((message) => ({
        role: message.role,
        content: buildModelContent(message),
      }));
    if (summarizable.length === 0) return null;

    const state = useAIStore.getState();
    const providerId = state.provider;
    const modelId = state.providerConfigs[providerId]?.model ?? "";
    const info = resolveModelInfo(
      providerId,
      modelId,
      state.modelOverrides[modelOverrideKey(providerId, modelId)],
      state.providerModels[providerId]?.models.find(
        (entry) => entry.id === modelId,
      ),
    );
    const result = await summarizeConversationForCompaction({
      providerId,
      modelInfo: info,
      previousSummary,
      messages: summarizable,
    });
    if (!result.summary.trim()) {
      throw new Error(t("ai.summary.emptyError"));
    }
    for (const usage of result.usages) {
      state.recordUsage(providerId, modelId, usage);
    }
    state.compactConversation(
      conversationId,
      result.summary,
      split.kept,
      split.toSummarize.length,
    );
    return { kept: split.kept, summary: result.summary };
  };

  const handleManualCompact = async () => {
    if (loading || compacting || !activeConversationId) return;
    const conversationId = activeConversationId;
    setCompactingId(conversationId);
    try {
      const result = await performCompaction(
        conversationId,
        activeMessages,
        activeSummary,
        2,
      );
      if (!result) {
        notifications.show({
          title: t("ai.summary.nothingTitle"),
          message: t("ai.summary.nothingMessage"),
          color: "yellow",
        });
      }
    } catch (error) {
      notifications.show({
        title: t("ai.summary.failedTitle"),
        message: toErrorMessage(error),
        color: "red",
      });
    } finally {
      setCompactingId((current) =>
        current === conversationId ? null : current,
      );
    }
  };

  const handleRemoveAttachment = useCallback(
    (key: string) => {
      updatePendingAttachments((previous) =>
        previous.filter((draft) => draft.key !== key),
      );
    },
    [updatePendingAttachments],
  );

  const handleSelectResource = useCallback(
    (suggestion: DatabaseSuggestion) => {
      const key = `resource:${suggestion.resourceId || suggestion.path}`;
      const current = pendingAttachmentsRef.current;
      if (current.some((draft) => draft.key === key)) return;
      const resourceCount = current.filter(
        (draft) => draft.kind === "resource",
      ).length;
      if (resourceCount >= MAX_RESOURCE_ATTACHMENTS) {
        notifications.show({
          title: t("ai.composer.suggestions.attachmentLimitTitle"),
          message: t("ai.composer.suggestions.attachmentLimit", {
            count: MAX_RESOURCE_ATTACHMENTS,
          }),
          color: "yellow",
        });
        return;
      }
      updatePendingAttachments((previous) => [
        ...previous,
        {
          key,
          kind: "resource",
          status: "loading",
          label: suggestion.title,
          meta: suggestion.collection || suggestion.path,
        },
      ]);
      void (async () => {
        try {
          const raw = await readDatabaseResourceText(suggestion.path);
          if (!pendingAttachmentsRef.current.some((draft) => draft.key === key)) {
            return;
          }
          const used = usedResourceChars(
            pendingAttachmentsRef.current.filter((draft) => draft.key !== key),
          );
          const attachment = buildResourceAttachment(suggestion, raw, used);
          if (!pendingAttachmentsRef.current.some((draft) => draft.key === key)) {
            return;
          }
          updatePendingAttachments((previous) =>
            previous.map((draft) =>
              draft.key === key
                ? {
                    ...draft,
                    status: "ready",
                    label: attachment.title,
                    meta: [attachment.collection, attachment.path]
                      .filter(Boolean)
                      .join(" · "),
                    attachment,
                  }
                : draft,
            ),
          );
        } catch (error) {
          updatePendingAttachments((previous) =>
            previous.filter((draft) => draft.key !== key),
          );
          const code = String(
            (error as { message?: string })?.message ?? error,
          );
          notifications.show({
            title: t("ai.composer.suggestions.cannotAttachTitle"),
            message:
              code === "budget"
                ? t("ai.composer.suggestions.budgetLimit")
                : t("ai.composer.suggestions.cannotRead", {
                    title: suggestion.title,
                  }),
            color: "red",
          });
        }
      })();
    },
    [t, updatePendingAttachments],
  );

  const handleAttachSkill = useCallback(
    (skill: SkillDefinition) => {
      const key = `skill:${skill.id}`;
      const current = pendingAttachmentsRef.current;
      if (current.some((draft) => draft.key === key)) return;
      const skillCount = current.filter(
        (draft) => draft.kind === "skill",
      ).length;
      if (skillCount >= MAX_SKILL_ATTACHMENTS) {
        notifications.show({
          title: t("ai.composer.suggestions.attachmentLimitTitle"),
          message: t("ai.composer.suggestions.skillLimit", {
            count: MAX_SKILL_ATTACHMENTS,
          }),
          color: "yellow",
        });
        return;
      }
      try {
        const attachment = buildSkillAttachment(skill, usedSkillChars(current));
        updatePendingAttachments((previous) => [
          ...previous,
          {
            key,
            kind: "skill",
            status: "ready",
            label: skill.name,
            meta: skill.path,
            attachment,
          },
        ]);
      } catch {
        notifications.show({
          title: t("ai.composer.suggestions.cannotAttachTitle"),
          message: t("ai.composer.suggestions.skillBudget"),
          color: "yellow",
        });
      }
    },
    [t, updatePendingAttachments],
  );

  const handleRetry = (errorIndex: number) => {
    if (loading || compacting || !activeConversationId) return;
    const history = activeMessages
      .slice(0, errorIndex)
      .filter((m) => !m.isError);
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    if (!lastUser) return;

    deleteMessage(errorIndex);
    nearBottomRef.current = true;
    setShowJump(false);

    const cleanHistory: Message[] = [
      ...(activeSummary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${activeSummary}`,
            },
          ]
        : []),
      ...history.map((message) => ({
        role: message.role,
        content: contentWithToolHistory(message),
      })),
    ];
    void startConversationRun({
      conversationId: activeConversationId,
      history: cleanHistory,
      userText: lastUser.content,
      isFirstMessage: false,
      modelLabel,
      fallbackError: t("ai.genericError"),
    });
  };

  const handleStop = () => {
    void stopCurrentAgentRun(activeRun?.runId);
  };

  const handleContinue = () => {
    if (loading || compacting || !activeConversationId) return;
    const history: Message[] = [
      ...(activeSummary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${activeSummary}`,
            },
          ]
        : []),
      ...activeMessages
        .filter((message) => !message.isError)
        .map((message) => ({
          role: message.role,
          content: contentWithToolHistory(message),
        })),
    ];
    nearBottomRef.current = true;
    setShowJump(false);
    void resumeConversationRun({
      conversationId: activeConversationId,
      history,
      modelLabel,
      fallbackError: t("ai.genericError"),
    });
  };

  const handleRunBuiltInCommand = useCallback(
    (id: BuiltInCommandId) => {
      switch (id) {
        case "new":
          createConversation();
          break;
        case "clear":
          if (onRequestClear) onRequestClear();
          else useAIStore.getState().clearMessages();
          break;
        case "compact":
          if (!loading && !compacting && activeMessages.length >= 3) {
            void handleManualCompact();
          }
          break;
        case "model":
          setModelPickerSignal((value) => value + 1);
          break;
        case "settings":
          onOpenSettings?.();
          break;
        case "retry": {
          if (loading || compacting) break;
          const lastIndex = activeMessages.length - 1;
          const lastMessage = activeMessages[lastIndex];
          if (
            lastMessage &&
            lastMessage.role === "assistant" &&
            lastMessage.isError
          ) {
            handleRetry(lastIndex);
          }
          break;
        }
      }
    },
    [
      activeMessages,
      compacting,
      createConversation,
      handleManualCompact,
      handleRetry,
      loading,
      onOpenSettings,
      onRequestClear,
    ],
  );

  const handleSend = async () => {
    if (
      loading ||
      compacting ||
      attachmentsLoading ||
      input.trim().length === 0
    ) {
      return;
    }

    let attachmentsToSend: MessageAttachment[] =
      pendingAttachmentsRef.current
        .filter(
          (
            draft,
          ): draft is DraftAttachment & { attachment: MessageAttachment } =>
            draft.status === "ready" && Boolean(draft.attachment),
        )
        .map((draft) => draft.attachment);

    let text = input;
    if (/^\s*\//.test(input.trim())) {
      await useAIAssetsStore.getState().ensureLoaded();
      const assets = useAIAssetsStore.getState();
      const resolution = resolveSlashInput(input.trim(), {
        skills: assets.skills,
        commands: assets.commands,
      });
      if (resolution.type === "builtin") {
        setInput("");
        handleRunBuiltInCommand(resolution.id);
        return;
      }
      if (resolution.type === "command") {
        text = resolution.text;
      } else if (resolution.type === "skill") {
        const skill = resolution.skill;
        if (!resolution.text.trim()) {
          setInput("");
          handleAttachSkill(skill);
          return;
        }
        if (
          !attachmentsToSend.some(
            (item) => item.kind === "skill" && item.id === skill.id,
          )
        ) {
          try {
            const usedSkillCharsInMessage = attachmentsToSend.reduce(
              (total, item) =>
                total + (item.kind === "skill" ? item.body.length : 0),
              0,
            );
            attachmentsToSend = [
              ...attachmentsToSend,
              buildSkillAttachment(skill, usedSkillCharsInMessage),
            ];
          } catch {
            notifications.show({
              title: t("ai.composer.suggestions.cannotAttachTitle"),
              message: t("ai.composer.suggestions.skillBudget"),
              color: "yellow",
            });
          }
        }
        text = resolution.text;
      } else {
        text = resolution.text;
      }
    }

    text = text.trim();
    if (!text) return;

    const conversationId = activeConversationId ?? createConversation();
    let workingMessages = activeMessages;
    let workingSummary = activeSummary;

    const shouldCompact =
      compaction.enabled &&
      activeMessages.length >= 3 &&
      (contextUsage.overLimit ||
        (contextUsage.percent !== undefined &&
          contextUsage.percent >= compaction.thresholdPercent));

    if (shouldCompact) {
      const split = splitMessagesForCompaction(
        activeMessages,
        compaction.keepRecentMessages,
      );
      if (split.toSummarize.length > 0) {
        setCompactingId(conversationId);
        try {
          const result = await performCompaction(
            conversationId,
            activeMessages,
            activeSummary,
            compaction.keepRecentMessages,
          );
          if (result) {
            workingMessages = result.kept;
            workingSummary = result.summary;
          }
        } catch (error) {
          notifications.show({
            title: t("ai.summary.failedTitle"),
            message: toErrorMessage(error),
            color: "yellow",
          });
        } finally {
          setCompactingId((current) =>
            current === conversationId ? null : current,
          );
        }
      }
    }

    const userMsg: Message = {
      role: "user",
      content: text,
      createdAt: Date.now(),
      ...(attachmentsToSend.length > 0
        ? { attachments: attachmentsToSend }
        : {}),
    };
    addMessageToConversation(conversationId, userMsg);
    setInput("");
    updatePendingAttachments(() => []);
    nearBottomRef.current = true;
    setShowJump(false);

    const history: Message[] = [
      ...(workingSummary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${workingSummary}`,
            },
          ]
        : []),
      ...workingMessages.map((message) => ({
        role: message.role,
        content: contentWithToolHistory(message),
      })),
      { role: userMsg.role, content: contentWithToolHistory(userMsg) },
    ];
    await startConversationRun({
      conversationId,
      history,
      userText: text,
      isFirstMessage: workingMessages.length === 0,
      modelLabel,
      fallbackError: t("ai.genericError"),
    });
  };

  const handleSuggestion = (text: string) => {
    setInput(text);
    inputRef.current?.focus();
  };

  const showEmpty =
    activeMessages.length === 0 &&
    !loading &&
    !compacting &&
    approvalEntries.length === 0;

  return (
    <div className={styles.panel}>
      {showEmpty ? (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <IconSparkles size={18} />
          </span>
          <div className={styles.emptyTitle}>{t("ai.emptyTitle")}</div>
          <div className={styles.emptySubtitle}>{t("ai.emptySubtitle")}</div>
          <div className={styles.suggestions}>
            {SUGGESTION_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className={styles.suggestionChip}
                onClick={() => handleSuggestion(t(key))}
              >
                {t(key)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ScrollArea
          className={styles.scrollArea}
          viewportRef={viewport}
          type="auto"
        >
          <div className={styles.messages}>
            {activeSummary && (
              <ConversationSummary
                summary={activeSummary}
                coveredMessages={activeSummaryCovered}
                updatedAt={activeSummaryUpdatedAt}
              />
            )}
            {history.start > 0 && (
              <button type="button" className={styles.suggestionChip} onClick={showOlder}>
                {t("ai.showOlderMessages")}
              </button>
            )}
            {activeMessages.slice(history.start).map((msg, offset) => {
              const idx = history.start + offset;
              const isLast = idx === activeMessages.length - 1;
              const logBefore =
                isLast &&
                !loading &&
                msg.role === "assistant" &&
                !msg.isError &&
                thoughts.length > 0;
              return (
                <React.Fragment key={idx}>
                  {logBefore && <WorkLog entries={thoughts} />}
                  <MessageItem
                    message={msg}
                    index={idx}
                    onInsertCode={handleInsertCode}
                    onDelete={loading ? undefined : deleteMessage}
                    onRetry={
                      msg.isError && isLast && !loading && !showContinue
                        ? () => handleRetry(idx)
                        : undefined
                    }
                  />
                </React.Fragment>
              );
            })}

            {compacting && (
              <div className={styles.compactingRow} role="status" aria-live="polite">
                <span>{t("ai.compacting")}</span>
              </div>
            )}

            {thoughts.length > 0 &&
              (loading ||
                activeMessages[activeMessages.length - 1]?.role !==
                  "assistant" ||
                activeMessages[activeMessages.length - 1]?.isError) && (
                <WorkLog entries={thoughts} />
              )}

            {approvalEntries.length > 0 && (
              <div className={styles.approvalList} aria-live="polite">
                {approvalEntries.map((entry) =>
                  entry.kind === "pending" ? (
                    <ToolApprovalCard
                      key={entry.approval.id}
                      approval={entry.approval}
                    />
                  ) : (
                    <ToolApprovalResolvedRow
                      key={entry.approval.id}
                      approval={entry.approval}
                    />
                  ),
                )}
              </div>
            )}

            {showContinue && activeRun && (
                <div className={styles.runStatusRow} role="status">
                  <span className={styles.runStatusText}>
                    {activeRun.status === "interrupted"
                      ? t("ai.runInterrupted")
                      : t("ai.runFailed")}
                  </span>
                  {activeRun.error && (
                    <span className={styles.runStatusError}>
                      {activeRun.error}
                    </span>
                  )}
                  <button
                    type="button"
                    className={styles.continueButton}
                    onClick={handleContinue}
                  >
                    {t("ai.continueRun")}
                  </button>
                </div>
              )}

            {loading && (
              <div className={styles.loadingRow} aria-busy="true">
                <span
                  className={`${styles.avatar} ${styles.assistantAvatar}`}
                  aria-hidden="true"
                >
                  <IconSparkles size={14} />
                </span>
                <div className={styles.loadingBubble} role="status">
                  <span className={styles.dots} aria-hidden="true">
                    <span className={styles.dot} />
                    <span className={styles.dot} />
                    <span className={styles.dot} />
                  </span>
                  <span>
                    {activeRun?.status === "retrying"
                      ? t("ai.retrying", {
                          attempt: activeRun.retryAttempt ?? 1,
                          maxRetries: activeRun.maxRetries ?? 5,
                        })
                      : t("ai.typing")}
                  </span>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      )}

      {showJump && (
        <button
          type="button"
          className={styles.jumpButton}
          onClick={() => scrollToBottom(true)}
        >
          <IconArrowDown size={12} aria-hidden="true" />
          {t("ai.jumpToLatest")}
        </button>
      )}

      <ChatComposer
        input={input}
        onInputChange={setInput}
        onSend={() => void handleSend()}
        onStop={loading ? handleStop : undefined}
        loading={loading || compacting}
        modelValue={currentModelValue}
        modelOptions={modelOptions}
        onModelChange={handleModelChange}
        textareaRef={inputRef}
        contextUsage={contextUsage}
        generation={generation}
        modelInfo={modelInfo}
        onGenerationChange={setGeneration}
        onCompact={() => void handleManualCompact()}
        canCompact={!loading && !compacting && activeMessages.length >= 3}
        compacting={compacting}
        onOpenSettings={onOpenSettings}
        pendingAttachments={pendingAttachments}
        attachmentsLoading={attachmentsLoading}
        onRemoveAttachment={handleRemoveAttachment}
        onSelectResource={handleSelectResource}
        onAttachSkill={handleAttachSkill}
        onRunBuiltInCommand={handleRunBuiltInCommand}
        modelPickerSignal={modelPickerSignal}
        permissionMode={activePermissionMode}
        onPermissionModeChange={handlePermissionModeChange}
      />
    </div>
  );
};

export const ChatPanel = React.memo(ChatPanelComponent);
ChatPanel.displayName = "ChatPanel";
