import React, { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Text,
  ActionIcon,
  Button,
  TextInput,
  Tooltip,
  Modal,
  Group,
} from "@mantine/core";
import {
  IconPlus,
  IconTrash,
  IconPencil,
  IconSearch,
  IconMessage,
  IconMessages,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";
import { startOfDay, subDays } from "date-fns";
import { List, type RowComponentProps } from "react-window";
import { useAIStore, Conversation } from "../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import styles from "./ConversationList.module.css";

interface ConversationListProps {
  onClose?: () => void;
}

const relativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>();
const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

const GROUP_ROW_HEIGHT = 28;
const CONVERSATION_ROW_HEIGHT = 52;
const DEFAULT_LIST_HEIGHT = 600;
const OVERSCAN_COUNT = 4;

type ConversationListRow =
  | { type: "group"; key: string; label: string }
  | { type: "conversation"; key: string; conversation: Conversation };

interface RowAriaAttributes {
  role?: React.AriaRole;
  "aria-posinset"?: number;
  "aria-setsize"?: number;
}

function getConversationRowHeight(
  index: number,
  props: ConversationListRowProps,
): number {
  return props.rows[index]?.type === "group"
    ? GROUP_ROW_HEIGHT
    : CONVERSATION_ROW_HEIGHT;
}

function formatRelativeTime(ts: number, lang: string): string | null {
  const diffSec = Math.round((ts - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return null;
  try {
    let rtf = relativeTimeFormats.get(lang);
    if (!rtf) {
      rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
      relativeTimeFormats.set(lang, rtf);
    }
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), "day");
    let dtf = dateTimeFormats.get(lang);
    if (!dtf) {
      dtf = new Intl.DateTimeFormat(lang, {
        month: "short",
        day: "numeric",
      });
      dateTimeFormats.set(lang, dtf);
    }
    return dtf.format(ts);
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

interface ConversationRowProps {
  conversation: Conversation;
  isActive: boolean;
  isEditing: boolean;
  editValue: string;
  language: string;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  skipBlurCommitRef: React.MutableRefObject<boolean>;
  onSelect: (id: string) => void;
  onStartRename: (conversation: Conversation) => void;
  onRequestDelete: (conversation: Conversation) => void;
  onEditValueChange: (value: string) => void;
  onCommitRename: (id: string, value: string) => void;
  onCancelRename: () => void;
  style?: React.CSSProperties;
  ariaAttributes?: RowAriaAttributes;
}

const ConversationRow: React.FC<ConversationRowProps> = React.memo(
  ({
    conversation,
    isActive,
    isEditing,
    editValue,
    language,
    editInputRef,
    skipBlurCommitRef,
    onSelect,
    onStartRename,
    onRequestDelete,
    onEditValueChange,
    onCommitRename,
    onCancelRename,
    style,
    ariaAttributes,
  }) => {
    const { t } = useTranslation();
    const relative = formatRelativeTime(conversation.updatedAt, language);
    const messageCount = conversation.messages.length;
    const runActive =
      conversation.run?.status === "running" ||
      conversation.run?.status === "retrying";

    return (
      <div
        {...ariaAttributes}
        role={ariaAttributes?.role ?? "listitem"}
        style={style}
        className={`${styles.itemRow} ${
          isActive ? styles.itemRowActive : ""
        }`}
      >
        {isEditing ? (
          <TextInput
            ref={editInputRef}
            className={styles.renameInput}
            size="xs"
            aria-label={t("ai.renameConversation")}
            value={editValue}
            onChange={(e) => onEditValueChange(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onCommitRename(conversation.id, editValue);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onCancelRename();
              }
            }}
            onBlur={() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
                return;
              }
              onCommitRename(conversation.id, editValue);
            }}
            autoFocus
          />
        ) : (
          <>
            <button
              type="button"
              className={styles.itemMain}
              onClick={() => onSelect(conversation.id)}
              aria-current={isActive ? "true" : undefined}
            >
              <span
                className={`${styles.itemTitle} ${
                  isActive ? styles.itemTitleActive : ""
                }`}
              >
                {conversation.title || t("ai.newChat")}
              </span>
              <span className={styles.itemMeta}>
                {runActive ? (
                  <IconLoader2
                    size={12}
                    className={styles.itemRunSpinner}
                    aria-label={t("ai.runInProgress")}
                  />
                ) : (
                  <IconMessage size={12} aria-hidden="true" />
                )}
                {t("ai.messageCount", { count: messageCount })}
                {relative ? ` · ${relative}` : ""}
              </span>
            </button>
            <div className={styles.itemActions}>
              <Tooltip label={t("ai.renameConversation")}>
                <ActionIcon
                  variant="subtle"
                  color="var(--app-text-muted)"
                  size="sm"
                  aria-label={t("ai.renameConversation")}
                  onClick={() => onStartRename(conversation)}
                >
                  <IconPencil size={14} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label={t("ai.deleteConversation")}>
                <ActionIcon
                  variant="subtle"
                  color="var(--app-danger)"
                  size="sm"
                  aria-label={t("ai.deleteConversation")}
                  onClick={() => onRequestDelete(conversation)}
                >
                  <IconTrash size={14} />
                </ActionIcon>
              </Tooltip>
            </div>
          </>
        )}
      </div>
    );
  },
);
ConversationRow.displayName = "ConversationRow";

interface ConversationListRowProps {
  rows: ConversationListRow[];
  editingId: string | null;
  editValue: string;
  activeConversationId: string | null;
  language: string;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  skipBlurCommitRef: React.MutableRefObject<boolean>;
  onSelect: (id: string) => void;
  onStartRename: (conversation: Conversation) => void;
  onRequestDelete: (conversation: Conversation) => void;
  onEditValueChange: (value: string) => void;
  onCommitRename: (id: string, value: string) => void;
  onCancelRename: () => void;
}

function ConversationListRow({
  index,
  style,
  ariaAttributes,
  rows,
  editingId,
  editValue,
  activeConversationId,
  language,
  editInputRef,
  skipBlurCommitRef,
  onSelect,
  onStartRename,
  onRequestDelete,
  onEditValueChange,
  onCommitRename,
  onCancelRename,
}: RowComponentProps<ConversationListRowProps>): React.ReactElement | null {
  const row = rows[index];
  if (!row) return null;

  if (row.type === "group") {
    return (
      <div style={style} className={styles.virtualGroupRow}>
        <div className={styles.groupLabel}>{row.label}</div>
      </div>
    );
  }

  const conversation = row.conversation;
  const isEditing = editingId === conversation.id;
  const rawHeight = style.height;
  const rowStyle: React.CSSProperties = {
    ...style,
    left: "var(--mantine-spacing-xs)",
    width: "calc(100% - 2 * var(--mantine-spacing-xs))",
    top: 1,
    height: typeof rawHeight === "number" ? rawHeight - 2 : rawHeight,
  };

  return (
    <ConversationRow
      conversation={conversation}
      isActive={conversation.id === activeConversationId}
      isEditing={isEditing}
      editValue={isEditing ? editValue : ""}
      language={language}
      editInputRef={editInputRef}
      skipBlurCommitRef={skipBlurCommitRef}
      onSelect={onSelect}
      onStartRename={onStartRename}
      onRequestDelete={onRequestDelete}
      onEditValueChange={onEditValueChange}
      onCommitRename={onCommitRename}
      onCancelRename={onCancelRename}
      style={rowStyle}
      ariaAttributes={ariaAttributes}
    />
  );
}
ConversationListRow.displayName = "ConversationListRow";

export const ConversationList: React.FC<ConversationListProps> = ({
  onClose,
}) => {
  const { t, i18n } = useTranslation();
  const {
    conversations,
    activeConversationId,
    setActiveConversation,
    deleteConversation,
    createConversation,
    updateConversationTitle,
  } = useAIStore(
    useShallow((state) => ({
      conversations: state.conversations,
      activeConversationId: state.activeConversationId,
      setActiveConversation: state.setActiveConversation,
      deleteConversation: state.deleteConversation,
      createConversation: state.createConversation,
      updateConversationTitle: state.updateConversationTitle,
    })),
  );

  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleCreate = useCallback(() => {
    createConversation();
    onCloseRef.current?.();
  }, [createConversation]);

  const handleSelect = useCallback(
    (id: string) => {
      setActiveConversation(id);
      onCloseRef.current?.();
    },
    [setActiveConversation],
  );

  const startRename = useCallback((conv: Conversation) => {
    skipBlurCommitRef.current = false;
    setEditingId(conv.id);
    setEditValue(conv.title || "");
    requestAnimationFrame(() => editInputRef.current?.select());
  }, []);

  const commitRename = useCallback(
    (id: string, value: string) => {
      const next = value.trim();
      if (next) updateConversationTitle(id, next);
      skipBlurCommitRef.current = true;
      setEditingId(null);
      setEditValue("");
    },
    [updateConversationTitle],
  );

  const cancelRename = useCallback(() => {
    skipBlurCommitRef.current = true;
    setEditingId(null);
    setEditValue("");
  }, []);

  const handleEditValueChange = useCallback((value: string) => {
    setEditValue(value);
  }, []);

  const handleRequestDelete = useCallback((conversation: Conversation) => {
    setPendingDelete(conversation);
  }, []);

  const confirmDelete = () => {
    if (pendingDelete) deleteConversation(pendingDelete.id);
    setPendingDelete(null);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) =>
      (c.title || "").toLowerCase().includes(q),
    );
  }, [conversations, query]);

  const groups = useMemo(() => {
    const today = startOfDay(new Date()).getTime();
    const yesterday = startOfDay(subDays(new Date(), 1)).getTime();
    const weekStart = startOfDay(subDays(new Date(), 7)).getTime();

    const sorted = [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
    const buckets: { key: string; label: string; items: Conversation[] }[] = [
      { key: "today", label: t("ai.historyToday"), items: [] },
      { key: "yesterday", label: t("ai.historyYesterday"), items: [] },
      { key: "week", label: t("ai.historyPrevious7Days"), items: [] },
      { key: "older", label: t("ai.historyOlder"), items: [] },
    ];

    for (const conv of sorted) {
      if (conv.updatedAt >= today) buckets[0].items.push(conv);
      else if (conv.updatedAt >= yesterday) buckets[1].items.push(conv);
      else if (conv.updatedAt >= weekStart) buckets[2].items.push(conv);
      else buckets[3].items.push(conv);
    }
    return buckets.filter((b) => b.items.length > 0);
  }, [filtered, t]);

  const rows = useMemo(() => {
    const nextRows: ConversationListRow[] = [];
    for (const group of groups) {
      nextRows.push({
        type: "group",
        key: `group-${group.key}`,
        label: group.label,
      });
      for (const conversation of group.items) {
        nextRows.push({
          type: "conversation",
          key: conversation.id,
          conversation,
        });
      }
    }
    return nextRows;
  }, [groups]);

  const rowProps = useMemo<ConversationListRowProps>(
    () => ({
      rows,
      editingId,
      editValue,
      activeConversationId,
      language: i18n.language,
      editInputRef,
      skipBlurCommitRef,
      onSelect: handleSelect,
      onStartRename: startRename,
      onRequestDelete: handleRequestDelete,
      onEditValueChange: handleEditValueChange,
      onCommitRename: commitRename,
      onCancelRename: cancelRename,
    }),
    [
      rows,
      editingId,
      editValue,
      activeConversationId,
      i18n.language,
      handleSelect,
      startRename,
      handleRequestDelete,
      handleEditValueChange,
      commitRename,
      cancelRename,
    ],
  );

  return (
    <>
      <Modal
        opened={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={t("ai.deleteConfirmTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.deleteConfirmMessage", {
            title: pendingDelete?.title || t("ai.newChat"),
          })}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            variant="default"
            onClick={() => setPendingDelete(null)}
          >
            {t("ai.cancel")}
          </Button>
          <Button size="xs" color="var(--app-danger)" onClick={confirmDelete}>
            {t("ai.deleteAction")}
          </Button>
        </Group>
      </Modal>

      <div className={styles.list}>
        <Button
          className={styles.newButton}
          variant="light"
          leftSection={<IconPlus size={16} />}
          fullWidth
          onClick={handleCreate}
        >
          {t("ai.newChat")}
        </Button>

        <TextInput
          className={styles.search}
          size="xs"
          placeholder={t("ai.searchConversations")}
          aria-label={t("ai.searchConversations")}
          leftSection={<IconSearch size={14} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          rightSection={
            query ? (
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="xs"
                aria-label={t("ai.clearSearch")}
                onClick={() => setQuery("")}
              >
                <IconX size={12} />
              </ActionIcon>
            ) : null
          }
        />

        {filtered.length === 0 ? (
          <div className={styles.empty}>
            {query ? (
              <IconSearch size={20} className={styles.emptyIcon} />
            ) : (
              <IconMessages size={20} className={styles.emptyIcon} />
            )}
            <Text size="xs" c="dimmed">
              {query ? t("ai.noSearchResults") : t("ai.noConversations")}
            </Text>
          </div>
        ) : (
          <List
            className={styles.scroll}
            rowComponent={ConversationListRow}
            rowCount={rows.length}
            rowHeight={getConversationRowHeight}
            rowProps={rowProps}
            defaultHeight={DEFAULT_LIST_HEIGHT}
            overscanCount={OVERSCAN_COUNT}
          />
        )}
      </div>
    </>
  );
};
