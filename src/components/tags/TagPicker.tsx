import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Box,
  Input,
  Popover,
  ScrollArea,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useClickOutside, useId } from "@mantine/hooks";
import { useTagStore } from "../../stores/tagStore";
import { TagChip } from "./TagChip";
import { useTranslation } from "react-i18next";

/** Helper to interpolate {name} in a string when i18n key is missing or returns template literal */
const interpolateName = (template: string, name: string) =>
  template.replace(/\{name\}/g, name);

interface TagPickerProps {
  label?: string;
  placeholder?: string;
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}

/**
 * Multi-select for tags with colored chips, search, and inline create.
 * Values are tag names (matching typed metadata `customTags`).
 * Accessible combobox with:
 * - role="combobox" on input
 * - role="listbox" on dropdown
 * - role="option" on each option
 * - aria-expanded, aria-controls, aria-activedescendant
 * - ArrowUp/Down, Home/End, Enter, Escape, Backspace, Typeahead
 * - Grouped options: Favorites → Recently used → All
 * - Loading and empty states
 * - Portal rendering (no clipping in table cells)
 */
export const TagPicker: React.FC<TagPickerProps> = ({
  label,
  placeholder = "Search or create tags...",
  value,
  onChange,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const loadTags = useTagStore((state) => state.loadTags);
  const createTag = useTagStore((state) => state.createTag);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [favoritesExpanded, setFavoritesExpanded] = useState(true);
  const [recentExpanded, setRecentExpanded] = useState(true);
  const [allExpanded, setAllExpanded] = useState(true);

  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const comboboxId = useId();
  const listboxId = `${comboboxId}-listbox`;

  useEffect(() => {
    if (tags.length === 0) void loadTags();
  }, [tags.length, loadTags]);

  // Close on outside click
  const clickOutsideRef = useClickOutside(
    () => setOpen(false),
    undefined,
    [popoverRef.current],
  );

  const byKey = useMemo(() => {
    const map = new Map<string, { name: string; color?: string | null }>();
    for (const tag of tags) map.set(tag.nameKey, tag);
    for (const name of value) {
      const key = name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, { name });
    }
    return map;
  }, [tags, value]);

  const selectedKeys = useMemo(
    () => new Set(value.map((v) => v.trim().toLowerCase())),
    [value],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const activeTags = tags.filter((tag) => !tag.archived && !tag.isGroup);

  // Group options: Favorites → Recently used → All
  const groupedOptions = useMemo(() => {
    const favoriteTags = activeTags.filter(
      (tag) => tag.isFavorite && !selectedKeys.has(tag.nameKey),
    );
    const recentTags = activeTags
      .filter((tag) => !tag.isFavorite && tag.updatedAt)
      .sort((a, b) => {
        const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return bTime - aTime;
      })
      .filter((tag) => !selectedKeys.has(tag.nameKey));
    const otherTags = activeTags
      .filter(
        (tag) =>
          !tag.isFavorite &&
          !tag.updatedAt &&
          !selectedKeys.has(tag.nameKey),
      );

    // Apply search filter to each group
    const filterByQuery = (arr: typeof activeTags) =>
      !normalizedQuery
        ? arr
        : arr.filter((tag) =>
            tag.name.toLowerCase().includes(normalizedQuery),
          );

    return [
      {
        label: t("tags.studio.favorites", { defaultValue: "Favorites" }),
        expanded: favoritesExpanded,
        onToggle: () => setFavoritesExpanded((v) => !v),
        tags: filterByQuery(favoriteTags),
      },
      {
        label: t("tags.studio.recentlyUsed", {
          defaultValue: "Recently used",
        }),
        expanded: recentExpanded,
        onToggle: () => setRecentExpanded((v) => !v),
        tags: filterByQuery(recentTags),
      },
      {
        label: t("tags.studio.allTags", { defaultValue: "All tags" }),
        expanded: allExpanded,
        onToggle: () => setAllExpanded((v) => !v),
        tags: filterByQuery(otherTags),
      },
    ];
  }, [
    activeTags,
    selectedKeys,
    normalizedQuery,
    favoritesExpanded,
    recentExpanded,
    allExpanded,
    t,
  ]);

  const exactActive = normalizedQuery
    ? activeTags.find((tag) => tag.nameKey === normalizedQuery)
    : undefined;
  const exactArchived = normalizedQuery
    ? tags.find((tag) => tag.archived && !tag.isGroup && tag.nameKey === normalizedQuery)
    : undefined;
  const exactExists =
    !!normalizedQuery &&
    (selectedKeys.has(normalizedQuery) ||
      !!exactActive ||
      !!exactArchived);

  // Flatten all visible options for keyboard navigation
  const flatOptions = useMemo(() => {
    const options: Array<{
      tag: (typeof activeTags)[0];
      groupIndex: number;
    }> = [];
    groupedOptions.forEach((group, groupIndex) => {
      if (group.expanded) {
        group.tags.forEach((tag) => {
          options.push({ tag, groupIndex });
        });
      }
    });
    return options;
  }, [groupedOptions]);

  const addValue = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (selectedKeys.has(key)) return;
      const existing = activeTags.find((tag) => tag.nameKey === key);
      onChange([...value, existing ? existing.name : trimmed]);
      setQuery("");
      setActiveIndex(-1);
    },
    [value, onChange, activeTags, selectedKeys],
  );

  const removeValue = useCallback(
    (name: string) => {
      const key = name.trim().toLowerCase();
      onChange(value.filter((v) => v.trim().toLowerCase() !== key));
    },
    [value, onChange],
  );

  const createAndAdd = async () => {
    const name = query.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const tag = await createTag({ name });
      addValue(tag.name);
    } catch (error) {
      console.warn("Failed to create tag:", error);
      addValue(name);
    } finally {
      setCreating(false);
    }
  };

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!open) {
        if (event.key === "Enter" || event.key === "ArrowDown") {
          event.preventDefault();
          setOpen(true);
          setActiveIndex(0);
        } else if (
          event.key === "Backspace" &&
          query === "" &&
          value.length > 0
        ) {
          removeValue(value[value.length - 1]);
        }
        return;
      }

      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          setActiveIndex((prev) =>
            prev < flatOptions.length - 1 ? prev + 1 : prev,
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          setActiveIndex((prev) => (prev > 0 ? prev - 1 : -1));
          break;
        case "Home":
          event.preventDefault();
          setActiveIndex(0);
          break;
        case "End":
          event.preventDefault();
          setActiveIndex(flatOptions.length - 1);
          break;
        case "Enter":
          event.preventDefault();
          if (activeIndex >= 0 && activeIndex < flatOptions.length) {
            addValue(flatOptions[activeIndex].tag.name);
            setOpen(false);
          } else if (exactActive && !selectedKeys.has(exactActive.nameKey)) {
            // Exact match on an active tag - add its canonical name
            addValue(exactActive.name);
            setOpen(false);
          } else if (query.trim() && !exactExists) {
            void createAndAdd();
          }
          break;
        case "Escape":
          event.preventDefault();
          setOpen(false);
          setActiveIndex(-1);
          inputRef.current?.focus();
          break;
        case "Backspace":
          if (query === "" && value.length > 0) {
            event.preventDefault();
            removeValue(value[value.length - 1]);
          }
          break;
        default:
          // Typeahead: let the input handle character input
          break;
      }
    },
    [
      open,
      query,
      value,
      flatOptions,
      activeIndex,
      exactExists,
      addValue,
      removeValue,
      createAndAdd,
    ],
  );

  // Focus active option
  useEffect(() => {
    if (activeIndex >= 0 && activeIndex < flatOptions.length) {
      const option = optionRefs.current.get(activeIndex);
      option?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, flatOptions]);

  // Sync open state with query changes
  useEffect(() => {
    if (query && !open) setOpen(true);
  }, [query, open]);

  const totalVisibleOptions = flatOptions.length;
  const hasOptions =
    totalVisibleOptions > 0 ||
    !!exactArchived ||
    (normalizedQuery.length > 0 && !exactExists);

  return (
    <Input.Wrapper label={label}>
      <Box ref={clickOutsideRef} style={{ position: "relative" }}>
        <Box
          onClick={() => !disabled && setOpen(true)}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 4,
            alignItems: "center",
            padding: "4px 6px",
            minHeight: 36,
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: 4,
            backgroundColor: "var(--mantine-color-body)",
            cursor: disabled ? "not-allowed" : "text",
          }}
        >
          {value.map((name) => {
            const tag = byKey.get(name.trim().toLowerCase());
            return (
              <TagChip
                key={name}
                name={name}
                color={tag?.color}
                onRemove={(event) => {
                  event.stopPropagation();
                  if (!disabled) removeValue(name);
                }}
              />
            );
          })}
          <input
            ref={inputRef}
            role="combobox"
            aria-label={label || placeholder}
            aria-expanded={open ? true : undefined}
            aria-controls={listboxId}
            aria-activedescendant={
              activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined
            }
            aria-autocomplete="list"
            value={query}
            disabled={disabled}
            placeholder={value.length === 0 ? placeholder : ""}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            style={{
              flex: 1,
              minWidth: 80,
              border: 0,
              outline: "none",
              background: "transparent",
              color: "inherit",
              fontSize: 13,
              padding: "2px 4px",
            }}
          />
        </Box>

        <Popover
          opened={open && !disabled && hasOptions}
          onClose={() => setOpen(false)}
          position="bottom"
          withArrow
          trapFocus={false}
          withinPortal
          shadow="md"
          zIndex={400}
        >
          <ScrollArea.Autosize mah={280} style={{ maxHeight: 280 }}>
            <Box
              role="listbox"
              id={listboxId}
              aria-label={t("tags.studio.suggestions", { defaultValue: "Tag suggestions" })}
              p={4}
            >
              {groupedOptions.map((group, groupIndex) =>
                group.tags.length > 0 ? (
                  <Box key={groupIndex}>
                    <UnstyledButton
                      onClick={group.onToggle}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "4px 6px",
                        borderRadius: 4,
                        color: "var(--mantine-color-text)",
                        background: "transparent",
                        border: 0,
                        textAlign: "left",
                        fontSize: 12,
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                      aria-expanded={group.expanded ? true : undefined}
                    >
                      <Text size="xs" c="dimmed">
                        {group.label} ({group.tags.length})
                      </Text>
                      <Text size="10px" c="dimmed">
                        {group.expanded ? "▼" : "▶"}
                      </Text>
                    </UnstyledButton>
                    {group.expanded && (
                      <Box style={{ marginLeft: 8 }}>
                        {group.tags.map((tag) => {
                          const flatIndex = flatOptions.findIndex(
                            (o) => o.tag.id === tag.id,
                          );
                          return (
                            <UnstyledButton
                              key={tag.id}
                              ref={(el) => {
                                if (el)
                                  optionRefs.current.set(flatIndex, el);
                                else
                                  optionRefs.current.delete(flatIndex);
                              }}
                              role="option"
                              id={`${listboxId}-option-${flatIndex}`}
                              aria-selected={flatIndex === activeIndex}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                addValue(tag.name);
                                setOpen(false);
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                width: "100%",
                                padding: "4px 6px",
                                borderRadius: 4,
                                backgroundColor:
                                  flatIndex === activeIndex
                                    ? "var(--mantine-primary-color-light)"
                                    : "transparent",
                              }}
                            >
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: "50%",
                                  backgroundColor: tag.color || "var(--app-icon-muted)",
                                  flexShrink: 0,
                                }}
                              />
                              <Text
                                size="xs"
                                style={{
                                  flex: 1,
                                  fontWeight:
                                    flatIndex === activeIndex ? 600 : 400,
                                }}
                              >
                                {tag.name}
                              </Text>
                              <Text size="10px" c="dimmed">
                                {String(tag.total)}
                              </Text>
                            </UnstyledButton>
                          );
                        })}
                      </Box>
                    )}
                  </Box>
                ) : null,
              )}

              {exactArchived && (
                <Text size="xs" c="dimmed" p={6}>
                  {interpolateName(
                    t("tags.studio.archivedTag", {
                      defaultValue: "{name} (archived)",
                    }),
                    exactArchived.name,
                  )}
                </Text>
              )}

              {normalizedQuery && !exactExists && (
                <UnstyledButton
                  role="option"
                  id={`${listboxId}-option-create`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void createAndAdd()}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    width: "100%",
                    padding: "4px 6px",
                    borderRadius: 4,
                    color: "var(--app-accent-color)",
                    background: "transparent",
                    border: 0,
                    textAlign: "left",
                  }}
                >
                  <Text size="xs">
                    {creating
                      ? t("common.creating", { defaultValue: "Creating..." })
                      : interpolateName(
                          t("tags.studio.createTag", {
                            defaultValue: '+ Create "{name}"',
                          }),
                          query.trim(),
                        )}
                  </Text>
                </UnstyledButton>
              )}

              {totalVisibleOptions === 0 && !normalizedQuery && !exactArchived && (
                <Text size="xs" c="dimmed" p={6}>
                  {t("tags.empty", { defaultValue: "No tags yet" })}
                </Text>
              )}

              {totalVisibleOptions === 0 &&
                normalizedQuery &&
                !exactArchived &&
                exactExists && (
                  <Text size="xs" c="dimmed" p={6}>
                    {t("tags.studio.noMatches", {
                      defaultValue: "No matching tags",
                    })}
                  </Text>
                )}
            </Box>
          </ScrollArea.Autosize>
        </Popover>
      </Box>
    </Input.Wrapper>
  );
};