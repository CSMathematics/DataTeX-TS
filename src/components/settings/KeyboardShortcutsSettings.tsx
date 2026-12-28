import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Stack,
  Title,
  Text,
  Table,
  Badge,
  Button,
  Modal,
  Group,
  ActionIcon,
  Kbd,
  Box,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faRotateLeft, faEdit } from "@fortawesome/free-solid-svg-icons";
import { useSettings } from "../../hooks/useSettings";
import { getShortcutFromEvent } from "../../utils/ShortcutUtils";

interface ShortcutDef {
  id: string;
  description: string;
  category: string;
  defaultKeys: string;
}

const SHORTCUT_DEFINITIONS: ShortcutDef[] = [
  // General
  {
    id: "file.save",
    category: "General",
    description: "Save current file",
    defaultKeys: "Ctrl+S",
  },
  {
    id: "file.saveAll",
    category: "General",
    description: "Save all files",
    defaultKeys: "Ctrl+Shift+S",
  },
  {
    id: "file.closeTab",
    category: "General",
    description: "Close current tab",
    defaultKeys: "Ctrl+W",
  },
  {
    id: "file.newTemplate",
    category: "General",
    description: "New file from template",
    defaultKeys: "Ctrl+Shift+N",
  },
  {
    id: "start.newDatabase",
    category: "General",
    description: "Create a new database",
    defaultKeys: "Ctrl+Alt+N",
  },
  {
    id: "start.openFolderAsDatabase",
    category: "General",
    description: "Open a folder as a database",
    defaultKeys: "Ctrl+Alt+O",
  },
  {
    id: "view.openSettings",
    category: "General",
    description: "Open Settings",
    defaultKeys: "Ctrl+,",
  },

  // Editor
  {
    id: "editor.toggleSolution",
    category: "Editor",
    description: "Toggle solution mode",
    defaultKeys: "Ctrl+Alt+S",
  },
  {
    id: "editor.find",
    category: "Editor",
    description: "Find in file",
    defaultKeys: "Ctrl+F",
  },
  {
    id: "editor.replace",
    category: "Editor",
    description: "Find and replace",
    defaultKeys: "Ctrl+H",
  },

  // Compilation
  {
    id: "compilation.build",
    category: "Compilation",
    description: "Compile current document",
    defaultKeys: "F5",
  },

  // Navigation
  {
    id: "view.toggleSidebar",
    category: "Navigation",
    description: "Toggle sidebar",
    defaultKeys: "Ctrl+B",
  },
];

export const KeyboardShortcutsSettings: React.FC = () => {
  const { settings, updateShortcut, resetShortcuts } = useSettings();
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recordedKeys, setRecordedKeys] = useState<string | null>(null);

  // Group definitions by category
  const groupedShortcuts = useMemo(() => {
    return SHORTCUT_DEFINITIONS.reduce((acc, def) => {
      // Translate category
      // We map the hardcoded categories "General", "Editor", "Compilation", "Navigation"
      // to our translation keys
      const categoryKey = def.category.toLowerCase(); // general, editor, compilation, navigation
      // Note: "Navigation" in definition -> "navigation" key

      const translatedCategory = t(
        `settings.shortcuts.categories.${categoryKey}`,
        { defaultValue: def.category }
      );

      if (!acc[translatedCategory]) acc[translatedCategory] = [];
      acc[translatedCategory].push(def);
      return acc;
    }, {} as Record<string, ShortcutDef[]>);
  }, [t]);

  // Handle key recording. Listen in the capture phase so the app-wide
  // shortcut handler does not run the action being recorded.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!editingId) return;
      e.preventDefault();
      e.stopImmediatePropagation();

      // Ignore single modifier presses
      if (["Control", "Shift", "Alt", "Meta", "CapsLock"].includes(e.key)) {
        return;
      }

      const shortcut = getShortcutFromEvent(e);
      setRecordedKeys(shortcut);
    };

    if (editingId) {
      window.addEventListener("keydown", handleKeyDown, true);
    }

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [editingId]);

  const conflict = recordedKeys && SHORTCUT_DEFINITIONS.find((item) =>
    item.id !== editingId && (settings.shortcuts[item.id] || item.defaultKeys) === recordedKeys);
  const needsModifier = editingId === "editor.toggleSolution" && recordedKeys &&
    !/^(?:Ctrl\+|Meta\+|Alt\+|F\d+$)/.test(recordedKeys);
  const warning = conflict
    ? t("settings.shortcuts.editModal.conflict", {
        action: t(`settings.shortcuts.actions.${conflict.id}.description`, { defaultValue: conflict.description }),
      })
    : needsModifier ? t("settings.shortcuts.editModal.modifier") : null;

  const handleSaveShortcut = () => {
    if (editingId && recordedKeys && !warning) {
      updateShortcut(editingId, recordedKeys);
      setEditingId(null);
      setRecordedKeys(null);
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setRecordedKeys(null);
  };

  const handleResetOne = (id: string, defaultKeys: string) => {
    updateShortcut(id, defaultKeys);
  };

  const renderKey = (keyString: string) => {
    if (!keyString) return null;
    return keyString.split("+").map((k, i) => (
      <Kbd key={i} size="xs" mr={4}>
        {k}
      </Kbd>
    ));
  };

  const activeDefinition = SHORTCUT_DEFINITIONS.find((d) => d.id === editingId);
  const activeDescription = activeDefinition
    ? t(`settings.shortcuts.actions.${activeDefinition.id}.description`, {
        defaultValue: activeDefinition.description,
      })
    : "";

  return (
    <Stack gap="md" maw={800}>
      <Group justify="space-between">
        <div>
          <Title order={4}>{t("settings.shortcuts.title")}</Title>
          <Text size="sm" c="dimmed">
            {t("settings.shortcuts.description")}
          </Text>
        </div>
        <Button
          variant="subtle"
          color="var(--app-danger)"
          size="xs"
          leftSection={<FontAwesomeIcon icon={faRotateLeft} />}
          onClick={resetShortcuts}
        >
          {t("settings.shortcuts.resetAll")}
        </Button>
      </Group>

      {Object.entries(groupedShortcuts).map(([category, items]) => (
        <div key={category}>
          <Text size="sm" fw={600} mb="xs" mt="md" tt="uppercase" c="dimmed">
            {category}
          </Text>
          <Table striped highlightOnHover withTableBorder>
            <Table.Tbody>
              {items.map((def) => {
                const currentKeys =
                  settings.shortcuts?.[def.id] || def.defaultKeys;
                const isCustom = currentKeys !== def.defaultKeys;
                const description = t(`settings.shortcuts.actions.${def.id}.description`, {
                  defaultValue: def.description,
                });

                return (
                  <Table.Tr key={def.id}>
                    <Table.Td width="40%">
                      <Text size="sm">{description}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        {renderKey(currentKeys)}
                        {isCustom && (
                          <Badge size="xs" variant="dot" color="var(--app-warning)">
                            {t("settings.shortcuts.modified")}
                          </Badge>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td width={80}>
                      <Group gap={4} justify="flex-end">
                        <ActionIcon
                          variant="subtle"
                          size="sm"
                          onClick={() => setEditingId(def.id)}
                          title={t("settings.shortcuts.edit")}
                        >
                          <FontAwesomeIcon icon={faEdit} />
                        </ActionIcon>
                        {isCustom && (
                          <ActionIcon
                            variant="subtle"
                            size="sm"
                            color="var(--app-danger)"
                            onClick={() =>
                              handleResetOne(def.id, def.defaultKeys)
                            }
                            title={t("settings.shortcuts.reset")}
                          >
                            <FontAwesomeIcon icon={faRotateLeft} />
                          </ActionIcon>
                        )}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </div>
      ))}

      {/* Editing Modal */}
      <Modal
        opened={!!editingId}
        onClose={handleCancelEdit}
        title={t("settings.shortcuts.editModal.title")}
        centered
      >
        <Stack align="center" py="md">
          <Text>{t("settings.shortcuts.editModal.instruction")}</Text>
          <Text fw={700} size="lg">
            {activeDescription}
          </Text>

          <Box
            p="xl"
            style={{
              border: "2px dashed var(--mantine-color-default-border)",
              borderRadius: 8,
              minWidth: 200,
              textAlign: "center",
              backgroundColor: "var(--mantine-color-default-hover)",
            }}
          >
            {recordedKeys ? (
              <Group justify="center">{renderKey(recordedKeys)}</Group>
            ) : (
              <Text c="dimmed" fs="italic">
                {t("settings.shortcuts.editModal.listening")}
              </Text>
            )}
          </Box>

          {warning && <Text size="sm" c="var(--app-danger)" role="alert">{warning}</Text>}
          <Group mt="md">
            <Button variant="default" onClick={handleCancelEdit}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={handleSaveShortcut}
              disabled={!recordedKeys || !!warning}
              color="var(--app-accent-color)"
            >
              {t("settings.shortcuts.editModal.save")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
};
