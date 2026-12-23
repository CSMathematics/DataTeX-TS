import React, { useMemo, useState } from "react";
import {
  ActionIcon,
  Group,
  Menu,
  Popover,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBan,
  faCheck,
  faLayerGroup,
  faMagnifyingGlass,
  faTags,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import type { Tag, TagFilter } from "../../types/tags";
import { TagChip } from "./TagChip";

interface TagFilterBarProps {
  tags: Tag[];
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
}

type RuleKind = keyof TagFilter;

const RULE_ORDER: RuleKind[] = ["allOf", "anyOf", "noneOf"];

const RULE_ICONS: Record<RuleKind, typeof faCheck> = {
  allOf: faCheck,
  anyOf: faLayerGroup,
  noneOf: faBan,
};

export const TagFilterBar: React.FC<TagFilterBarProps> = ({
  tags,
  filter,
  onChange,
}) => {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");

  const { byId, byNameKey } = useMemo(() => {
    const ids = new Map<string, Tag>();
    const keys = new Map<string, Tag>();
    for (const tag of tags) {
      ids.set(tag.id, tag);
      keys.set(tag.nameKey, tag);
    }
    return { byId: ids, byNameKey: keys };
  }, [tags]);

  const activeValues = useMemo(
    () => new Set([...filter.allOf, ...filter.anyOf, ...filter.noneOf]),
    [filter],
  );

  const addableTags = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tags
      .filter((tag) => !tag.archived && !tag.isGroup && !activeValues.has(tag.id))
      .filter((tag) => !needle || tag.name.toLowerCase().includes(needle));
  }, [tags, activeValues, query]);

  const addTag = (value: string) => {
    if (!activeValues.has(value)) {
      onChange({ ...filter, allOf: [...filter.allOf, value] });
    }
    setQuery("");
    setOpened(false);
  };

  const setRule = (from: RuleKind, value: string, to: RuleKind) => {
    if (from === to) return;
    onChange({
      ...filter,
      [from]: filter[from].filter((v) => v !== value),
      [to]: [...filter[to], value],
    });
  };

  const remove = (kind: RuleKind, value: string) => {
    onChange({ ...filter, [kind]: filter[kind].filter((v) => v !== value) });
  };

  const hasFilters =
    filter.allOf.length + filter.anyOf.length + filter.noneOf.length > 0;

  const resolveTag = (value: string) =>
    byId.get(value) ?? byNameKey.get(value.trim().toLowerCase());
  const displayOf = (value: string) => resolveTag(value)?.name ?? value;
  const colorOf = (value: string) => resolveTag(value)?.color;

  const ruleLabel = (kind: RuleKind) => {
    if (kind === "allOf") return t("tags.filter.mustHave", { defaultValue: "Must have" });
    if (kind === "anyOf") return t("tags.filter.atLeastOne", { defaultValue: "At least one" });
    return t("tags.filter.mustNotHave", { defaultValue: "Must not have" });
  };

  const addFilterLabel = t("tags.filter.addFilter", { defaultValue: "Add filter" });
  const searchLabel = t("tags.filter.searchTags", { defaultValue: "Search tags" });
  const ruleHeader = t("tags.filter.rule", { defaultValue: "Rule" });
  const removeLabel = t("tags.filter.remove", { defaultValue: "Remove" });
  const clearLabel = t("tags.filter.clear", { defaultValue: "Clear" });
  const noMatchesLabel = t("tags.filter.noMatches", { defaultValue: "No tags found" });
  const noTagsLabel = t("tags.empty", { defaultValue: "No tags yet" });

  const entries = RULE_ORDER.flatMap((kind) =>
    filter[kind].map((value) => ({ kind, value })),
  );

  return (
    <Group gap={6} wrap="wrap" align="center">
      <Popover
        opened={opened}
        onChange={setOpened}
        position="bottom-start"
        shadow="md"
        width={240}
        trapFocus
      >
        <Popover.Target>
          <Tooltip label={addFilterLabel}>
            <ActionIcon
              size="md"
              variant="default"
              aria-label={addFilterLabel}
              aria-expanded={opened}
              onClick={() => setOpened((o) => !o)}
            >
              <FontAwesomeIcon icon={faTags} style={{ width: 12 }} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <TextInput
            size="xs"
            placeholder={searchLabel}
            aria-label={searchLabel}
            leftSection={
              <FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 11 }} />
            }
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            data-autofocus
          />
          <ScrollArea.Autosize mah={220} mt={6}>
            <Stack gap={2}>
              {addableTags.length === 0 ? (
                <Text size="xs" c="dimmed" p={4}>
                  {tags.length === 0 ? noTagsLabel : noMatchesLabel}
                </Text>
              ) : (
                addableTags.map((tag) => (
                  <UnstyledButton
                    key={tag.id}
                    onClick={() => addTag(tag.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 6px",
                      borderRadius: 4,
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        flexShrink: 0,
                        backgroundColor: tag.color || "var(--app-icon-muted)",
                      }}
                    />
                    <Text size="xs" style={{ flex: 1, textAlign: "left" }}>
                      {tag.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {tag.total}
                    </Text>
                  </UnstyledButton>
                ))
              )}
            </Stack>
          </ScrollArea.Autosize>
        </Popover.Dropdown>
      </Popover>

      {entries.map(({ kind, value }) => (
        <Group key={`${kind}-${value}`} gap={2} wrap="nowrap">
          <Tooltip label={ruleLabel(kind)}>
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 18,
                height: 18,
                borderRadius: 4,
                fontSize: 9,
                color: "var(--mantine-color-dimmed)",
                backgroundColor: "var(--mantine-color-default-hover)",
              }}
            >
              <FontAwesomeIcon icon={RULE_ICONS[kind]} style={{ width: 9 }} />
            </span>
          </Tooltip>
          <Menu shadow="md" width={190} position="bottom-start">
            <Menu.Target>
              <Group gap={0} wrap="nowrap" style={{ cursor: "pointer" }}>
                <TagChip
                  name={displayOf(value)}
                  color={colorOf(value)}
                  onRemove={() => remove(kind, value)}
                />
              </Group>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>{ruleHeader}</Menu.Label>
              {RULE_ORDER.map((target) => (
                <Menu.Item
                  key={target}
                  leftSection={
                    <FontAwesomeIcon
                      icon={RULE_ICONS[target]}
                      style={{ width: 10 }}
                    />
                  }
                  disabled={target === kind}
                  onClick={() => setRule(kind, value, target)}
                >
                  {ruleLabel(target)}
                </Menu.Item>
              ))}
              <Menu.Divider />
              <Menu.Item
                color="var(--app-danger)"
                leftSection={
                  <FontAwesomeIcon icon={faXmark} style={{ width: 10 }} />
                }
                onClick={() => remove(kind, value)}
              >
                {removeLabel}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      ))}

      {hasFilters && (
        <Tooltip label={clearLabel}>
          <ActionIcon
            size="md"
            variant="subtle"
            color="var(--app-text-muted)"
            aria-label={clearLabel}
            onClick={() => onChange({ allOf: [], anyOf: [], noneOf: [] })}
          >
            <FontAwesomeIcon icon={faXmark} style={{ width: 12 }} />
          </ActionIcon>
        </Tooltip>
      )}
    </Group>
  );
};
