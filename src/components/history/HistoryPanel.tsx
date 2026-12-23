import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Stack,
  Text,
  Group,
  ScrollArea,
  ActionIcon,
  Button,
  Tooltip,
  Badge,
  Box,
  Loader,
  Paper,
  Code,
  Modal,
  SegmentedControl,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faHistory,
  faUndo,
  faTrash,
  faClock,
  faFileAlt,
  faPlus,
  faMinus,
  faTimes,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import type { SolutionSession } from "../workspace/SolutionEditor";
import type { SolutionFile } from "../workspace/useSolutionLibrary";

import {
  HISTORY_NO_CHANGE,
  deleteSnapshot,
  diffWithCurrent,
  getFileHistory,
  getSnapshotContent,
  parseHistoryTimestamp,
  restoreSnapshot,
  saveHistorySnapshot,
  type DiffResult,
  type HistoryEntry,
} from "../../services/historyService";

/** Maximum number of diff rows rendered at once. */
const MAX_DIFF_ROWS = 100;

/** Reads the line marker in a screen reader without showing it twice. */
const VISUALLY_HIDDEN: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
};

export interface SolutionHistory {
  session: SolutionSession | null;
  file: SolutionFile;
  busy: boolean;
  revision: number;
}

interface HistoryPanelProps {
  solution?: SolutionHistory;
  /** Path of the document in the editor, or `null` when no document is open. */
  activeFilePath: string | null;
  /** Current editor content, used as the "new" side of the diff and for manual snapshots. */
  currentContent: string;
  /**
   * Changes whenever the document content was replaced outside the editor
   * (e.g. a history restore), so the open diff is recomputed.
   */
  revision?: number;
  onRestoreContent?: (content: string) => void;
}

type PendingAction =
  | { kind: "restore"; entry: HistoryEntry }
  | { kind: "delete"; entry: HistoryEntry };

/** Backend errors are plain strings; keep them for the details line. */
function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Joins the localized message with the raw backend error, if any. */
function withDetails(message: string, error: unknown): string {
  const details = errorMessage(error).trim();
  return details ? `${message} (${details})` : message;
}

export function HistoryPanel({ solution, ...source }: HistoryPanelProps) {
  const { t } = useTranslation();
  const [target, setTarget] = useState("solution");
  if (!solution) return <FileHistory {...source} />;
  return (
    <Stack gap="xs">
      <SegmentedControl fullWidth size="xs" value={target} onChange={setTarget}
        data={[
          { value: "source", label: t("workspace.pair.source") },
          { value: "solution", label: t(`solution.${solution.file.kind}`) },
        ]} />
      {target === "source" ? <FileHistory {...source} /> : !solution.file.path ? (
        <Text size="sm" c="dimmed">{t("solution.history.firstSave")}</Text>
      ) : <AnswerHistory key={solution.file.id} {...solution} />}
    </Stack>
  );
}

function AnswerHistory({ session, file, busy, revision }: SolutionHistory) {
  const { t } = useTranslation();
  const [restores, setRestores] = useState(0);
  const model = session?.solutionId === file.id ? session.editor.getModel() : null;
  const subscribe = useCallback((notify: () => void) => {
    const listener = model?.onDidChangeContent(notify);
    return () => listener?.dispose();
  }, [model]);
  // Subscribe only while this panel is visible; typing never rerenders App.
  const content = React.useSyncExternalStore(subscribe, () =>
    model && !model.isDisposed() ? model.getValue() : file.content ?? "");
  if (file.content === null) return <Text size="sm">{t("solution.missing")}</Text>;
  if (!session || !model) return <Loader size="xs" />;
  return (
    <>
      {file.finalized && <Text size="xs" c="dimmed">{t("solution.history.readOnly")}</Text>}
      <FileHistory activeFilePath={file.path} currentContent={content} revision={restores}
        refresh={revision} onRestoreContent={file.finalized || busy ? undefined : (text) => {
          if (!session.restore(text)) throw new Error(t("solution.conflict"));
          setRestores((value) => value + 1);
        }} />
    </>
  );
}

const FileHistory: React.FC<HistoryPanelProps & { refresh?: number }> = ({
  activeFilePath,
  currentContent,
  revision,
  refresh,
  onRestoreContent,
}) => {
  const { t } = useTranslation();
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<HistoryEntry | null>(
    null,
  );
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );
  const [actionBusy, setActionBusy] = useState(false);

  // Only the latest request of each kind may write state: switching files (or
  // clicking snapshots quickly) can otherwise deliver results out of order.
  const historyRequestRef = useRef(0);
  const diffRequestRef = useRef(0);
  const filePathRef = useRef(activeFilePath);
  const restoreRef = useRef(onRestoreContent);

  React.useLayoutEffect(() => {
    filePathRef.current = activeFilePath;
    restoreRef.current = onRestoreContent;
    return () => { filePathRef.current = null; restoreRef.current = undefined; };
  }, [activeFilePath, onRestoreContent]);

  const loadHistory = useCallback(async () => {
    const requestId = ++historyRequestRef.current;
    const filePath = activeFilePath;

    if (!filePath) {
      setHistory([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const entries = await getFileHistory(filePath);
      if (requestId !== historyRequestRef.current) return;
      if (filePathRef.current !== filePath) return;
      setHistory(entries);
    } catch (err) {
      if (requestId !== historyRequestRef.current) return;
      console.error("Failed to load history:", err);
      setHistory([]);
      setError(
        withDetails(
          t("history.loadFailed", {
            defaultValue: "Could not load the local history.",
          }),
          err,
        ),
      );
    } finally {
      if (requestId === historyRequestRef.current) setLoading(false);
    }
  }, [activeFilePath, t]);

  // Reload when the document changes, and drop any selection that belonged to
  // the previous document: restoring it would target the wrong file.
  useEffect(() => {
    diffRequestRef.current += 1;
    setSelectedEntry(null);
    setDiffResult(null);
    setDiffError(null);
    setDiffLoading(false);
    setPendingAction(null);
    setNotice(null);
    void loadHistory();
    return () => {
      // Invalidate in-flight responses on unmount or file switch.
      historyRequestRef.current += 1;
      diffRequestRef.current += 1;
    };
  }, [loadHistory, refresh]);

  const loadDiff = useCallback(
    async (entry: HistoryEntry, content: string) => {
      const requestId = ++diffRequestRef.current;
      setDiffLoading(true);
      setDiffError(null);
      setDiffResult(null);

      try {
        const snapshotContent = await getSnapshotContent(entry.id);
        const diff = await diffWithCurrent(snapshotContent, content);
        if (requestId !== diffRequestRef.current) return;
        setDiffResult(diff);
      } catch (err) {
        if (requestId !== diffRequestRef.current) return;
        console.error("Failed to load diff:", err);
        setDiffError(
          t("history.diffFailed", {
            defaultValue: "Could not compute the changes for this snapshot.",
          }),
        );
      } finally {
        if (requestId === diffRequestRef.current) setDiffLoading(false);
      }
    },
    [t],
  );

  const handleEntryClick = useCallback(
    (entry: HistoryEntry) => {
      if (selectedEntry?.id === entry.id) {
        // Clicking the selected snapshot again closes the diff view.
        diffRequestRef.current += 1;
        setSelectedEntry(null);
        setDiffResult(null);
        setDiffError(null);
        setDiffLoading(false);
        return;
      }
      setSelectedEntry(entry);
      void loadDiff(entry, currentContent);
    },
    [currentContent, loadDiff, selectedEntry?.id],
  );

  // A restore replaces the document content without changing the file path,
  // so recompute the open diff instead of leaving it stale.
  const latestContentRef = useRef(currentContent);
  latestContentRef.current = currentContent;
  const selectedEntryRef = useRef(selectedEntry);
  selectedEntryRef.current = selectedEntry;
  const loadDiffRef = useRef(loadDiff);
  loadDiffRef.current = loadDiff;

  useEffect(() => {
    if (revision === undefined) return;
    const entry = selectedEntryRef.current;
    if (!entry) return;
    void loadDiffRef.current(entry, latestContentRef.current);
  }, [revision]);

  const closeDiff = useCallback(() => {
    diffRequestRef.current += 1;
    setSelectedEntry(null);
    setDiffResult(null);
    setDiffError(null);
    setDiffLoading(false);
  }, []);

  const handleRestore = useCallback(async () => {
    if (!onRestoreContent || !pendingAction || pendingAction.kind !== "restore") return;
    const { entry } = pendingAction;
    setActionBusy(true);

    try {
      const [snapshotFilePath, content] = await restoreSnapshot(entry.id);
      // The snapshot may belong to a different document when the user switched
      // tabs while the confirmation was open. Never write it into the current
      // tab in that case.
      if (!activeFilePath || snapshotFilePath !== activeFilePath ||
          filePathRef.current !== activeFilePath || !restoreRef.current) {
        setPendingAction(null);
        setError(
          t("history.restoreWrongFile", {
            defaultValue:
              "This snapshot belongs to {{file}}, which is no longer the active document.",
            file: snapshotFilePath,
          }),
        );
        return;
      }
      restoreRef.current(content);
      setPendingAction(null);
      setNotice(
        t("history.restored", { defaultValue: "Snapshot restored." }),
      );
      closeDiff();
    } catch (err) {
      console.error("Failed to restore:", err);
      setPendingAction(null);
      setError(
        withDetails(
          t("history.restoreFailed", {
            defaultValue: "Could not restore the snapshot.",
          }),
          err,
        ),
      );
    } finally {
      setActionBusy(false);
    }
  }, [activeFilePath, closeDiff, onRestoreContent, pendingAction, t]);

  const handleDeleteSnapshot = useCallback(async () => {
    if (!pendingAction || pendingAction.kind !== "delete") return;
    const { entry } = pendingAction;
    setActionBusy(true);

    try {
      await deleteSnapshot(entry.id);
      setPendingAction(null);
      if (selectedEntry?.id === entry.id) closeDiff();
      await loadHistory();
    } catch (err) {
      console.error("Failed to delete snapshot:", err);
      setPendingAction(null);
      setError(
        withDetails(
          t("history.deleteFailed", {
            defaultValue: "Could not delete the snapshot.",
          }),
          err,
        ),
      );
    } finally {
      setActionBusy(false);
    }
  }, [closeDiff, loadHistory, pendingAction, selectedEntry?.id, t]);

  const handleSaveManualSnapshot = useCallback(async () => {
    if (!activeFilePath || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const filePath = activeFilePath;
      const result = await saveHistorySnapshot(filePath, currentContent, {
        summary: t("history.manualSnapshot", {
          defaultValue: "Manual snapshot",
        }),
        isManual: true,
      });
      if (filePath !== filePathRef.current) return;
      setNotice(
        result === HISTORY_NO_CHANGE
          ? t("history.noChange", {
              defaultValue: "No changes since the last snapshot.",
            })
          : t("history.saved", { defaultValue: "Snapshot saved." }),
      );
      await loadHistory();
    } catch (err) {
      console.error("Failed to save snapshot:", err);
      setNotice(null);
      setError(
        withDetails(
          t("history.saveFailed", {
            defaultValue: "Could not save the snapshot.",
          }),
          err,
        ),
      );
    } finally {
      setSaving(false);
    }
  }, [activeFilePath, currentContent, loadHistory, saving, t]);

  const formatDate = useCallback(
    (dateStr: string) => {
      const date = parseHistoryTimestamp(dateStr);
      if (!date) return dateStr;
      const diffMs = Date.now() - date.getTime();

      // Clock skew between stored data and the machine can make a snapshot
      // look "in the future"; treat that as just now instead of "-1m ago".
      if (diffMs < 60_000) return t("history.justNow");
      if (diffMs < 3_600_000)
        return t("history.minutesAgo", {
          count: Math.floor(diffMs / 60_000),
        });
      if (diffMs < 86_400_000)
        return t("history.hoursAgo", {
          count: Math.floor(diffMs / 3_600_000),
        });
      return date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    },
    [t],
  );

  const fileName = activeFilePath
    ? activeFilePath.split(/[/\\]/).pop() || activeFilePath
    : null;

  const title = t("sidebar.history", { defaultValue: "History" });
  const closeLabel = t("history.closeDiff", {
    defaultValue: "Close changes view",
  });

  if (!activeFilePath) {
    return (
      <Stack align="center" justify="center" h="100%" gap="sm" p="md">
        <FontAwesomeIcon
          icon={faHistory}
          size="2x"
          aria-hidden="true"
          style={{ opacity: 0.3 }}
        />
        <Text size="sm" c="dimmed" ta="center">
          {t("history.noFileSelected", {
            defaultValue: "Open a document to see its history.",
          })}
        </Text>
      </Stack>
    );
  }

  const changedLines = diffResult
    ? diffResult.changes.filter((change) => change.tag !== "equal")
    : [];
  const visibleChanges = changedLines.slice(0, MAX_DIFF_ROWS);
  const hiddenChangeCount = changedLines.length - visibleChanges.length;

  return (
    <Stack gap="sm" p="sm" h="100%" style={{ overflow: "hidden" }}>
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <FontAwesomeIcon icon={faHistory} aria-hidden="true" />
          <Text size="sm" fw={500}>
            {title}
          </Text>
        </Group>
        <Tooltip
          label={t("history.saveSnapshot", {
            defaultValue: "Save snapshot",
          })}
        >
          <ActionIcon
            type="button"
            variant="subtle"
            size="sm"
            loading={saving}
            disabled={!activeFilePath}
            aria-label={t("history.saveSnapshot", {
              defaultValue: "Save snapshot",
            })}
            onClick={() => void handleSaveManualSnapshot()}
          >
            <FontAwesomeIcon icon={faClock} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      </Group>

      <Text size="xs" c="dimmed" lineClamp={1}>
        <FontAwesomeIcon
          icon={faFileAlt}
          aria-hidden="true"
          style={{ marginRight: 4 }}
        />
        {fileName}
      </Text>

      {error && (
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Text size="xs" c="var(--app-danger)" role="alert" style={{ flex: 1 }}>
            {error}
          </Text>
          <ActionIcon
            type="button"
            size="xs"
            variant="subtle"
            aria-label={t("history.dismissError", {
              defaultValue: "Dismiss message",
            })}
            onClick={() => setError(null)}
          >
            <FontAwesomeIcon icon={faTimes} aria-hidden="true" />
          </ActionIcon>
        </Group>
      )}

      {notice && (
        <Text size="xs" c="dimmed" role="status" aria-live="polite">
          {notice}
        </Text>
      )}

      <ScrollArea
        style={{ flex: 1, minHeight: 0 }}
        aria-label={t("history.snapshots", {
          defaultValue: "Snapshots",
        })}
      >
        {loading && history.length === 0 ? (
          <Stack align="center" py="md">
            <Loader size="sm" aria-label={t("history.loading")} />
          </Stack>
        ) : history.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center" py="md">
            {t("history.empty", {
              defaultValue: "No snapshots yet. Save the file to create one.",
            })}
          </Text>
        ) : (
          <Stack gap={4}>
            {history.map((entry) => {
              const isSelected = selectedEntry?.id === entry.id;
              const summary = entry.summary?.startsWith("solution.history.")
                ? t(entry.summary, { defaultValue: entry.summary })
                : entry.summary || entry.contentHash.slice(0, 8);
              return (
                <Paper
                  key={entry.id}
                  p="xs"
                  withBorder
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={`${formatDate(entry.createdAt)} — ${
                    summary
                  }`}
                  style={{
                    cursor: "pointer",
                    backgroundColor: isSelected
                      ? "var(--mantine-primary-color-light)"
                      : undefined,
                  }}
                  onClick={() => handleEntryClick(entry)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleEntryClick(entry);
                    }
                  }}
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Box style={{ minWidth: 0 }}>
                      <Group gap={4} wrap="nowrap">
                        <Text size="xs" fw={500}>
                          {formatDate(entry.createdAt)}
                        </Text>
                        {entry.isManualSnapshot && (
                          <Badge size="xs" variant="light" color="var(--app-accent-color)">
                            {t("history.manualBadge", {
                              defaultValue: "Manual",
                            })}
                          </Badge>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {summary}
                      </Text>
                    </Box>
                    <ActionIcon
                      type="button"
                      variant="subtle"
                      size="xs"
                      color="var(--app-danger)"
                      aria-label={t("history.deleteSnapshotLabel", {
                        defaultValue: "Delete snapshot",
                      })}
                      onClick={(event) => {
                        // The card itself opens the diff; deleting must not.
                        event.stopPropagation();
                        event.preventDefault();
                        setPendingAction({ kind: "delete", entry });
                      }}
                    >
                      <FontAwesomeIcon icon={faTrash} aria-hidden="true" />
                    </ActionIcon>
                  </Group>
                </Paper>
              );
            })}
          </Stack>
        )}
      </ScrollArea>

      {selectedEntry && (
        <Stack gap="xs" style={{ flex: 1, minHeight: 0 }}>
          <Group justify="space-between" wrap="nowrap">
            <Text size="xs" fw={500} lineClamp={1}>
              {t("history.changesFrom", {
                defaultValue: "Changes from {{date}}",
                date: formatDate(selectedEntry.createdAt),
              })}
            </Text>
            <Group gap="xs" wrap="nowrap">
              <Button
                type="button"
                size="xs"
                variant="light"
                leftSection={<FontAwesomeIcon icon={faUndo} aria-hidden="true" />}
                disabled={diffLoading || !onRestoreContent}
                onClick={() =>
                  setPendingAction({ kind: "restore", entry: selectedEntry })
                }
              >
                {t("history.restore", { defaultValue: "Restore" })}
              </Button>
              <ActionIcon
                type="button"
                variant="subtle"
                size="sm"
                aria-label={closeLabel}
                onClick={closeDiff}
              >
                <FontAwesomeIcon icon={faTimes} aria-hidden="true" />
              </ActionIcon>
            </Group>
          </Group>

          {diffLoading ? (
            <Stack align="center" py="md">
              <Loader size="sm" aria-label={t("history.loadingDiff")} />
            </Stack>
          ) : diffError ? (
            <Text size="xs" c="var(--app-danger)" role="alert">
              {diffError}
            </Text>
          ) : diffResult ? (
            <>
              <Group gap="xs">
                <Badge
                  size="xs"
                  color="var(--app-success)"
                  leftSection={<FontAwesomeIcon icon={faPlus} aria-hidden="true" />}
                >
                  {diffResult.stats.additions}
                </Badge>
                <Badge
                  size="xs"
                  color="var(--app-danger)"
                  leftSection={<FontAwesomeIcon icon={faMinus} aria-hidden="true" />}
                >
                  {diffResult.stats.deletions}
                </Badge>
              </Group>

              <ScrollArea style={{ flex: 1, minHeight: 0 }}>
                {visibleChanges.length === 0 ? (
                  <Text size="xs" c="dimmed">
                    {t("history.identical", {
                      defaultValue: "This snapshot matches the current document.",
                    })}
                  </Text>
                ) : (
                  <Code
                    block
                    component="ol"
                    style={{
                      fontSize: 11,
                      whiteSpace: "pre-wrap",
                      listStyle: "none",
                      margin: 0,
                      paddingLeft: 0,
                    }}
                  >
                    {visibleChanges.map((change, index) => (
                      <li key={index}>
                        <span
                          aria-hidden="true"
                          style={{
                            color:
                              change.tag === "insert"
                                ? "var(--app-success)"
                                : "var(--app-danger)",
                            userSelect: "none",
                          }}
                        >
                          {change.tag === "insert" ? "+ " : "- "}
                        </span>
                        <span>
                          <span style={VISUALLY_HIDDEN}>
                            {change.tag === "insert"
                              ? t("history.addedLine", {
                                  defaultValue: "Added: ",
                                })
                              : t("history.removedLine", {
                                  defaultValue: "Removed: ",
                                })}
                          </span>
                          {change.content}
                        </span>
                      </li>
                    ))}
                  </Code>
                )}
                {hiddenChangeCount > 0 && (
                  <Text size="xs" c="dimmed" mt="xs">
                    {t("history.moreChanges", {
                      defaultValue:
                        "… and {{count}} more changed lines not shown.",
                      count: hiddenChangeCount,
                    })}
                  </Text>
                )}
              </ScrollArea>
            </>
          ) : null}
        </Stack>
      )}

      <Modal
        opened={pendingAction !== null}
        onClose={() => {
          if (!actionBusy) setPendingAction(null);
        }}
        title={
          pendingAction?.kind === "delete"
            ? t("history.deleteTitle", { defaultValue: "Delete snapshot" })
            : t("history.restoreTitle", { defaultValue: "Restore snapshot" })
        }
        size="sm"
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {pendingAction?.kind === "delete"
              ? t("history.deleteConfirm", {
                  defaultValue: "Delete this snapshot permanently?",
                })
              : t("history.restoreConfirm", {
                  defaultValue:
                    "Restore this version? The document's current content will be replaced. You can undo the change in the editor.",
                })}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={actionBusy}
              onClick={() => setPendingAction(null)}
            >
              {t("history.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              type="button"
              size="xs"
              color={pendingAction?.kind === "delete" ? "red" : "blue"}
              loading={actionBusy}
              onClick={() =>
                void (pendingAction?.kind === "delete"
                  ? handleDeleteSnapshot()
                  : handleRestore())
              }
            >
              {pendingAction?.kind === "delete"
                ? t("history.delete", { defaultValue: "Delete" })
                : t("history.restore", { defaultValue: "Restore" })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
};
