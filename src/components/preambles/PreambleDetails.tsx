import { useState } from "react";
import { Badge, Button, Group, ScrollArea, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import type { PreambleEntry } from "./usePreambleLibrary";

export const preambleFileLabel = (resource: Resource) =>
  resource.title?.trim() || resource.path.split(/[\\/]/).pop() || resource.path;

const actionStyles = {
  root: { maxWidth: "100%", height: "auto", minHeight: 28, paddingBlock: 4 },
  label: { whiteSpace: "normal", textAlign: "left", lineHeight: 1.25 },
} as const;

export function PreambleDetails({
  entry, busy, onSetDefault, onDuplicate, onRename, onRemove, onOpenResource,
}: {
  entry: PreambleEntry;
  busy: boolean;
  onSetDefault: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onRemove: () => void;
  onOpenResource: (resource: Resource) => void;
}) {
  const { t } = useTranslation();
  const [allFiles, setAllFiles] = useState(false);

  return (
    <ScrollArea h="100%" offsetScrollbars>
      <Stack gap="md" p="md">
        <Stack gap={4}>
          <Group gap="xs">
            <Text fw={600} style={{ overflowWrap: "anywhere" }}>{entry.label}</Text>
            {entry.isDefault && <Badge variant="light">{t("preambles.default", { defaultValue: "Default" })}</Badge>}
          </Group>
          {entry.description && <Text size="sm" c="dimmed">{entry.description}</Text>}
          {entry.collection && <Text size="sm" c="dimmed">{entry.collection}</Text>}
          {entry.path && <Text size="xs" ff="monospace" c="dimmed" style={{ overflowWrap: "anywhere", userSelect: "text" }}>{entry.path}</Text>}
        </Stack>
        <Stack align="flex-start" gap={4}>
          <Text component="h3" fw={600} size="sm">
            {t("preambles.explicitAssignments", { defaultValue: "File assignments ({{count}})", count: entry.usageCount })}
          </Text>
          {!entry.usedBy.length && <Text size="sm" c="dimmed">{t("preambles.noAssignments", { defaultValue: "No explicit assignments." })}</Text>}
          {entry.usedBy.slice(0, allFiles ? undefined : 5).map((resource) => (
            <Button key={resource.id} size="compact-sm" variant="subtle" disabled={busy}
              onClick={() => onOpenResource(resource)} title={resource.path}
              styles={{ root: { maxWidth: "100%" }, label: { display: "block", overflow: "hidden", textOverflow: "ellipsis" } }}>
              {preambleFileLabel(resource)}
            </Button>
          ))}
          {entry.usedBy.length > 5 && (
            <Button size="compact-sm" variant="default" styles={actionStyles}
              aria-expanded={allFiles} onClick={() => setAllFiles(!allFiles)}>
              {allFiles
                ? t("preambles.showFewer", { defaultValue: "Show fewer files" })
                : t("preambles.showAllFiles", { defaultValue: "Show all {{count}} files", count: entry.usedBy.length })}
            </Button>
          )}
        </Stack>
        <Stack align="flex-start" gap="xs" pt="sm" style={{ borderTop: "1px solid var(--app-border-color)" }}>
          {entry.isDefault ? (
            <Text size="sm">{t("preambles.isDefault", { defaultValue: "Default for file fragments" })}</Text>
          ) : (
            <Button variant="default" size="compact-sm" styles={actionStyles} disabled={busy} onClick={onSetDefault}>
              {t("preambles.setDefault", { defaultValue: "Set as compilation default" })}
            </Button>
          )}
          {entry.kind === "user" && (
            <>
              <Button variant="subtle" size="compact-sm" styles={actionStyles} disabled={busy} onClick={onDuplicate}>
                {t("preambles.duplicate", { defaultValue: "Create a copy" })}
              </Button>
              <Button variant="subtle" size="compact-sm" styles={actionStyles} disabled={busy} onClick={onRename}>
                {t("preambles.rename", { defaultValue: "Rename" })}
              </Button>
              <Button variant="subtle" color="var(--app-danger)" size="compact-sm" styles={actionStyles} disabled={busy} onClick={onRemove}>
                {t("preambles.delete", { defaultValue: "Remove from library" })}
              </Button>
            </>
          )}
        </Stack>
      </Stack>
    </ScrollArea>
  );
}
