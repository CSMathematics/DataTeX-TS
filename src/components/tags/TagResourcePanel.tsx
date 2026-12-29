import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  ScrollArea,
  Select,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faArrowLeft,
  faBook,
  faBox,
  faFile,
  faFileCode,
  faFileLines,
  faImage,
  faMagnifyingGlass,
  faPen,
  faTable,
  faTerminal,
  faUpRightFromSquare,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useTagStore } from "../../stores/tagStore";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { tagService } from "../../services/tagService";
import type { Tag } from "../../types/tags";
import { filterResourcesByTags } from "../database/tagFiltering";
import classes from "./TagResourcePanel.module.css";

interface TagResourcePanelProps {
  tag: Tag;
  onOpenResource?: (resource: Resource) => void;
  onOpenBibliography?: (tagName: string) => void;
  onEditDetails?: () => void;
  onBackToTags?: () => void;
}

const KIND_META: { kind: string; labelKey: string; icon: IconDefinition }[] = [
  { kind: "file", labelKey: "files", icon: faFileCode },
  { kind: "document", labelKey: "documents", icon: faFileLines },
  { kind: "table", labelKey: "tables", icon: faTable },
  { kind: "figure", labelKey: "figures", icon: faImage },
  { kind: "command", labelKey: "commands", icon: faTerminal },
  { kind: "package", labelKey: "packages", icon: faBox },
  { kind: "class", labelKey: "classes", icon: faFileCode },
  { kind: "preamble", labelKey: "preambles", icon: faFileLines },
  { kind: "bibliography", labelKey: "bibliography", icon: faBook },
];

const PAGE_SIZE = 100;

const resourceTitle = (resource: Resource): string =>
  resource.title ||
  resource.path.split(/[/\\]/).pop() ||
  resource.id;

export const TagResourcePanel: React.FC<TagResourcePanelProps> = ({
  tag,
  onOpenResource,
  onOpenBibliography,
  onEditDetails,
  onBackToTags,
}) => {
  const { t } = useTranslation();
  const resourceTags = useTagStore((state) => state.resourceTags);
  const loadResourceTags = useTagStore((state) => state.loadResourceTags);
  const removeTagsFromResources = useTagStore(
    (state) => state.removeTagsFromResources,
  );
  const collections = useDatabaseStore((state) => state.collections);
  const fetchCollections = useDatabaseStore((state) => state.fetchCollections);

  const [resources, setResources] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [kind, setKind] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    void loadResourceTags();
  }, [loadResourceTags]);

  useEffect(() => {
    if (collections.length === 0) {
      void fetchCollections();
    }
  }, [collections.length, fetchCollections]);

  const loadResources = useCallback(async () => {
    if (collections.length === 0) {
      setResources([]);
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await tagService.listResources(
        collections.map((collection) => collection.name),
      );
      setResources(rows);
    } catch (error) {
      setLoadError(String(error));
    } finally {
      setLoading(false);
    }
  }, [collections]);

  useEffect(() => {
    let cancelled = false;
    if (collections.length === 0) {
      setResources([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    tagService
      .listResources(collections.map((collection) => collection.name))
      .then((rows) => {
        if (!cancelled) setResources(rows);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(String(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collections]);

  useEffect(() => {
    setSearch("");
    setKind("all");
    setVisibleLimit(PAGE_SIZE);
  }, [tag.id]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [deferredSearch, kind]);

  const tagResources = useMemo(
    () =>
      filterResourcesByTags(resources, resourceTags, {
        allOf: [tag.id],
        anyOf: [],
        noneOf: [],
      }),
    [resources, resourceTags, tag.id],
  );

  const kindCounts = useMemo(() => {
    const counts = new Map<string, number>();
    tagResources.forEach((resource) => {
      counts.set(resource.kind, (counts.get(resource.kind) ?? 0) + 1);
    });
    return counts;
  }, [tagResources]);

  useEffect(() => {
    if (kind !== "all" && !kindCounts.has(kind)) {
      setKind("all");
    }
  }, [kind, kindCounts]);

  const kindLabel = useCallback(
    (value: string) => {
      const meta = KIND_META.find((item) => item.kind === value);
      if (!meta) return value;
      return t(`tags.studio.types.${meta.labelKey}`, { defaultValue: value });
    },
    [t],
  );

  const kindIcon = (value: string): IconDefinition =>
    KIND_META.find((item) => item.kind === value)?.icon ?? faFile;

  const kindOptions = useMemo(() => {
    const options = [
      {
        value: "all",
        label: `${t("tags.studio.resourcePanel.allTypes", {
          defaultValue: "All types",
        })} (${tagResources.length})`,
      },
    ];
    const ordered = KIND_META.map((item) => item.kind).filter((value) =>
      kindCounts.has(value),
    );
    const extra = [...kindCounts.keys()]
      .filter((value) => !KIND_META.some((item) => item.kind === value))
      .sort();
    [...ordered, ...extra].forEach((value) => {
      options.push({
        value,
        label: `${kindLabel(value)} (${kindCounts.get(value) ?? 0})`,
      });
    });
    return options;
  }, [kindCounts, kindLabel, t, tagResources.length]);

  const filteredResources = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    return tagResources
      .filter((resource) => {
        if (kind !== "all" && resource.kind !== kind) return false;
        if (!query) return true;
        const title = resourceTitle(resource).toLowerCase();
        return (
          title.includes(query) ||
          resource.path.toLowerCase().includes(query) ||
          resource.collection.toLowerCase().includes(query)
        );
      })
      .slice()
      .sort((a, b) =>
        resourceTitle(a).localeCompare(resourceTitle(b), undefined, {
          sensitivity: "base",
        }),
      );
  }, [tagResources, kind, deferredSearch]);

  const visibleResources = filteredResources.slice(0, visibleLimit);
  const remaining = filteredResources.length - visibleResources.length;
  const filtersActive = search.trim() !== "" || kind !== "all";

  const clearFilters = () => {
    setSearch("");
    setKind("all");
  };

  const handleRemove = async (resource: Resource) => {
    if (removingId) return;
    setRemovingId(resource.id);
    try {
      await removeTagsFromResources([resource.id], [tag.id]);
      notifications.show({
        title: t("tags.studio.resourcePanel.removed", {
          defaultValue: "Tag removed",
        }),
        message: t("tags.studio.resourcePanel.removedFrom", {
          defaultValue: "«{{tag}}» removed from {{title}}",
          tag: tag.name,
          title: resourceTitle(resource),
        }),
        color: "green",
        autoClose: 2500,
      });
    } catch (error) {
      notifications.show({
        title: t("common.error", { defaultValue: "Error" }),
        message: String(error),
        color: "red",
        autoClose: 5000,
      });
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <Box className={classes.panel}>
      <Box className={classes.header}>
        <Group gap="xs" justify="space-between" wrap="wrap">
          <Group gap="xs" style={{ minWidth: 0 }}>
            {onBackToTags && (
              <ActionIcon
                variant="subtle"
                size="md"
                aria-label={t("tags.studio.resourcePanel.backToTags", {
                  defaultValue: "Back to tag list",
                })}
                onClick={onBackToTags}
              >
                <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" />
              </ActionIcon>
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
            <Text component="h2" m={0} size="md" fw={600} truncate>
              {tag.name}
            </Text>
            <Badge variant="light" style={{ fontVariantNumeric: "tabular-nums" }}>
              {t("tags.studio.resourcePanel.count", {
                count: tagResources.length,
                defaultValue: "{{count}} resources",
              })}
            </Badge>
          </Group>
          {onEditDetails && (
            <Button
              size="xs"
              variant="light"
              leftSection={<FontAwesomeIcon icon={faPen} aria-hidden="true" />}
              onClick={onEditDetails}
            >
              {t("tags.studio.editTag", { defaultValue: "Edit tag" })}
            </Button>
          )}
        </Group>
        {tag.description && (
          <Text size="xs" c="dimmed" mt={4}>
            {tag.description}
          </Text>
        )}
        {tag.bibEntries > 0 && (
          <Group gap={6} mt={4} wrap="wrap">
            <Text size="xs" c="dimmed">
              {t("tags.studio.resourcePanel.bibNote", {
                count: tag.bibEntries,
                defaultValue: "Also used by {{count}} bibliography entries",
              })}
            </Text>
            {onOpenBibliography && (
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={() => onOpenBibliography(tag.name)}
              >
                {t("tags.studio.resourcePanel.openBibliography", {
                  defaultValue: "Open Bibliography",
                })}
              </Button>
            )}
          </Group>
        )}
      </Box>

      <Box className={classes.toolbar}>
        <Group gap="xs" wrap="wrap" align="center">
          <TextInput
            size="xs"
            w={240}
            style={{ maxWidth: "100%" }}
            aria-label={t("tags.studio.resourcePanel.search", {
              defaultValue: "Search this tag",
            })}
            placeholder={t("tags.studio.resourcePanel.search", {
              defaultValue: "Search this tag",
            })}
            leftSection={
              <FontAwesomeIcon
                icon={faMagnifyingGlass}
                style={{ width: 12 }}
                aria-hidden="true"
              />
            }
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
                  <FontAwesomeIcon
                    icon={faXmark}
                    style={{ width: 12 }}
                    aria-hidden="true"
                  />
                </ActionIcon>
              ) : undefined
            }
          />
          <Select
            size="xs"
            w={200}
            data={kindOptions}
            value={kind}
            onChange={(value) => setKind(value || "all")}
            allowDeselect={false}
            aria-label={t("tags.studio.resourcePanel.allTypes", {
              defaultValue: "All types",
            })}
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
      </Box>

      <ScrollArea style={{ flex: 1 }}>
        {loading && resources.length === 0 ? (
          <Box className={classes.empty}>
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              {t("common.loading", { defaultValue: "Loading..." })}
            </Text>
          </Box>
        ) : loadError ? (
          <Box p="md">
            <Alert
              color="var(--app-danger)"
              variant="light"
              title={t("common.error", { defaultValue: "Error" })}
            >
              <Group justify="space-between" gap="sm" wrap="wrap">
                <Text size="sm">{loadError}</Text>
                <Button
                  size="xs"
                  variant="subtle"
                  color="var(--app-danger)"
                  onClick={() => void loadResources()}
                >
                  {t("common.refresh", { defaultValue: "Refresh" })}
                </Button>
              </Group>
            </Alert>
          </Box>
        ) : tagResources.length === 0 ? (
          <Box className={classes.empty}>
            <Text size="sm" fw={500}>
              {t("tags.studio.resourcePanel.empty", {
                defaultValue: "No resources have this tag yet",
              })}
            </Text>
            <Text size="sm" c="dimmed">
              {t("tags.studio.resourcePanel.emptyHint", {
                defaultValue:
                  "Add this tag from the Database table or the Inspector.",
              })}
            </Text>
          </Box>
        ) : filteredResources.length === 0 ? (
          <Box className={classes.empty}>
            <Text size="sm" fw={500}>
              {t("tags.studio.resourcePanel.noMatch", {
                defaultValue: "No resources match these filters",
              })}
            </Text>
            {filtersActive && (
              <Button size="xs" variant="light" onClick={clearFilters}>
                {t("tags.studio.clearFilters", {
                  defaultValue: "Clear filters",
                })}
              </Button>
            )}
          </Box>
        ) : (
          <>
            <Box component="ul" className={classes.list}>
              {visibleResources.map((resource) => {
                const title = resourceTitle(resource);
                const removeLabel = t("tags.studio.resourcePanel.remove", {
                  defaultValue: "Remove tag",
                });
                return (
                  <Box component="li" key={resource.id} className={classes.row}>
                    <FontAwesomeIcon
                      icon={kindIcon(resource.kind)}
                      aria-hidden="true"
                      style={{
                        width: 14,
                        flexShrink: 0,
                        color: "var(--mantine-color-dimmed)",
                      }}
                    />
                    <Box style={{ minWidth: 0, flex: 1 }}>
                      <Text size="sm" fw={500} truncate>
                        {title}
                      </Text>
                      <Group gap={6} wrap="nowrap">
                        <Badge size="xs" variant="light" color="var(--app-text-muted)">
                          {kindLabel(resource.kind)}
                        </Badge>
                        <Text size="xs" c="dimmed" truncate>
                          {resource.collection}
                          {resource.path ? ` · ${resource.path}` : ""}
                        </Text>
                      </Group>
                    </Box>
                    <Button
                      size="xs"
                      variant="light"
                      leftSection={
                        <FontAwesomeIcon
                          icon={faUpRightFromSquare}
                          aria-hidden="true"
                        />
                      }
                      disabled={!onOpenResource || !resource.path}
                      onClick={() => onOpenResource?.(resource)}
                    >
                      {t("tags.studio.resourcePanel.open", {
                        defaultValue: "Open",
                      })}
                    </Button>
                    <Tooltip label={removeLabel} withArrow>
                      <ActionIcon
                        size="md"
                        variant="subtle"
                        color="var(--app-danger)"
                        aria-label={`${removeLabel}: ${title}`}
                        loading={removingId === resource.id}
                        disabled={!!removingId}
                        onClick={() => void handleRemove(resource)}
                      >
                        <FontAwesomeIcon
                          icon={faXmark}
                          aria-hidden="true"
                          style={{ width: 14 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                  </Box>
                );
              })}
            </Box>
            {remaining > 0 && (
              <Box p="sm" style={{ display: "flex", justifyContent: "center" }}>
                <Button
                  size="xs"
                  variant="light"
                  onClick={() => setVisibleLimit((limit) => limit + PAGE_SIZE)}
                >
                  {t("tags.studio.resourcePanel.showMore", {
                    remaining,
                    defaultValue: "Show more ({{remaining}} left)",
                  })}
                </Button>
              </Box>
            )}
          </>
        )}
      </ScrollArea>
    </Box>
  );
};
