import { useMemo } from "react";
import {
  Box,
  Button,
  Card,
  Group,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFileCode,
  faFolderOpen,
  faLock,
  faStar,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import {
  BUILTIN_PREAMBLES,
  preambleResourceLabel,
} from "../../data/preambles";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import {
  AUTO_PREAMBLE_ID,
  buildPreambleUsage,
  mergeResources,
} from "./usePreambleLibrary";

export interface PreambleSidebarPanelProps {
  onOpenLibrary: (id?: string) => void;
}

export const PreambleSidebarPanel = ({
  onOpenLibrary,
}: PreambleSidebarPanelProps) => {
  const { t } = useTranslation();
  const loaded = useDatabaseStore((state) => state.allLoadedResources);
  const current = useDatabaseStore((state) => state.resources);
  const defaultPreambleId = useSettingsStore(
    (state) => state.settings.compilation.defaultFilePreamble ||
      AUTO_PREAMBLE_ID,
  );

  const resources = useMemo(
    () => mergeResources(loaded, current),
    [loaded, current],
  );
  const { counts } = useMemo(() => buildPreambleUsage(resources), [resources]);
  const userPreambles = useMemo(
    () =>
      resources
        .filter((resource) => resource.kind === "preamble")
        .sort((a, b) =>
          preambleResourceLabel(a).localeCompare(preambleResourceLabel(b)),
        ),
    [resources],
  );

  const Row = ({
    id,
    label,
    isDefault,
    icon,
    count,
  }: {
    id: string;
    label: string;
    isDefault: boolean;
    icon: typeof faFileCode;
    count: number;
  }) => (
    <UnstyledButton
      onClick={() => onOpenLibrary(id)}
      style={{
        display: "block",
        width: "100%",
        padding: "5px 6px",
        borderRadius: 6,
      }}
      styles={{ root: { "&:hover": { background: "var(--mantine-color-default-hover)" } } }}
    >
      <Group gap={6} wrap="nowrap">
        <Box c="dimmed" style={{ width: 14, display: "flex" }}>
          <FontAwesomeIcon icon={icon} size="xs" />
        </Box>
        <Text size="xs" truncate style={{ flex: 1, minWidth: 0 }}>
          {label}
        </Text>
        {isDefault && (
          <Box c="var(--app-warning)" style={{ display: "flex" }}>
            <FontAwesomeIcon icon={faStar} size="xs" />
          </Box>
        )}
        {count > 0 && (
          <Text size="xs" c="dimmed">
            {count}
          </Text>
        )}
      </Group>
    </UnstyledButton>
  );

  return (
    <Stack h="100%" gap="sm" p="xs" style={{ overflow: "hidden" }}>
      <Card withBorder p="sm" radius="md">
        <Stack gap="xs">
          <Group justify="space-between" wrap="nowrap">
            <Group gap="xs" wrap="nowrap">
              <FontAwesomeIcon icon={faFileCode} />
              <Text size="sm" fw={600}>
                {t("preambles.title", { defaultValue: "Preambles" })}
              </Text>
            </Group>
            <Tooltip
              label={t("preambles.openLibrary", {
                defaultValue: "Open the preamble library",
              })}
            >
              <UnstyledButton
                aria-label={t("preambles.openLibrary", {
                  defaultValue: "Open the preamble library",
                })}
                onClick={() => onOpenLibrary()}
              >
                <FontAwesomeIcon icon={faFolderOpen} />
              </UnstyledButton>
            </Tooltip>
          </Group>
          <Text size="xs" c="dimmed">
            {t("preambles.sidebarDescription", {
              defaultValue: "Preview Auto and built-in templates, or edit your saved preambles.",
            })}
          </Text>
        </Stack>
      </Card>

      <ScrollArea style={{ flex: 1, minHeight: 0 }} type="hover" offsetScrollbars>
        <Stack gap={2}>
          <Text size="xs" fw={700} c="dimmed" tt="uppercase" px={6}>
            {t("preambles.generatedGroup", { defaultValue: "Generated" })}
          </Text>
          <Row
            id={AUTO_PREAMBLE_ID}
            label={t("preambles.autoLabel", { defaultValue: "Auto (fragment)" })}
            isDefault={defaultPreambleId === AUTO_PREAMBLE_ID}
            icon={faWandMagicSparkles}
            count={counts.get(AUTO_PREAMBLE_ID) ?? 0}
          />

          <Text size="xs" fw={700} c="dimmed" tt="uppercase" px={6} mt="xs">
            {t("preambles.builtinGroup", { defaultValue: "Built-in" })}
          </Text>
          {BUILTIN_PREAMBLES.map((template) => (
            <Row
              key={template.id}
              id={template.id}
            label={t(`preambles.templates.${template.id.slice("builtin:".length)}.label`, { defaultValue: template.label })}
              isDefault={defaultPreambleId === template.id}
              icon={faLock}
              count={counts.get(template.id) ?? 0}
            />
          ))}

          <Text size="xs" fw={700} c="dimmed" tt="uppercase" px={6} mt="xs">
            {t("preambles.userGroup", { defaultValue: "My preambles" })}
          </Text>
          {userPreambles.map((resource) => (
            <Row
              key={resource.id}
              id={resource.id}
              label={preambleResourceLabel(resource)}
              isDefault={defaultPreambleId === resource.id}
              icon={faFileCode}
              count={counts.get(resource.id) ?? 0}
            />
          ))}
          {userPreambles.length === 0 && (
            <Text size="xs" c="dimmed" px={6}>
              {t("preambles.emptyUserList", {
                defaultValue:
                  "No saved preambles yet. Create one from a built-in template.",
              })}
            </Text>
          )}
        </Stack>
      </ScrollArea>

      <Button
        size="xs"
        variant="light"
        fullWidth
        leftSection={<FontAwesomeIcon icon={faFolderOpen} />}
        onClick={() => onOpenLibrary()}
      >
        {t("preambles.openLibrary", {
          defaultValue: "Open the preamble library",
        })}
      </Button>
    </Stack>
  );
};
