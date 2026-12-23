import React, { useState } from "react";
import { ActionIcon, Group, Popover, Text, Tooltip } from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPen, faPlus } from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import { useTagStore } from "../../stores/tagStore";
import { TagChip } from "./TagChip";
import { TagPicker } from "./TagPicker";

interface TagCellEditorProps {
  resourceId: string;
  value: string[];
  onTagClick?: (name: string) => void;
}

/**
 * Database table cell for tags. Chips filter the table; the popover holds the
 * full TagPicker and saves immediately.
 */
export const TagCellEditor: React.FC<TagCellEditorProps> = ({
  resourceId,
  value,
  onTagClick,
}) => {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const setResourceTagsByNames = useTagStore(
    (state) => state.setResourceTagsByNames,
  );
  const tagsByName = useTagStore((state) => state.tagsByName);
  const colorOf = (name: string) =>
    tagsByName().get(name.trim().toLowerCase())?.color || undefined;

  return (
    <Group gap={2} wrap="nowrap" onClick={(event) => event.stopPropagation()}>
      {value.slice(0, 3).map((name) => (
        <TagChip
          key={name}
          name={name}
          color={colorOf(name)}
          onClick={(event) => {
            event.stopPropagation();
            onTagClick?.(name);
          }}
        />
      ))}
      {value.length > 3 && (
        <Tooltip label={value.slice(3).join(", ")}>
          <Text size="10px" c="dimmed">
            +{value.length - 3}
          </Text>
        </Tooltip>
      )}
      <Popover
        opened={opened}
        onChange={setOpened}
        position="bottom-end"
        shadow="md"
        width={300}
        withinPortal
      >
        <Popover.Target>
          <ActionIcon
            size="xs"
            variant="subtle"
            color="var(--app-text-muted)"
            aria-label={t("tags.studio.editTag", { defaultValue: "Edit tags" })}
            onClick={(event) => {
              event.stopPropagation();
              setOpened((prev) => !prev);
            }}
          >
            <FontAwesomeIcon
              icon={value.length === 0 ? faPlus : faPen}
              style={{ width: 10 }}
            />
          </ActionIcon>
        </Popover.Target>
        <Popover.Dropdown
          onClick={(event) => event.stopPropagation()}
          p="xs"
        >
          <TagPicker
            value={value}
            placeholder={t("tags.studio.search", {
              defaultValue: "Search or create tags...",
            })}
            onChange={(names) => {
              void setResourceTagsByNames(resourceId, names);
            }}
          />
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
};
