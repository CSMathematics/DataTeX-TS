import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Drawer,
  Group,
  Loader,
  Menu,
  Modal,
  Paper,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue, useMediaQuery } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArchive,
  faArrowDown,
  faArrowLeft,
  faArrowUp,
  faCheck,
  faChevronDown,
  faChevronRight,
  faEllipsisVertical,
  faFolder,
  faFolderPlus,
  faLink,
  faMagnifyingGlass,
  faPlus,
  faSortAmountDownAlt,
  faStar,
  faTrash,
  faUpRightFromSquare,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useTagStore } from "../../stores/tagStore";
import type { Resource } from "../../stores/databaseStore";
import { TAG_PALETTE, type Tag } from "../../types/tags";
import { hexToRgb, relativeLuminance } from "../../utils/tagColor";
import { TagChip } from "./TagChip";
import { TagConfirmModal } from "./TagConfirmModal";
import { TagResourcePanel } from "./TagResourcePanel";
import classes from "./TagStudioWorkspace.module.css";

interface TagStudioWorkspaceProps {
  onBack?: () => void;
  onOpenInDatabase?: (tagId: string) => void;
  onOpenResource?: (resource: Resource) => void;
  onOpenBibliography?: (tagName: string) => void;
}

interface TagEditState {
  name: string;
  color: string;
  description: string;
  group: string | null;
  favorite: boolean;
  archived: boolean;
}

interface TagGroupPanelProps {
  group: Tag;
  tags: Tag[];
  busy: boolean;
  onToggleTag: (tag: Tag, inGroup: boolean) => void;
  onEditGroup?: () => void;
  onBackToTags?: () => void;
}

const TagGroupPanel: React.FC<TagGroupPanelProps> = ({
  group,
  tags,
  busy,
  onToggleTag,
  onEditGroup,
  onBackToTags,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const activeTags = useMemo(
    () =>
      tags
        .filter((tag) => !tag.archived)
        .slice()
        .sort((a, b) => {
          const aIn = a.parentId === group.id ? 0 : 1;
          const bIn = b.parentId === group.id ? 0 : 1;
          return aIn - bIn || a.name.localeCompare(b.name);
        }),
    [tags, group.id],
  );
  const memberCount = tags.filter(
    (tag) => !tag.archived && tag.parentId === group.id,
  ).length;
  const normalized = query.trim().toLowerCase();
  const visible = activeTags.filter(
    (tag) => !normalized || tag.name.toLowerCase().includes(normalized),
  );

  return (
    <Stack gap="sm" p="md" style={{ flex: 1, minHeight: 0 }}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="xs">
          <FontAwesomeIcon
            icon={faFolder}
            aria-hidden="true"
            style={{ width: 14, color: group.color || undefined }}
          />
          <Text fw={600}>{group.name}</Text>
          <Badge size="xs" variant="light" style={{ fontVariantNumeric: "tabular-nums" }}>
            {t("tags.studio.groupCount", { count: memberCount })}
          </Badge>
        </Group>
        <Group gap="xs">
          {onEditGroup && (
            <Button size="xs" variant="light" onClick={onEditGroup}>
              {t("tags.studio.editGroup", { defaultValue: "Edit group" })}
            </Button>
          )}
          {onBackToTags && (
            <Button
              size="xs"
              variant="subtle"
              leftSection={<FontAwesomeIcon icon={faArrowLeft} style={{ width: 12 }} aria-hidden="true" />}
              onClick={onBackToTags}
            >
              {t("tags.studio.resourcePanel.backToTags", { defaultValue: "Back to tag list" })}
            </Button>
          )}
        </Group>
      </Group>
      <Text size="xs" c="dimmed">
        {t("tags.studio.groupMembersHint", {
          defaultValue: "Select tags to add them to this group. Clear a tag to remove it from the group.",
        })}
      </Text>
      <TextInput
        size="xs"
        placeholder={t("tags.studio.search", { defaultValue: "Search tags" })}
        aria-label={t("tags.studio.search", { defaultValue: "Search tags" })}
        leftSection={<FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 12 }} aria-hidden="true" />}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <ScrollArea style={{ flex: 1 }}>
        {visible.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center" p="md">
            {activeTags.length === 0
              ? t("tags.empty", { defaultValue: "No tags yet" })
              : t("tags.studio.noMatch", { defaultValue: "No tags match the current filter" })}
          </Text>
        ) : (
          <Stack gap={4}>
            {visible.map((tag) => (
              <Checkbox
                key={tag.id}
                size="xs"
                checked={tag.parentId === group.id}
                disabled={busy}
                onChange={(event) => onToggleTag(tag, event.currentTarget.checked)}
                label={
                  <Group gap={6} wrap="nowrap">
                    <span
                      aria-hidden="true"
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        backgroundColor: tag.color || "var(--app-icon-muted)",
                        flexShrink: 0,
                      }}
                    />
                    <Text size="sm" truncate>
                      {tag.name}
                    </Text>
                  </Group>
                }
              />
            ))}
          </Stack>
        )}
      </ScrollArea>
    </Stack>
  );
};

const EMPTY_EDIT: TagEditState = {
  name: "",
  color: TAG_PALETTE[0],
  description: "",
  group: null,
  favorite: false,
  archived: false,
};

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const editFromTag = (tag: Tag): TagEditState => ({
  name: tag.name,
  color: tag.color || TAG_PALETTE[0],
  description: tag.description || "",
  group: tag.parentId || null,
  favorite: tag.isFavorite,
  archived: tag.archived,
});

const isDirty = (edit: TagEditState, tag: Tag): boolean => {
  const draft = editFromTag(tag);
  return (
    edit.name.trim() !== draft.name.trim() ||
    edit.color.trim().toLowerCase() !== draft.color.trim().toLowerCase() ||
    edit.description.trim() !== draft.description.trim() ||
    (edit.group || null) !== (draft.group || null) ||
    edit.favorite !== draft.favorite ||
    edit.archived !== draft.archived
  );
};

const swatchCheckColor = (hex: string): string => {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#ffffff";
  return relativeLuminance(rgb.r, rgb.g, rgb.b) > 0.4 ? "#1a1a1a" : "#ffffff";
};

interface TagDetailsPanelProps {
  selected: Tag;
  edit: TagEditState;
  onChange: (patch: Partial<TagEditState>) => void;
  dirty: boolean;
  busy: boolean;
  groupSelectData: { value: string; label: string }[];
  mergeOptions: { value: string; label: string }[];
  mergeTarget: string | null;
  onMergeTargetChange: (value: string | null) => void;
  groupLocked: boolean;
  isGroup: boolean;
  countParts: string[];
  onSave: () => Promise<boolean>;
  onArchiveToggle: () => Promise<boolean>;
  onMerge: () => void;
  onDelete: () => void;
  onOpenInDatabase?: (tagId: string) => void;
  inDrawer?: boolean;
  onCloseDrawer?: () => void;
}

const TagDetailsPanel: React.FC<TagDetailsPanelProps> = ({
  selected,
  edit,
  onChange,
  dirty,
  busy,
  groupSelectData,
  mergeOptions,
  mergeTarget,
  onMergeTargetChange,
  groupLocked,
  isGroup,
  countParts,
  onSave,
  onArchiveToggle,
  onMerge,
  onDelete,
  onOpenInDatabase,
  inDrawer = false,
  onCloseDrawer,
}) => {
  const { t } = useTranslation();
  const colorValue = edit.color.trim();
  const colorInvalid = colorValue !== "" && !HEX_COLOR.test(colorValue);
  const nameInvalid = edit.name.trim().length === 0;
  const previewColor = colorInvalid || colorValue === "" ? selected.color || TAG_PALETTE[0] : colorValue;

  const handleSaveClick = async () => {
    const ok = await onSave();
    if (ok && inDrawer) onCloseDrawer?.();
  };

  const handleArchiveClick = async () => {
    const ok = await onArchiveToggle();
    if (ok && inDrawer) onCloseDrawer?.();
  };

  const requestMerge = () => {
    if (inDrawer) onCloseDrawer?.();
    onMerge();
  };

  const requestDelete = () => {
    if (inDrawer) onCloseDrawer?.();
    onDelete();
  };

  const openInDatabase = () => {
    onOpenInDatabase?.(selected.id);
    if (inDrawer) onCloseDrawer?.();
  };

  return (
    <Stack gap="sm" p={inDrawer ? undefined : "md"}>
      <Text fw={600} size="sm">
        {isGroup
          ? t("tags.studio.editGroup", { defaultValue: "Edit group" })
          : t("tags.studio.editTag", { defaultValue: "Edit tag" })}
      </Text>
      <TextInput
        label={t("tags.studio.name", { defaultValue: "Name" })}
        value={edit.name}
        onChange={(event) => onChange({ name: event.currentTarget.value })}
        error={nameInvalid ? t("tags.studio.nameRequired", { defaultValue: "Name is required" }) : undefined}
        required
      />
      <Box>
        <Text size="xs" mb={4}>
          {t("tags.studio.color", { defaultValue: "Color" })}
        </Text>
        <Box
          className={classes.swatchGroup}
          role="group"
          aria-label={t("tags.studio.color", { defaultValue: "Color" })}
          mb={8}
        >
          {TAG_PALETTE.map((color) => {
            const isSelected = colorValue.toLowerCase() === color.toLowerCase();
            return (
              <UnstyledButton
                key={color}
                type="button"
                aria-label={`${t("tags.studio.color", { defaultValue: "Color" })} ${color}`}
                aria-pressed={isSelected}
                onClick={() => onChange({ color })}
                className={`${classes.swatch} ${isSelected ? classes.swatchSelected : ""}`}
                style={{ backgroundColor: color }}
              >
                {isSelected && (
                  <FontAwesomeIcon
                    icon={faCheck}
                    aria-hidden="true"
                    style={{ width: 12, height: 12, color: swatchCheckColor(color) }}
                  />
                )}
              </UnstyledButton>
            );
          })}
        </Box>
        <TextInput
          size="xs"
          label={t("tags.studio.hexColor", { defaultValue: "Hex color" })}
          value={edit.color}
          onChange={(event) => onChange({ color: event.currentTarget.value })}
          error={
            colorInvalid
              ? t("tags.studio.invalidColor", { defaultValue: "Enter a hex color like #4263eb" })
              : undefined
          }
          placeholder="#RRGGBB"
        />
      </Box>
      {!isGroup && (
        <Select
          label={t("tags.studio.group", { defaultValue: "Group" })}
          placeholder={t("tags.studio.noGroup", { defaultValue: "No group" })}
          data={groupSelectData}
          value={edit.group}
          onChange={(value) => onChange({ group: value })}
          clearable
          disabled={groupLocked}
          description={
            groupLocked
              ? t("tags.studio.groupLocked", {
                  defaultValue: "This tag has child tags, so it cannot move into another group.",
                })
              : undefined
          }
        />
      )}
      <Textarea
        label={t("tags.studio.description", { defaultValue: "Description" })}
        value={edit.description}
        onChange={(event) => onChange({ description: event.currentTarget.value })}
        autosize
        minRows={2}
      />
      {!isGroup && (
        <>
          <Checkbox
            label={t("tags.studio.favorite", { defaultValue: "Favorite" })}
            checked={edit.favorite}
            onChange={(event) => onChange({ favorite: event.currentTarget.checked })}
          />
          <Checkbox
            label={t("tags.studio.archived", { defaultValue: "Archived" })}
            checked={edit.archived}
            onChange={(event) => onChange({ archived: event.currentTarget.checked })}
          />
          <Box>
            <Text size="xs" c="dimmed" mb={4}>
              {t("tags.studio.preview", { defaultValue: "Preview" })}
            </Text>
            <TagChip name={edit.name.trim() || selected.name} color={previewColor} size="sm" />
          </Box>
          <Divider />
          <Box>
            <Text size="xs" fw={600} mb={4}>
              {t("tags.studio.usage", { defaultValue: "Used by" })}
            </Text>
            <Group gap={4} wrap="wrap" mb={onOpenInDatabase ? 8 : 0}>
              <Badge size="xs" variant="light" style={{ fontVariantNumeric: "tabular-nums" }}>
                {t("tags.studio.total", { defaultValue: "Total" })}:{" "}
                {selected.total + selected.bibEntries}
              </Badge>
              {countParts.map((part) => (
                <Badge key={part} size="xs" variant="outline" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {part}
                </Badge>
              ))}
            </Group>
            {onOpenInDatabase && (
              <Button
                size="xs"
                variant="light"
                leftSection={<FontAwesomeIcon icon={faUpRightFromSquare} style={{ width: 12 }} aria-hidden="true" />}
                onClick={openInDatabase}
              >
                {t("tags.studio.openInDatabase", { defaultValue: "Open in Database" })}
              </Button>
            )}
          </Box>
        </>
      )}
      <Group gap="xs" align="center">
        <Button
          size="xs"
          onClick={() => void handleSaveClick()}
          loading={busy}
          disabled={!dirty || nameInvalid || colorInvalid || busy}
        >
          {t("common.save", { defaultValue: "Save" })}
        </Button>
        {!isGroup && (
          <Button
            size="xs"
            variant="light"
            color="var(--app-text-muted)"
            leftSection={<FontAwesomeIcon icon={faArchive} style={{ width: 12 }} aria-hidden="true" />}
            onClick={() => void handleArchiveClick()}
            disabled={busy}
          >
            {selected.archived
              ? t("tags.studio.unarchive", { defaultValue: "Unarchive" })
              : t("tags.studio.archive", { defaultValue: "Archive" })}
          </Button>
        )}
        {dirty && (
          <Text size="xs" c="dimmed">
            {t("tags.studio.unsavedChanges", { defaultValue: "Unsaved changes" })}
          </Text>
        )}
      </Group>
      {!isGroup && (
        <>
          <Divider label={t("tags.studio.merge", { defaultValue: "Merge" })} labelPosition="left" />
          <Group gap="xs" align="flex-end">
            <Select
              size="xs"
              style={{ flex: 1 }}
              aria-label={t("tags.studio.mergeInto", { defaultValue: "Into..." })}
              placeholder={t("tags.studio.mergeInto", { defaultValue: "Into..." })}
              data={mergeOptions}
              value={mergeTarget}
              onChange={onMergeTargetChange}
              searchable
            />
            <Button
              size="xs"
              variant="light"
              color="var(--app-warning)"
              leftSection={<FontAwesomeIcon icon={faLink} style={{ width: 12 }} aria-hidden="true" />}
              disabled={!mergeTarget || busy}
              onClick={requestMerge}
            >
              {t("tags.studio.mergeAction", { defaultValue: "Merge" })}
            </Button>
          </Group>
        </>
      )}
      <Divider
        label={t("tags.studio.danger", { defaultValue: "Danger zone" })}
        labelPosition="left"
        color="var(--app-danger)"
      />
      <Button
        size="xs"
        variant="light"
        color="var(--app-danger)"
        leftSection={<FontAwesomeIcon icon={faTrash} style={{ width: 12 }} aria-hidden="true" />}
        disabled={busy}
        onClick={requestDelete}
      >
        {isGroup
          ? t("tags.studio.deleteGroup", { defaultValue: "Delete group" })
          : t("tags.studio.delete", { defaultValue: "Delete permanently" })}
      </Button>
    </Stack>
  );
};

export const TagStudioWorkspace: React.FC<TagStudioWorkspaceProps> = ({
  onBack,
  onOpenInDatabase,
  onOpenResource,
  onOpenBibliography,
}) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const loading = useTagStore((state) => state.loading);
  const error = useTagStore((state) => state.error);
  const selectedTagId = useTagStore((state) => state.selectedTagId);
  const setSelectedTagId = useTagStore((state) => state.setSelectedTagId);
  const loadTags = useTagStore((state) => state.loadTags);
  const createTag = useTagStore((state) => state.createTag);
  const updateTag = useTagStore((state) => state.updateTag);
  const deleteTag = useTagStore((state) => state.deleteTag);
  const mergeTags = useTagStore((state) => state.mergeTags);
  const reorderTags = useTagStore((state) => state.reorderTags);
  // Studio filter persistence
  const search = useTagStore((state) => state.studioSearch);
  const setSearch = useTagStore((state) => state.setStudioSearch);
  const showArchived = useTagStore((state) => state.studioShowArchived);
  const setShowArchived = useTagStore((state) => state.setStudioShowArchived);
  const groupFilter = useTagStore((state) => state.studioGroupFilter);
  const setGroupFilter = useTagStore((state) => state.setStudioGroupFilter);

  const [newTagName, setNewTagName] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [edit, setEdit] = useState<TagEditState>(EMPTY_EDIT);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);

  // Modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [discardModalOpen, setDiscardModalOpen] = useState(false);
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null);

  // Sort state
  const [sortBy, setSortBy] = useState<"name" | "usage" | "recent">("name");
  const handleSortChange = (value: string) => {
    if (value === "name" || value === "usage" || value === "recent") {
      setSortBy(value);
    }
  };
  // Debounced search
  const debouncedSearch = useDebouncedValue(search, 200);
  // Collapsible groups state
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const selected = useMemo(
    () => tags.find((tag) => tag.id === selectedTagId) || null,
    [tags, selectedTagId],
  );

  const selectedId = selected?.id ?? null;

  useEffect(() => {
    if (!selected) {
      setEdit(EMPTY_EDIT);
      setMergeTarget(null);
      return;
    }
    setEdit(editFromTag(selected));
    setMergeTarget(null);
    // Reset the form only when a different tag is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const dirty = selected ? isDirty(edit, selected) : false;
  const colorInvalid =
    edit.color.trim() !== "" && !HEX_COLOR.test(edit.color.trim());

  const patchEdit = (patch: Partial<TagEditState>) => {
    setEdit((prev) => ({ ...prev, ...patch }));
  };

  const groups = useMemo(() => tags.filter((tag) => tag.isGroup), [tags]);
  const plainTags = useMemo(() => tags.filter((tag) => !tag.isGroup), [tags]);
  const allGroupIds = useMemo(
    () => new Set(groups.map((group) => group.id)),
    [groups],
  );

  useEffect(() => {
    if (
      groupFilter !== "all" &&
      groupFilter !== "ungrouped" &&
      (!groupFilter || !allGroupIds.has(groupFilter))
    ) {
      setGroupFilter("all");
    }
  }, [groupFilter, allGroupIds, setGroupFilter]);

  const groupOptions = useMemo(
    () => [
      {
        value: "all",
        label: t("tags.studio.allGroups", { defaultValue: "All groups" }),
      },
      { value: "ungrouped", label: t("tags.studio.ungrouped", { defaultValue: "Ungrouped" }) },
      ...groups
        .filter((group) => !group.archived || showArchived)
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map((group) => ({ value: group.id, label: group.name })),
    ],
    [groups, showArchived, t],
  );

  const filteredTags = useMemo(() => {
    const query = String(debouncedSearch).trim().toLowerCase();
    return plainTags
      .filter((tag) => (showArchived ? true : !tag.archived))
      .filter((tag) => {
        if (groupFilter === "all") return true;
        if (groupFilter === "ungrouped") return !tag.parentId || !allGroupIds.has(tag.parentId);
        return tag.parentId === groupFilter;
      })
      .filter((tag) => !query || tag.name.toLowerCase().includes(query))
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;

        // Apply sort order
        switch (sortBy) {
          case "usage":
            return (b.total + b.bibEntries) - (a.total + a.bibEntries) || a.name.localeCompare(b.name);
          case "recent":
            return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
          case "name":
          default:
            return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
        }
      });
  }, [plainTags, debouncedSearch, showArchived, groupFilter, sortBy, allGroupIds]);

  const filteredGroups = useMemo(() => {
    const query = String(debouncedSearch).trim().toLowerCase();
    if (groupFilter === "ungrouped") return [];
    const childParentIds = new Set(
      filteredTags
        .map((tag) => tag.parentId)
        .filter((id): id is string => !!id),
    );
    return groups
      .filter((group) => (showArchived ? true : !group.archived))
      .filter((group) => groupFilter === "all" || group.id === groupFilter)
      .filter((group) => {
        if (!query) return true;
        return group.name.toLowerCase().includes(query) || childParentIds.has(group.id);
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [groups, groupFilter, showArchived, debouncedSearch, filteredTags]);

  const ungroupedTags = useMemo(
    () => filteredTags.filter((tag) => !tag.parentId || !allGroupIds.has(tag.parentId)),
    [filteredTags, allGroupIds],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Tag[]>();
    filteredTags.forEach((tag) => {
      if (tag.parentId && allGroupIds.has(tag.parentId)) {
        const list = map.get(tag.parentId) ?? [];
        list.push(tag);
        map.set(tag.parentId, list);
      }
    });
    return map;
  }, [filteredTags, allGroupIds]);

  // Sibling info for reordering within the same group and favorite state.
  const siblingInfo = useMemo(() => {
    const info = new Map<string, { index: number; count: number }>();
    const groups = new Map<string, Tag[]>();
    filteredTags.forEach((tag) => {
      const key = `${tag.parentId ?? ""}|${tag.isFavorite ? "fav" : "plain"}`;
      const list = groups.get(key) ?? [];
      list.push(tag);
      groups.set(key, list);
    });
    groups.forEach((list) => {
      list.forEach((tag, index) => info.set(tag.id, { index, count: list.length }));
    });
    return info;
  }, [filteredTags]);

  const countParts = (tag: Tag): string[] => {
    const parts: string[] = [];
    const add = (count: number | undefined, key: string) => {
      if (count && count > 0) {
        const label = t(`tags.studio.types.${key}`, { defaultValue: key });
        parts.push(`${label} ${count}`);
      }
    };
    add(tag.files, "files");
    add(tag.documents, "documents");
    add(tag.tables, "tables");
    add(tag.figures, "figures");
    add(tag.commands, "commands");
    add(tag.packages, "packages");
    add(tag.classes, "classes");
    add(tag.preambles, "preambles");
    add(tag.bibliography, "bibliography");
    add(tag.bibEntries, "bibEntries");
    return parts;
  };

  const handleCreate = async () => {
    const name = newTagName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const tag = await createTag({ name });
      setNewTagName("");
      setSelectedTagId(tag.id);
      notifications.show({
        title: t("tags.studio.created", { defaultValue: "Tag created" }),
        message: name,
        color: "green",
        autoClose: 2000,
      });
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleCreateGroup = async () => {
    const name = newGroupName.trim();
    if (!name || creatingGroup) return;
    setCreatingGroup(true);
    try {
      const group = await createTag({ name, isGroup: true });
      setNewGroupName("");
      setGroupModalOpen(false);
      setSelectedTagId(group.id);
      setGroupFilter("all");
      notifications.show({
        title: t("tags.studio.groupCreated", { defaultValue: "Group created" }),
        message: name,
        color: "green",
        autoClose: 2000,
      });
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSave = async (): Promise<boolean> => {
    if (!selected || busy || colorInvalid) return false;
    const trimmedName = edit.name.trim();
    if (!trimmedName) return false;
    setBusy(true);
    try {
      if (selected.isGroup) {
        await updateTag({
          id: selected.id,
          name: trimmedName,
          color: edit.color.trim().toLowerCase() || null,
          description: edit.description,
        });
      } else {
        await updateTag({
          id: selected.id,
          name: trimmedName,
          color: edit.color.trim().toLowerCase() || null,
          description: edit.description,
          parentId: edit.group || "",
          isFavorite: edit.favorite,
          archived: edit.archived,
        });
      }
      notifications.show({
        title: t("tags.studio.saved", { defaultValue: "Saved" }),
        message: trimmedName,
        color: "green",
        autoClose: 2000,
      });
      return true;
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveToggle = async (): Promise<boolean> => {
    if (!selected || busy) return false;
    const nextArchived = !selected.archived;
    setBusy(true);
    try {
      await updateTag({ id: selected.id, archived: nextArchived });
      setEdit((prev) => ({ ...prev, archived: nextArchived }));
      notifications.show({
        title: nextArchived
          ? t("tags.studio.archive", { defaultValue: "Archived" })
          : t("tags.studio.unarchive", { defaultValue: "Unarchived" }),
        message: selected.name,
        color: "blue",
        autoClose: 2000,
      });
      return true;
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!selected || busy) return;
    const { id, name, isGroup } = selected;
    setBusy(true);
    try {
      const affected = await deleteTag(id);
      notifications.show({
        title: isGroup
          ? t("tags.studio.groupDeleted", { defaultValue: "Group deleted" })
          : t("tags.studio.deleted", { count: affected }),
        message: name,
        color: "green",
        autoClose: 3000,
      });
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setBusy(false);
      setDeleteModalOpen(false);
    }
  };

  const handleMerge = () => {
    if (!selected || !mergeTarget || busy) return;
    if (!tags.some((tag) => tag.id === mergeTarget)) return;
    setMergeModalOpen(true);
  };

  const confirmMerge = async () => {
    if (!selected || !mergeTarget || busy) return;
    const source = selected;
    const target = tags.find((tag) => tag.id === mergeTarget);
    if (!target) {
      setMergeModalOpen(false);
      return;
    }
    setBusy(true);
    try {
      const affected = await mergeTags([source.id], target.id);
      setSelectedTagId(target.id);
      notifications.show({
        title: t("tags.studio.merged", { count: affected }),
        message: `${source.name} → ${target.name}`,
        color: "green",
        autoClose: 3000,
      });
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setBusy(false);
      setMergeModalOpen(false);
    }
  };

  const handleMove = async (tagId: string, direction: -1 | 1) => {
    if (busy) return;
    const current = tags.find((tag) => tag.id === tagId);
    if (!current) return;
    const siblings = filteredTags.filter(
      (tag) =>
        (tag.parentId ?? null) === (current.parentId ?? null) &&
        tag.isFavorite === current.isFavorite,
    );
    const from = siblings.findIndex((tag) => tag.id === tagId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= siblings.length) return;
    const ordered = [...siblings];
    [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
    const items = ordered.map((tag, index) => ({
      id: tag.id,
      sort_order: index,
      parent_id: tag.parentId || null,
    }));
    try {
      await reorderTags(items);
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    }
  };

  const handleSetTagGroup = async (tagId: string, inGroup: boolean) => {
    if (!selected?.isGroup || busy) return;
    setBusy(true);
    try {
      await updateTag({ id: tagId, parentId: inGroup ? selected.id : "" });
    } catch (err) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(err),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setBusy(false);
    }
  };

  const groupSelectData = groups
    .filter((group) => !group.archived || group.id === edit.group)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((group) => ({ value: group.id, label: group.name }));

  const mergeOptions = useMemo(
    () =>
      tags
        .filter((tag) => tag.id !== selected?.id && !tag.isGroup)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((tag) => ({ value: tag.id, label: tag.name })),
    [tags, selected?.id],
  );

  // Responsive: below 1200px details open in a drawer; below 1024px the
  // tag list and the resource panel switch panes.
  const isNarrow = useMediaQuery("(max-width: 1199px)");
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const [drawerOpened, setDrawerOpened] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "resources">(
    selectedTagId ? "resources" : "list",
  );

  useEffect(() => {
    if (!selectedId) {
      setMobilePane("list");
      setDrawerOpened(false);
    }
  }, [selectedId]);

  const openTag = (tag: Tag) => {
    setSelectedTagId(tag.id);
    if (isMobile) setMobilePane("resources");
  };

  const handleSelect = (tag: Tag) => {
    if (tag.id === selectedTagId) {
      if (isMobile) setMobilePane("resources");
      return;
    }
    if (dirty && selected) {
      setPendingSelectId(tag.id);
      setDiscardModalOpen(true);
      return;
    }
    openTag(tag);
  };

  const cancelDiscard = () => {
    setDiscardModalOpen(false);
    setPendingSelectId(null);
  };

  const confirmDiscard = async () => {
    const pending = tags.find((tag) => tag.id === pendingSelectId);
    setDiscardModalOpen(false);
    setPendingSelectId(null);
    if (pending) openTag(pending);
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const clearFilters = () => {
    setSearch("");
    setGroupFilter("all");
    setShowArchived(false);
  };

  const filtersActive = search.trim() !== "" || groupFilter !== "all" || showArchived;

  const renderTagRow = (tag: Tag, indent: boolean) => {
    const parts = countParts(tag);
    const total = tag.total + tag.bibEntries;
    const isSelected = selectedTagId === tag.id;
    const sibling = siblingInfo.get(tag.id);
    const canReorder = sortBy === "name" && !busy;
    const canMoveUp = canReorder && !!sibling && sibling.index > 0;
    const canMoveDown = canReorder && !!sibling && sibling.index < sibling.count - 1;

    return (
      <Box
        key={tag.id}
        className={`${classes.row} ${isSelected ? classes.rowSelected : ""}`}
        style={{ opacity: tag.archived ? 0.6 : 1 }}
      >
        <UnstyledButton
          className={`${classes.rowButton} ${indent ? classes.rowButtonIndent : ""}`}
          onClick={() => handleSelect(tag)}
          aria-current={isSelected ? "true" : undefined}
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
          <Text size="sm" fw={isSelected ? 600 : 500} truncate style={{ flex: 1 }}>
            {tag.name}
            {tag.archived && (
              <Text span size="xs" c="dimmed">
                {" "}
                ({t("tags.studio.archived", { defaultValue: "Archived" })})
              </Text>
            )}
          </Text>
          <Tooltip
            label={
              parts.length > 0
                ? parts.join(", ")
                : t("tags.studio.unused", { defaultValue: "unused" })
            }
            withArrow
          >
            <Badge
              size="xs"
              variant="light"
              color={total === 0 ? "gray" : "blue"}
              style={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}
            >
              {total}
            </Badge>
          </Tooltip>
        </UnstyledButton>
        {sortBy === "name" && (
          <Menu shadow="md" width={180} position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="md"
                aria-label={t("tags.studio.actions", { defaultValue: "Tag actions" })}
              >
                <FontAwesomeIcon icon={faEllipsisVertical} aria-hidden="true" style={{ width: 14 }} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                onClick={() => void handleMove(tag.id, -1)}
                disabled={!canMoveUp}
                leftSection={<FontAwesomeIcon icon={faArrowUp} style={{ width: 12 }} aria-hidden="true" />}
              >
                {t("tags.studio.moveUp", { defaultValue: "Move up" })}
              </Menu.Item>
              <Menu.Item
                onClick={() => void handleMove(tag.id, 1)}
                disabled={!canMoveDown}
                leftSection={<FontAwesomeIcon icon={faArrowDown} style={{ width: 12 }} aria-hidden="true" />}
              >
                {t("tags.studio.moveDown", { defaultValue: "Move down" })}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Box>
    );
  };

  const detailsPanel = selected ? (
    <TagDetailsPanel
      selected={selected}
      edit={edit}
      onChange={patchEdit}
      dirty={dirty}
      busy={busy}
      groupSelectData={groupSelectData}
      mergeOptions={mergeOptions}
      mergeTarget={mergeTarget}
      onMergeTargetChange={setMergeTarget}
      groupLocked={false}
      isGroup={selected.isGroup === true}
      countParts={selected.isGroup ? [] : countParts(selected)}
      onSave={handleSave}
      onArchiveToggle={handleArchiveToggle}
      onMerge={handleMerge}
      onDelete={() => setDeleteModalOpen(true)}
      onOpenInDatabase={selected.isGroup ? undefined : onOpenInDatabase}
      inDrawer={isNarrow}
      onCloseDrawer={() => setDrawerOpened(false)}
    />
  ) : null;

  return (
    <Box
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "var(--app-bg)",
      }}
    >
      {/* Header */}
      <Paper
        p="sm"
        style={{
          borderBottom: "1px solid var(--mantine-color-default-border)",
          borderRadius: 0,
        }}
      >
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="sm">
            {onBack && (
              <ActionIcon
                variant="subtle"
                size="md"
                onClick={onBack}
                aria-label={t("tags.studio.back", { defaultValue: "Back" })}
              >
                <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" />
              </ActionIcon>
            )}
            <Text component="h1" fw={600} size="lg" m={0}>
              {t("tags.studio.title", { defaultValue: "Tag Studio" })}
            </Text>
            <Badge variant="light" aria-live="polite" style={{ fontVariantNumeric: "tabular-nums" }}>
              {filteredTags.length} / {plainTags.length}{" "}
              {t("tags.studio.tags", { defaultValue: "tags" })}
            </Badge>
          </Group>
          <Group gap="xs" wrap="wrap">
            <Select
              size="xs"
              w={150}
              data={[
                { value: "name", label: t("tags.studio.sortName", { defaultValue: "Name" }) },
                { value: "usage", label: t("tags.studio.sortUsage", { defaultValue: "Usage" }) },
                { value: "recent", label: t("tags.studio.sortRecent", { defaultValue: "Recent" }) },
              ]}
              value={sortBy}
              onChange={(value) => value && handleSortChange(value)}
              allowDeselect={false}
              aria-label={t("tags.studio.sortBy", { defaultValue: "Sort by" })}
              leftSection={<FontAwesomeIcon icon={faSortAmountDownAlt} style={{ width: 12 }} aria-hidden="true" />}
            />
            <Box
              component="form"
              onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void handleCreate();
              }}
              style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}
            >
              <TextInput
                ref={newTagInputRef}
                size="xs"
                w={200}
                style={{ maxWidth: "100%" }}
                aria-label={t("tags.studio.newTag", { defaultValue: "New tag name" })}
                placeholder={t("tags.studio.newTag", { defaultValue: "New tag name" })}
                value={newTagName}
                onChange={(event) => setNewTagName(event.currentTarget.value)}
              />
              <Button
                type="submit"
                size="xs"
                leftSection={<FontAwesomeIcon icon={faPlus} aria-hidden="true" />}
                loading={creating}
                disabled={!newTagName.trim() || creating}
              >
                {t("tags.studio.create", { defaultValue: "New tag" })}
              </Button>
            </Box>
            <Button
              size="xs"
              variant="light"
              leftSection={<FontAwesomeIcon icon={faFolderPlus} aria-hidden="true" />}
              onClick={() => setGroupModalOpen(true)}
            >
              {t("tags.studio.createGroup", { defaultValue: "New group" })}
            </Button>
          </Group>
        </Group>
      </Paper>

      {error && (
        <Alert
          color="var(--app-danger)"
          variant="light"
          title={t("common.error", { defaultValue: "Error" })}
          style={{ margin: "8px 12px", borderRadius: 8 }}
        >
          <Group justify="space-between" gap="sm" wrap="wrap">
            <Text size="sm">{error}</Text>
            <Button size="xs" variant="subtle" color="var(--app-danger)" onClick={() => void loadTags()}>
              {t("common.refresh", { defaultValue: "Refresh" })}
            </Button>
          </Group>
        </Alert>
      )}

      <Box style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* Tag list */}
        {(!isMobile || mobilePane === "list" || !selected) && (
        <Box
          style={{
            flex: isMobile ? 1 : undefined,
            width: isMobile ? undefined : isNarrow ? 280 : 320,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            borderRight: isMobile ? "none" : "1px solid var(--mantine-color-default-border)",
          }}
        >
          <Group p="xs" gap="xs" wrap="wrap">
            <TextInput
              size="xs"
              w={220}
              style={{ maxWidth: "100%" }}
              placeholder={t("tags.studio.search", { defaultValue: "Search tags" })}
              aria-label={t("tags.studio.search", { defaultValue: "Search tags" })}
              leftSection={<FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 12 }} aria-hidden="true" />}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              rightSection={
                search ? (
                  <ActionIcon
                    variant="subtle"
                    color="var(--app-text-muted)"
                    size="sm"
                    aria-label={t("common.clear", { defaultValue: "Clear" })}
                    onClick={() => setSearch("")}
                  >
                    <FontAwesomeIcon icon={faXmark} style={{ width: 12 }} aria-hidden="true" />
                  </ActionIcon>
                ) : undefined
              }
            />
            <Select
              size="xs"
              w={180}
              data={groupOptions}
              value={groupFilter}
              onChange={(value) => setGroupFilter(value || "all")}
              allowDeselect={false}
              aria-label={t("tags.studio.groupFilter", { defaultValue: "Group filter" })}
            />
            <Checkbox
              size="xs"
              label={t("tags.studio.showArchived", { defaultValue: "Show archived" })}
              checked={showArchived}
              onChange={(event) => setShowArchived(event.currentTarget.checked)}
            />
            {loading && (
              <Group gap={6}>
                <Loader size="xs" />
                <Text size="xs" c="dimmed">
                  {t("common.loading", { defaultValue: "Loading..." })}
                </Text>
              </Group>
            )}
          </Group>
          <Divider />
          <ScrollArea style={{ flex: 1 }}>
            {loading && tags.length === 0 ? (
              <Box className={classes.emptyState}>
                <Loader size="sm" />
                <Text size="sm" c="dimmed">
                  {t("common.loading", { defaultValue: "Loading..." })}
                </Text>
              </Box>
            ) : filteredTags.length === 0 && filteredGroups.length === 0 ? (
              <Box className={classes.emptyState}>
                <Text size="sm" fw={500}>
                  {plainTags.length === 0 && groups.length === 0
                    ? t("tags.empty", { defaultValue: "No tags yet" })
                    : t("tags.studio.noMatch", { defaultValue: "No tags match the current filter" })}
                </Text>
                <Text size="sm" c="dimmed">
                  {plainTags.length === 0 && groups.length === 0
                    ? t("tags.studio.emptyHint", {
                        defaultValue: "Type a name above to create your first tag.",
                      })
                    : t("tags.studio.noMatchHint", {
                        defaultValue: "Change the search or filter to see more tags.",
                      })}
                </Text>
                {plainTags.length === 0 && groups.length === 0 ? (
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<FontAwesomeIcon icon={faPlus} aria-hidden="true" />}
                    onClick={() => newTagInputRef.current?.focus()}
                  >
                    {t("tags.studio.create", { defaultValue: "New tag" })}
                  </Button>
                ) : (
                  filtersActive && (
                    <Button size="xs" variant="light" onClick={clearFilters}>
                      {t("tags.studio.clearFilters", { defaultValue: "Clear filters" })}
                    </Button>
                  )
                )}
              </Box>
            ) : (
              <Stack gap={2} p="xs">
                {ungroupedTags.map((tag) => renderTagRow(tag, false))}
                {filteredGroups.map((group) => {
                  const isCollapsed = collapsedGroups.has(group.id);
                  const children = childrenByParent.get(group.id) ?? [];
                  return (
                    <Box key={group.id}>
                      <Box className={classes.groupHeader}>
                        <UnstyledButton
                          className={classes.toggle}
                          onClick={() => toggleGroup(group.id)}
                          aria-expanded={!isCollapsed}
                          aria-label={
                            isCollapsed
                              ? t("tags.studio.expandGroup", { defaultValue: "Expand group" })
                              : t("tags.studio.collapseGroup", { defaultValue: "Collapse group" })
                          }
                        >
                          <FontAwesomeIcon
                            icon={isCollapsed ? faChevronRight : faChevronDown}
                            aria-hidden="true"
                            style={{ width: 14 }}
                          />
                        </UnstyledButton>
                        <UnstyledButton
                          className={classes.groupButton}
                          onClick={() => handleSelect(group)}
                          aria-current={selectedTagId === group.id ? "true" : undefined}
                        >
                          <FontAwesomeIcon
                            icon={faFolder}
                            aria-hidden="true"
                            style={{
                              width: 12,
                              flexShrink: 0,
                              color: group.color || "var(--app-icon-muted)",
                            }}
                          />
                          <Text size="sm" fw={600} truncate style={{ flex: 1 }}>
                            {group.name}
                          </Text>
                          <Tooltip
                            label={t("tags.studio.groupCount", { count: children.length })}
                            withArrow
                          >
                            <Badge
                              size="xs"
                              variant="light"
                              color={children.length === 0 ? "gray" : "blue"}
                              style={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}
                            >
                              {children.length}
                            </Badge>
                          </Tooltip>
                        </UnstyledButton>
                      </Box>
                      {!isCollapsed && children.map((child) => renderTagRow(child, true))}
                      {!isCollapsed && children.length === 0 && (
                        <Text size="xs" c="dimmed" pl={44} py={4}>
                          {t("tags.studio.groupEmpty", {
                            defaultValue: "No tags in this group yet",
                          })}
                        </Text>
                      )}
                    </Box>
                  );
                })}
              </Stack>
            )}
          </ScrollArea>
        </Box>
        )}

        {/* Resource panel for the selected tag */}
        {selected && (!isMobile || mobilePane === "resources") && (
          <Box
            style={{
              flex: 1,
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              borderRight: isNarrow ? "none" : "1px solid var(--mantine-color-default-border)",
            }}
          >
            {selected.isGroup ? (
              <TagGroupPanel
                group={selected}
                tags={plainTags}
                busy={busy}
                onToggleTag={(tag, inGroup) => void handleSetTagGroup(tag.id, inGroup)}
                onEditGroup={isNarrow ? () => setDrawerOpened(true) : undefined}
                onBackToTags={isMobile ? () => setMobilePane("list") : undefined}
              />
            ) : (
              <TagResourcePanel
                tag={selected}
                onOpenResource={onOpenResource}
                onOpenBibliography={onOpenBibliography}
                onEditDetails={isNarrow ? () => setDrawerOpened(true) : undefined}
                onBackToTags={isMobile ? () => setMobilePane("list") : undefined}
              />
            )}
          </Box>
        )}
        {!selected && !isMobile && (
          <Box
            style={{
              flex: 1,
              minWidth: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text size="sm" c="dimmed" p="lg" ta="center">
              {t("tags.studio.selectHint", {
                defaultValue: "Select a tag to edit it.",
              })}
            </Text>
          </Box>
        )}

        {/* Details panel - Desktop */}
        {!isNarrow && selected && (
          <Box
            style={{
              width: 340,
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <ScrollArea style={{ flex: 1 }}>{detailsPanel}</ScrollArea>
          </Box>
        )}
      </Box>

      {/* Mobile Drawer for details panel */}
      <Drawer
        opened={isNarrow && drawerOpened && !!selected}
        onClose={() => setDrawerOpened(false)}
        position="right"
        size="min(380px, 100vw)"
        trapFocus
        withCloseButton
        title={selected?.name || t("tags.studio.details", { defaultValue: "Details" })}
      >
        {selected && detailsPanel}
      </Drawer>

      <Modal
        opened={groupModalOpen}
        onClose={() => {
          setGroupModalOpen(false);
          setNewGroupName("");
        }}
        title={t("tags.studio.createGroup", { defaultValue: "New group" })}
        centered
      >
        <Box
          component="form"
          onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void handleCreateGroup();
          }}
        >
          <Stack gap="sm">
            <TextInput
              label={t("tags.studio.name", { defaultValue: "Name" })}
              placeholder={t("tags.studio.newGroup", { defaultValue: "New group name" })}
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.currentTarget.value)}
              data-autofocus
              required
            />
            <Group justify="flex-end" gap="xs">
              <Button
                variant="default"
                size="xs"
                onClick={() => {
                  setGroupModalOpen(false);
                  setNewGroupName("");
                }}
              >
                {t("common.cancel", { defaultValue: "Cancel" })}
              </Button>
              <Button
                type="submit"
                size="xs"
                loading={creatingGroup}
                disabled={!newGroupName.trim() || creatingGroup}
              >
                {t("tags.studio.createGroup", { defaultValue: "New group" })}
              </Button>
            </Group>
          </Stack>
        </Box>
      </Modal>

      {/* Delete Confirm Modal */}
      <TagConfirmModal
        opened={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={
          selected?.isGroup
            ? t("tags.studio.deleteGroup", { defaultValue: "Delete group" })
            : t("tags.studio.deleteConfirmTitle", { defaultValue: "Delete tag" })
        }
        description={
          selected
            ? selected.isGroup
              ? t("tags.studio.deleteGroupDescription", {
                  name: selected.name,
                  count: plainTags.filter((tag) => tag.parentId === selected.id).length,
                })
              : t("tags.studio.deleteDescription", {
                  name: selected.name,
                  count: selected.total + selected.bibEntries,
                })
            : t("tags.studio.deleteWarning", { defaultValue: "This action cannot be undone." })
        }
        tagName={selected?.name || ""}
        tagDetails=""
        confirmLabel={
          selected?.isGroup
            ? t("tags.studio.deleteGroup", { defaultValue: "Delete group" })
            : t("tags.studio.deleteAction", { defaultValue: "Delete permanently" })
        }
        cancelLabel={t("common.cancel", { defaultValue: "Cancel" })}
        onConfirm={confirmDelete}
        destructive
        loading={busy}
      />

      {/* Merge Confirm Modal */}
      <TagConfirmModal
        opened={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        title={t("tags.studio.mergeConfirmTitle", { defaultValue: "Merge tags" })}
        description={(() => {
          if (!selected) return "";
          const target = tags.find((tag) => tag.id === mergeTarget);
          if (!target) return "";
          const count = selected.total + selected.bibEntries;
          return t("tags.studio.mergeDescription", {
            name: selected.name,
            count,
            targetName: target.name,
            movedCount: count,
          });
        })()}
        tagName={selected?.name || ""}
        tagDetails={t("tags.studio.mergeWarning", {
          defaultValue: "The source tag will be deleted and its children reparented to the target.",
        })}
        confirmLabel={t("tags.studio.mergeAction", { defaultValue: "Merge" })}
        cancelLabel={t("common.cancel", { defaultValue: "Cancel" })}
        onConfirm={confirmMerge}
        destructive
        loading={busy}
      />

      {/* Discard unsaved changes Modal */}
      <TagConfirmModal
        opened={discardModalOpen}
        onClose={cancelDiscard}
        title={t("tags.studio.discardTitle", { defaultValue: "Discard changes?" })}
        description={
          selected
            ? t("tags.studio.discardDescription", { name: selected.name })
            : ""
        }
        tagName={selected?.name || ""}
        tagDetails=""
        confirmLabel={t("tags.studio.discardAction", { defaultValue: "Discard changes" })}
        cancelLabel={t("tags.studio.keepEditing", { defaultValue: "Keep editing" })}
        onConfirm={confirmDiscard}
        destructive={false}
      />
    </Box>
  );
};
