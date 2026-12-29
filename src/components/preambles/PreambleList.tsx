import { useMemo, useState, type ReactNode } from "react";
import {
  Badge,
  Box,
  Button,
  Group,
  ScrollArea,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFileCode,
  faLock,
  faMagnifyingGlass,
  faStar,
  faWandMagicSparkles,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import type { PreambleEntry } from "./usePreambleLibrary";

export interface PreambleListProps {
  autoEntry: PreambleEntry;
  builtinEntries: PreambleEntry[];
  userEntries: PreambleEntry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  status: "loading" | "ready" | "error";
  onRetry: () => void;
}

const EntryIcon = ({ entry }: { entry: PreambleEntry }) => {
  if (entry.kind === "auto") return <FontAwesomeIcon icon={faWandMagicSparkles} />;
  if (entry.kind === "builtin") return <FontAwesomeIcon icon={faLock} />;
  return <FontAwesomeIcon icon={faFileCode} />;
};

const matches = (entry: PreambleEntry, query: string): boolean => {
  if (!query) return true;
  const haystack = [entry.label, entry.path, entry.collection, entry.description]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
};

interface EntryRowProps {
  entry: PreambleEntry;
  selected: boolean;
  onSelect: () => void;
  defaultLabel: string;
  usedByLabel: (count: number) => string;
}

const EntryRow = ({
  entry,
  selected,
  onSelect,
  defaultLabel,
  usedByLabel,
}: EntryRowProps) => (
  <UnstyledButton
    onClick={onSelect}
    aria-current={selected ? "true" : undefined}
    title={entry.label}
    aria-label={[
      entry.label,
      entry.isDefault ? defaultLabel : null,
      entry.usageCount ? usedByLabel(entry.usageCount) : null,
    ].filter(Boolean).join(", ")}
    style={{
      display: "block",
      width: "100%",
      padding: "7px 8px",
      minHeight: 34,
      borderRadius: 6,
      background: selected ? "var(--mantine-primary-color-light)" : undefined,
      color: selected ? "var(--mantine-primary-color-light-color)" : undefined,
    }}
  >
    <Group gap={6} wrap="nowrap">
      <Box c="dimmed" style={{ width: 14, display: "flex" }}>
        <EntryIcon entry={entry} />
      </Box>
      <Text size="sm" truncate style={{ flex: 1, minWidth: 0 }}>
        {entry.label}
      </Text>
      {entry.isDefault && (
        <Tooltip label={defaultLabel}>
          <Box c="var(--app-warning)" style={{ display: "flex" }}>
            <FontAwesomeIcon icon={faStar} size="xs" />
          </Box>
        </Tooltip>
      )}
      {entry.usageCount > 0 && (
        <Tooltip label={usedByLabel(entry.usageCount)}>
          <Badge size="xs" variant="light" color="var(--app-text-muted)" px={5}>
            {entry.usageCount}
          </Badge>
        </Tooltip>
      )}
    </Group>
  </UnstyledButton>
);

const GroupLabel = ({ children }: { children: ReactNode }) => (
  <Text component="h3" size="xs" fw={600} c="dimmed" mt="sm" mb={4} px={8}>
    {children}
  </Text>
);

export const PreambleList = ({
  autoEntry,
  builtinEntries,
  userEntries,
  selectedId,
  onSelect,
  status,
  onRetry,
}: PreambleListProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const rowLabels = {
    defaultLabel: t("preambles.isDefault", {
      defaultValue: "Default for new files",
    }),
    usedByLabel: (count: number) =>
      t("preambles.usedByCount", {
        count,
        defaultValue: "Used by {{count}} file(s)",
      }),
  };

  const filtered = useMemo(() => {
    const needle = query.trim();
    const keep = (entry: PreambleEntry) => matches(entry, needle);
    const auto = keep(autoEntry) ? [autoEntry] : [];
    return {
      auto,
      builtin: builtinEntries.filter(keep),
      user: userEntries.filter(keep),
    };
  }, [autoEntry, builtinEntries, userEntries, query]);

  const hasResults = filtered.auto.length + filtered.builtin.length + filtered.user.length > 0;
  return (
    <Box
      h="100%"
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        background: "var(--app-panel-bg)",
      }}
    >
      <Box px="xs" pt="xs" pb={4}>
        <TextInput
          size="sm"
          label={t("preambles.search", {
            defaultValue: "Search preambles",
          })}
          leftSection={<FontAwesomeIcon icon={faMagnifyingGlass} size="xs" />}
          rightSection={
            query ? (
              <UnstyledButton
                aria-label={t("common.clear", { defaultValue: "Clear" })}
                onClick={() => setQuery("")}
                style={{ minWidth: 24, minHeight: 26 }}
              >
                <FontAwesomeIcon icon={faXmark} size="xs" />
              </UnstyledButton>
            ) : undefined
          }
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </Box>

      <ScrollArea style={{ flex: 1, minHeight: 0 }} type="hover" offsetScrollbars>
        <Box px={4} pb="md">
          {filtered.auto.length > 0 && (
            <>
              <GroupLabel>
                {t("preambles.generatedGroup", {
                  defaultValue: "Generated",
                })}
              </GroupLabel>
              {filtered.auto.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  selected={entry.id === selectedId}
                  onSelect={() => onSelect(entry.id)}
                  {...rowLabels}
                />
              ))}
            </>
          )}

          {filtered.builtin.length > 0 && (
            <>
              <GroupLabel>
                {t("preambles.builtinGroup", {
                  defaultValue: "Built-in",
                })}
              </GroupLabel>
              {filtered.builtin.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  selected={entry.id === selectedId}
                  onSelect={() => onSelect(entry.id)}
                  {...rowLabels}
                />
              ))}
            </>
          )}

          {(filtered.user.length > 0 || !query.trim()) && (
            <GroupLabel>{t("preambles.userGroup", { defaultValue: "My preambles" })}</GroupLabel>
          )}
          {filtered.user.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              selected={entry.id === selectedId}
              onSelect={() => onSelect(entry.id)}
              {...rowLabels}
            />
          ))}
          {status === "loading" && (
            <Text size="sm" role="status" p="xs">{t("preambles.loadingCatalog", { defaultValue: "Loading library preambles…" })}</Text>
          )}
          {status === "error" && (
            <Box p="xs">
              <Text size="sm" role="status">{t("preambles.catalogError", { defaultValue: "Some library preambles could not be loaded." })}</Text>
              <Button size="compact-sm" variant="subtle" onClick={onRetry}>{t("preambles.retry", { defaultValue: "Retry" })}</Button>
            </Box>
          )}
          {status === "ready" && !filtered.user.length && !query.trim() && (
            <Text size="sm" c="dimmed" p="xs">{t("preambles.emptyUserList", { defaultValue: "No saved preambles yet. Create one from a built-in template." })}</Text>
          )}
          {status === "ready" && !hasResults && (
            <Text size="sm" role="status" p="xs">{t("preambles.noMatches", { defaultValue: "No preamble matches." })}</Text>
          )}
        </Box>
      </ScrollArea>
    </Box>
  );
};
