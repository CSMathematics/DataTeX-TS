import React, { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFolder, faMagnifyingGlass, faStar, faTags } from "@fortawesome/free-solid-svg-icons";
import { useTagStore } from "../../stores/tagStore";
import type { Tag } from "../../types/tags";
import classes from "./TagSidebarPanel.module.css";

interface TagSidebarPanelProps {
  onOpenStudio?: (tagId?: string) => void;
  /** Opens the database table; the tag filter is already set in the store. */
  onFilterTag?: (tag: Tag) => void;
}

export const TagSidebarPanel: React.FC<TagSidebarPanelProps> = ({
  onOpenStudio,
}) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const loading = useTagStore((state) => state.loading);
  const loadTags = useTagStore((state) => state.loadTags);
  const setSelectedTagId = useTagStore((state) => state.setSelectedTagId);
  const [search, setSearch] = useState("");

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const { ungrouped, groupSections } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const usage = (tag: Tag) => tag.total + (tag.bibEntries || 0);
    const sortTags = (list: Tag[]) =>
      list.slice().sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return usage(b) - usage(a) || a.name.localeCompare(b.name);
      });
    const groups = tags.filter((tag) => tag.isGroup && !tag.archived);
    const groupIds = new Set(groups.map((group) => group.id));
    const visibleTags = tags
      .filter((tag) => !tag.isGroup && !tag.archived)
      .filter((tag) => !query || tag.name.toLowerCase().includes(query));
    const ungroupedTags = sortTags(
      visibleTags.filter((tag) => !tag.parentId || !groupIds.has(tag.parentId)),
    );
    const sections = sortTags(groups)
      .map((group) => {
        const children = sortTags(
          visibleTags.filter((tag) => tag.parentId === group.id),
        );
        return { group, children };
      })
      .filter(
        ({ group, children }) =>
          !query ||
          group.name.toLowerCase().includes(query) ||
          children.length > 0,
      );
    return { ungrouped: ungroupedTags, groupSections: sections };
  }, [tags, search]);

  const renderTag = (tag: Tag, indented: boolean) => (
    <UnstyledButton
      key={tag.id}
      className={`${classes.row} ${indented ? classes.rowIndent : ""}`}
      onClick={() => handleOpenStudio(tag.id)}
    >
      {tag.isFavorite && (
        <FontAwesomeIcon
          icon={faStar}
          aria-hidden="true"
          style={{ width: 10, flexShrink: 0, color: "var(--app-warning)" }}
        />
      )}
      <span
        aria-hidden="true"
        style={{
          width: 10,
          height: 10,
          borderRadius: "50%",
          backgroundColor: tag.color || "var(--app-icon-muted)",
          flexShrink: 0,
        }}
      />
      <Box style={{ minWidth: 0, flex: 1 }}>
        <Text size="xs" truncate>
          {tag.name}
        </Text>
      </Box>
      <Badge
        size="xs"
        variant="light"
        color="var(--app-text-muted)"
        style={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}
      >
        {tag.total + tag.bibEntries}
      </Badge>
    </UnstyledButton>
  );

  const handleOpenStudio = (tagId?: string) => {
    if (tagId) {
      setSelectedTagId(tagId);
    }
    onOpenStudio?.(tagId);
  };

  return (
    <Stack gap="xs" p="xs" style={{ height: "100%" }}>
      <TextInput
        size="xs"
        placeholder={t("tags.studio.search", { defaultValue: "Search tags" })}
        aria-label={t("tags.studio.search", { defaultValue: "Search tags" })}
        leftSection={
          <FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 12 }} aria-hidden="true" />
        }
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <Button
        size="xs"
        variant="light"
        leftSection={<FontAwesomeIcon icon={faTags} style={{ width: 12 }} aria-hidden="true" />}
        onClick={() => handleOpenStudio()}
      >
        {t("tags.studio.open", { defaultValue: "Open Tag Studio" })}
      </Button>
      <ScrollArea style={{ flex: 1 }}>
        <Stack gap={2}>
          {ungrouped.length === 0 && groupSections.length === 0 && !loading && (
            <Text size="xs" c="dimmed" ta="center" mt="md">
              {t("tags.empty", { defaultValue: "No tags yet" })}
            </Text>
          )}
          {ungrouped.map((tag) => renderTag(tag, false))}
          {groupSections.map(({ group, children }) => (
            <Box key={group.id}>
              <UnstyledButton
                className={classes.groupRow}
                onClick={() => handleOpenStudio(group.id)}
              >
                <FontAwesomeIcon
                  icon={faFolder}
                  aria-hidden="true"
                  style={{
                    width: 11,
                    flexShrink: 0,
                    color: group.color || "var(--app-icon-muted)",
                  }}
                />
                <Text size="xs" fw={600} truncate style={{ flex: 1 }}>
                  {group.name}
                </Text>
                <Badge
                  size="xs"
                  variant="transparent"
                  color="var(--app-text-muted)"
                  style={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}
                >
                  {children.length}
                </Badge>
              </UnstyledButton>
              {children.map((tag) => renderTag(tag, true))}
            </Box>
          ))}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
