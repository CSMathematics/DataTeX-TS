import React, { useMemo } from "react";
import { ActionIcon, Group, Menu, Text, Tooltip } from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTag, faXmark } from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import { useTagStore } from "../../stores/tagStore";

interface BulkTagMenuProps {
  selectedIds: string[];
}

export const BulkTagMenu: React.FC<BulkTagMenuProps> = ({ selectedIds }) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const addTags = useTagStore((state) => state.addTagsToResources);
  const removeTags = useTagStore((state) => state.removeTagsFromResources);

  const activeTags = useMemo(
    () => tags.filter((tag) => !tag.archived && !tag.isGroup),
    [tags],
  );
  if (selectedIds.length === 0) return null;

  const addLabel = `${t("tags.bulk.add", { defaultValue: "Add tag" })} (${selectedIds.length})`;
  const removeLabel = t("tags.bulk.remove", { defaultValue: "Remove tag" });

  return (
    <Group gap={4} wrap="nowrap">
      <Menu shadow="md" width={220}>
        <Menu.Target>
          <Tooltip label={addLabel}>
            <ActionIcon
              size="md"
              variant="light"
              aria-label={addLabel}
            >
              <FontAwesomeIcon icon={faTag} style={{ width: 13 }} />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          {activeTags.length === 0 && (
            <Text size="xs" c="dimmed" p={6}>
              {t("tags.empty", { defaultValue: "No tags yet" })}
            </Text>
          )}
          {activeTags.map((tag) => (
            <Menu.Item key={tag.id} onClick={() => void addTags(selectedIds, [tag.id])}>
              <Group gap={6}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: tag.color || "var(--app-icon-muted)",
                  }}
                />
                <Text size="xs">{tag.name}</Text>
              </Group>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      <Menu shadow="md" width={220}>
        <Menu.Target>
          <Tooltip label={removeLabel}>
            <ActionIcon
              size="md"
              variant="subtle"
              color="var(--app-text-muted)"
              aria-label={removeLabel}
            >
              <FontAwesomeIcon icon={faXmark} style={{ width: 13 }} />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          {activeTags.map((tag) => (
            <Menu.Item key={tag.id} onClick={() => void removeTags(selectedIds, [tag.id])}>
              <Group gap={6}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: tag.color || "var(--app-icon-muted)",
                  }}
                />
                <Text size="xs">{tag.name}</Text>
              </Group>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
};
