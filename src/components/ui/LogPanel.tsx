import React, { useMemo, useState } from "react";
import {
  ActionIcon,
  Box,
  Group,
  ScrollArea,
  SegmentedControl,
  Text,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faExclamationCircle,
  faExclamationTriangle,
  faInfoCircle,
  faTimes,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import type { LogEntry } from "../../utils/logParser";

type LogFilter = "all" | "error" | "warning";

interface LogPanelProps {
  entries: LogEntry[];
  onClose: () => void;
  onJump: (line: number, file?: string | null) => void;
}

function fileBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1) || normalized;
}

export const LogPanel: React.FC<LogPanelProps> = ({
  entries,
  onClose,
  onJump,
}) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<LogFilter>("all");

  const { errorCount, warningCount, hasFiles, visibleEntries } = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    let anyFile = false;
    const filtered: LogEntry[] = [];
    for (const entry of entries) {
      if (entry.type === "error") errors += 1;
      else if (entry.type === "warning") warnings += 1;
      if (entry.file) anyFile = true;
      if (filter === "all" || entry.type === filter) filtered.push(entry);
    }
    return {
      errorCount: errors,
      warningCount: warnings,
      hasFiles: anyFile,
      visibleEntries: filtered,
    };
  }, [entries, filter]);

  const gridTemplate = hasFiles
    ? "28px minmax(110px, 180px) 64px 1fr"
    : "28px 64px 1fr";

  const severityLabel = (type: LogEntry["type"]) => {
    if (type === "error") {
      return t("compileLog.severity.error", { defaultValue: "Error" });
    }
    if (type === "warning") {
      return t("compileLog.severity.warning", { defaultValue: "Warning" });
    }
    return t("compileLog.severity.info", { defaultValue: "Info" });
  };

  return (
    <Box
      h="100%"
      className="log-panel"
      role="region"
      aria-label={t("compileLog.title", { defaultValue: "Compilation Log" })}
    >
      <Group justify="space-between" wrap="nowrap" className="log-panel__header">
        <Group gap="xs" wrap="nowrap">
          <Text size="xs" fw={700} c="var(--app-text)">
            {t("compileLog.title", { defaultValue: "Compilation Log" })}
          </Text>
          <SegmentedControl
            size="xs"
            value={filter}
            onChange={(value) => setFilter(value as LogFilter)}
            data={[
              {
                value: "all",
                label: t("compileLog.filterAll", {
                  count: entries.length,
                  defaultValue: "All ({{count}})",
                }),
              },
              {
                value: "error",
                label: t("compileLog.filterErrors", {
                  count: errorCount,
                  defaultValue: "Errors ({{count}})",
                }),
              },
              {
                value: "warning",
                label: t("compileLog.filterWarnings", {
                  count: warningCount,
                  defaultValue: "Warnings ({{count}})",
                }),
              },
            ]}
          />
        </Group>

        <Tooltip label={t("compileLog.close", { defaultValue: "Close log panel" })}>
          <ActionIcon
            size="sm"
            miw={24}
            mih={24}
            variant="subtle"
            color="var(--app-text)"
            onClick={onClose}
            aria-label={t("compileLog.close", {
              defaultValue: "Close log panel",
            })}
          >
            <FontAwesomeIcon icon={faTimes} size="xs" />
          </ActionIcon>
        </Tooltip>
      </Group>

      <Box
        className="log-panel__cols"
        style={{ gridTemplateColumns: gridTemplate }}
        aria-hidden="true"
      >
        <span />
        {hasFiles ? (
          <Text size="xs" fw={600} c="var(--app-text-muted)">
            {t("compileLog.file", { defaultValue: "File" })}
          </Text>
        ) : null}
        <Text size="xs" fw={600} c="var(--app-text-muted)">
          {t("compileLog.line", { defaultValue: "Line" })}
        </Text>
        <Text size="xs" fw={600} c="var(--app-text-muted)">
          {t("compileLog.message", { defaultValue: "Message" })}
        </Text>
      </Box>

      <ScrollArea style={{ flex: 1, minHeight: 0 }}>
        {visibleEntries.length === 0 ? (
          <Text size="xs" c="var(--app-text-muted)" ta="center" py="lg">
            {entries.length === 0
              ? t("compileLog.empty", {
                  defaultValue: "No errors or warnings found.",
                })
              : t("compileLog.emptyFiltered", {
                  defaultValue: "No entries match this filter.",
                })}
          </Text>
        ) : (
          <Box role="list">
            {visibleEntries.map((entry, index) => {
              const canJump = entry.line > 0 || Boolean(entry.file);
              const fileName = entry.file ? fileBasename(entry.file) : "";
              const labelParts = [severityLabel(entry.type)];
              if (entry.file) labelParts.push(entry.file);
              if (entry.line > 0) {
                labelParts.push(
                  t("compileLog.lineLabel", {
                    line: entry.line,
                    defaultValue: "line {{line}}",
                  }),
                );
              }
              labelParts.push(entry.message);

              const content = (
                <>
                  <Box
                    className="log-panel__icon"
                    aria-hidden="true"
                  >
                    {entry.type === "error" ? (
                      <FontAwesomeIcon
                        icon={faExclamationCircle}
                        style={{ color: "var(--app-danger)" }}
                      />
                    ) : entry.type === "warning" ? (
                      <FontAwesomeIcon
                        icon={faExclamationTriangle}
                        style={{ color: "var(--app-warning)" }}
                      />
                    ) : (
                      <FontAwesomeIcon
                        icon={faInfoCircle}
                        style={{ color: "var(--app-info)" }}
                      />
                    )}
                  </Box>
                  {hasFiles ? (
                    <Tooltip label={entry.file ?? ""} disabled={!entry.file} openDelay={300}>
                      <Text
                        component="span"
                        size="xs"
                        c="var(--app-text-muted)"
                        truncate
                        style={{ fontFamily: "monospace", minWidth: 0 }}
                      >
                        {fileName || "—"}
                      </Text>
                    </Tooltip>
                  ) : null}
                  <Text
                    component="span"
                    size="xs"
                    c="var(--app-text-muted)"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {entry.line > 0 ? entry.line : "—"}
                  </Text>
                  <Text
                    component="span"
                    size="xs"
                    style={{
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                      fontFamily: "monospace",
                      color: "var(--app-text)",
                      textAlign: "left",
                    }}
                  >
                    {entry.message}
                  </Text>
                </>
              );

              return (
                <Box role="listitem" key={`${entry.type}-${entry.file ?? ""}-${entry.line}-${index}`}>
                  {canJump ? (
                    <button
                      type="button"
                      className="log-panel__row"
                      data-severity={entry.type}
                      style={{ gridTemplateColumns: gridTemplate }}
                      aria-label={labelParts.join(", ")}
                      onClick={() => onJump(entry.line, entry.file)}
                    >
                      {content}
                    </button>
                  ) : (
                    <div
                      className="log-panel__row"
                      data-severity={entry.type}
                      data-static="true"
                      style={{ gridTemplateColumns: gridTemplate }}
                    >
                      {content}
                    </div>
                  )}
                </Box>
              );
            })}
          </Box>
        )}
      </ScrollArea>
    </Box>
  );
};
