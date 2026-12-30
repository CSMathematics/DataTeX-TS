import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ActionIcon,
  Box,
  Button,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faAnglesDown,
  faAnglesUp,
  faChevronRight,
  faTag,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import { useCursorStore } from "../../stores/cursorStore";
import {
  collectCollapsibleIds,
  computeOutlineNumbers,
  countLabelNodes,
  countSectionNodes,
  findActiveVisibleOutlineId,
  flattenVisibleOutline,
  type OutlineNode,
} from "./outlineHelpers";
import classes from "./OutlineView.module.css";

interface OutlineViewProps {
  content: string;
  documentKey?: string;
  onNavigate: (line: number) => void;
}

const OUTLINE_FETCH_DEBOUNCE_MS = 220;

export const OutlineView = React.memo<OutlineViewProps>(
  ({ content, documentKey = "", onNavigate }) => {
    const { t } = useTranslation();
    const cursorLine = useCursorStore((state) => state.lineNumber);

    const [outline, setOutline] = useState<OutlineNode[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "error">(
      "loading",
    );
    const [hasRefreshError, setHasRefreshError] = useState(false);
    const [requestVersion, setRequestVersion] = useState(0);
    const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
      () => new Set(),
    );
    const [showLabels, setShowLabels] = useState(false);
    const [focusedId, setFocusedId] = useState<string | null>(null);

    const hasLoadedRef = useRef(false);
    const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const prevDocumentKeyRef = useRef(documentKey);

    // Reset outline and collapse state when switching to a different document.
    useEffect(() => {
      if (prevDocumentKeyRef.current !== documentKey) {
        prevDocumentKeyRef.current = documentKey;
        setOutline([]);
        setCollapsedIds(new Set());
        setFocusedId(null);
        setHasRefreshError(false);
        hasLoadedRef.current = false;
      }
    }, [documentKey]);

    useEffect(() => {
      let isMounted = true;

      if (!content.trim()) {
        setOutline([]);
        setStatus("ready");
        setHasRefreshError(false);
        hasLoadedRef.current = true;
        return () => {
          isMounted = false;
        };
      }

      // Stale-while-revalidate: keep existing tree visible during edits.
      if (!hasLoadedRef.current) {
        setStatus("loading");
      }

      const fetchOutline = async () => {
        try {
          const result = await invoke<OutlineNode[]>("get_outline", {
            content,
          });
          if (!isMounted) return;
          setOutline(result);
          setStatus("ready");
          setHasRefreshError(false);
          hasLoadedRef.current = true;
        } catch (err) {
          console.error("Failed to parse outline:", err);
          if (!isMounted) return;
          if (hasLoadedRef.current) {
            setHasRefreshError(true);
          } else {
            setStatus("error");
          }
        }
      };

      const timeoutId = window.setTimeout(
        fetchOutline,
        hasLoadedRef.current ? OUTLINE_FETCH_DEBOUNCE_MS : 0,
      );

      return () => {
        isMounted = false;
        window.clearTimeout(timeoutId);
      };
    }, [content, documentKey, requestVersion]);

    const numbers = useMemo(() => computeOutlineNumbers(outline), [outline]);
    const sectionCount = useMemo(() => countSectionNodes(outline), [outline]);
    const labelCount = useMemo(() => countLabelNodes(outline), [outline]);
    const collapsibleIds = useMemo(
      () => collectCollapsibleIds(outline, showLabels),
      [outline, showLabels],
    );
    const items = useMemo(
      () => flattenVisibleOutline(outline, numbers, collapsedIds, showLabels),
      [outline, numbers, collapsedIds, showLabels],
    );
    const activeId = useMemo(
      () =>
        findActiveVisibleOutlineId(
          outline,
          cursorLine,
          collapsedIds,
          showLabels,
        ),
      [outline, cursorLine, collapsedIds, showLabels],
    );

    const hasCollapsedItems = useMemo(
      () => collapsibleIds.some((id) => collapsedIds.has(id)),
      [collapsibleIds, collapsedIds],
    );
    const hasExpandedItems = useMemo(
      () => collapsibleIds.some((id) => !collapsedIds.has(id)),
      [collapsibleIds, collapsedIds],
    );

    const resolvedFocusedId = useMemo(() => {
      if (focusedId && items.some((item) => item.node.id === focusedId)) {
        return focusedId;
      }
      if (activeId && items.some((item) => item.node.id === activeId)) {
        return activeId;
      }
      return items[0]?.node.id ?? null;
    }, [activeId, focusedId, items]);

    const toggleExpand = useCallback((id: string) => {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
    }, []);

    const expandAll = useCallback(() => {
      setCollapsedIds(new Set());
    }, []);

    const collapseAll = useCallback(() => {
      setCollapsedIds(new Set(collapsibleIds));
    }, [collapsibleIds]);

    const focusItem = useCallback((id: string) => {
      setFocusedId(id);
      const element = itemRefs.current.get(id);
      element?.focus();
    }, []);

    const handleTreeKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>, index: number) => {
        const current = items[index];
        if (!current) return;

        switch (event.key) {
          case "ArrowDown": {
            event.preventDefault();
            const next = items[index + 1];
            if (next) focusItem(next.node.id);
            break;
          }
          case "ArrowUp": {
            event.preventDefault();
            const prev = items[index - 1];
            if (prev) focusItem(prev.node.id);
            break;
          }
          case "Home": {
            event.preventDefault();
            const first = items[0];
            if (first) focusItem(first.node.id);
            break;
          }
          case "End": {
            event.preventDefault();
            const last = items[items.length - 1];
            if (last) focusItem(last.node.id);
            break;
          }
          case "ArrowRight": {
            event.preventDefault();
            if (current.hasChildren && !current.isExpanded) {
              toggleExpand(current.node.id);
            } else if (current.hasChildren && current.isExpanded) {
              const firstChild = items[index + 1];
              if (firstChild && firstChild.parentId === current.node.id) {
                focusItem(firstChild.node.id);
              }
            }
            break;
          }
          case "ArrowLeft": {
            event.preventDefault();
            if (current.hasChildren && current.isExpanded) {
              toggleExpand(current.node.id);
            } else if (current.parentId) {
              focusItem(current.parentId);
            }
            break;
          }
          case "Enter":
          case " ": {
            event.preventDefault();
            onNavigate(current.node.lineNumber);
            break;
          }
          default:
            break;
        }
      },
      [focusItem, items, onNavigate, toggleExpand],
    );

    const setItemRef = useCallback(
      (id: string, element: HTMLDivElement | null) => {
        if (element) {
          itemRefs.current.set(id, element);
        } else {
          itemRefs.current.delete(id);
        }
      },
      [],
    );

    if (status === "loading" && outline.length === 0) {
      return (
        <Box p="md" role="status" aria-live="polite">
          <Text size="sm" c="dimmed">
            {t("sidebar.outlineLoading", { defaultValue: "Loading outline..." })}
          </Text>
        </Box>
      );
    }

    if (status === "error" && outline.length === 0) {
      return (
        <Stack gap="xs" p="md" role="alert">
          <Text size="sm">
            {t("sidebar.outlineError", {
              defaultValue: "Could not load the outline. Try again.",
            })}
          </Text>
          <Button
            type="button"
            variant="subtle"
            size="xs"
            onClick={() => setRequestVersion((version) => version + 1)}
          >
            {t("sidebar.retry", { defaultValue: "Retry" })}
          </Button>
        </Stack>
      );
    }

    if (outline.length === 0) {
      return (
        <Box p="md">
          <Text size="sm" c="dimmed">
            {t("sidebar.noStructure")}
          </Text>
        </Box>
      );
    }

    const summaryText =
      sectionCount > 0
        ? t("sidebar.outlineSections", { count: sectionCount })
        : t("sidebar.outlineLabels", { count: labelCount });

    const labelsToggleLabel = showLabels
      ? t("sidebar.outlineHideLabels", { defaultValue: "Hide labels" })
      : t("sidebar.outlineShowLabels", { defaultValue: "Show labels" });

    return (
      <div className={classes.root}>
        <div className={classes.toolbar}>
          <span className={classes.summary}>{summaryText}</span>
          <div className={classes.toolbarActions}>
            {labelCount > 0 && (
              <Tooltip
                label={`${labelsToggleLabel} (${labelCount})`}
                openDelay={300}
              >
                <ActionIcon
                  type="button"
                  size={24}
                  radius="sm"
                  variant={showLabels ? "light" : "subtle"}
                  color={showLabels ? "blue" : "gray"}
                  aria-label={labelsToggleLabel}
                  aria-pressed={showLabels}
                  onClick={() => setShowLabels((prev) => !prev)}
                >
                  <FontAwesomeIcon
                    icon={faTag}
                    aria-hidden="true"
                    style={{ width: 11, height: 11 }}
                  />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip
              label={t("sidebar.outlineExpandAll", {
                defaultValue: "Expand all",
              })}
              openDelay={300}
            >
              <ActionIcon
                type="button"
                size={24}
                radius="sm"
                variant="subtle"
                color="gray"
                disabled={!hasCollapsedItems}
                aria-label={t("sidebar.outlineExpandAll", {
                  defaultValue: "Expand all",
                })}
                onClick={expandAll}
              >
                <FontAwesomeIcon
                  icon={faAnglesDown}
                  aria-hidden="true"
                  style={{ width: 11, height: 11 }}
                />
              </ActionIcon>
            </Tooltip>
            <Tooltip
              label={t("sidebar.outlineCollapseAll", {
                defaultValue: "Collapse all",
              })}
              openDelay={300}
            >
              <ActionIcon
                type="button"
                size={24}
                radius="sm"
                variant="subtle"
                color="gray"
                disabled={!hasExpandedItems}
                aria-label={t("sidebar.outlineCollapseAll", {
                  defaultValue: "Collapse all",
                })}
                onClick={collapseAll}
              >
                <FontAwesomeIcon
                  icon={faAnglesUp}
                  aria-hidden="true"
                  style={{ width: 11, height: 11 }}
                />
              </ActionIcon>
            </Tooltip>
          </div>
        </div>

        {hasRefreshError && (
          <div className={classes.refreshError} role="alert">
            <span>
              {t("sidebar.outlineError", {
                defaultValue: "Could not load the outline. Try again.",
              })}
            </span>
            <Button
              type="button"
              variant="subtle"
              size="compact-xs"
              onClick={() => setRequestVersion((version) => version + 1)}
            >
              {t("sidebar.retry", { defaultValue: "Retry" })}
            </Button>
          </div>
        )}

        <ScrollArea className={classes.scrollArea} type="hover">
          {items.length === 0 ? (
            <Stack gap="xs" p="md" align="flex-start">
              <Text size="sm" c="dimmed">
                {t("sidebar.noStructure")}
              </Text>
              {labelCount > 0 && !showLabels && (
                <Button
                  type="button"
                  variant="subtle"
                  size="compact-xs"
                  onClick={() => setShowLabels(true)}
                >
                  {`${labelsToggleLabel} (${labelCount})`}
                </Button>
              )}
            </Stack>
          ) : (
            <div
              className={classes.tree}
              role="tree"
              aria-label={t("sidebar.outlineTreeAria", {
                defaultValue: "Document structure",
              })}
            >
              {items.map((item, index) => {
                const { node } = item;
                const isActive = activeId === node.id;
                const isLabel = node.kind === "label";
                const isStarredHeading =
                  node.starred &&
                  node.kind !== "label" &&
                  node.kind !== "paragraph" &&
                  node.kind !== "subparagraph";
                const tooltipText = isLabel
                  ? `${t("sidebar.labelPrefix", { defaultValue: "Label: " })}${node.title} · ${t("sidebar.outlineLineTooltip", { line: node.lineNumber, defaultValue: `Line ${node.lineNumber}` })}`
                  : `${item.number ? `${item.number} ` : ""}${node.title} · ${t("sidebar.outlineLineTooltip", { line: node.lineNumber, defaultValue: `Line ${node.lineNumber}` })}`;
                const expandLabel = item.isExpanded
                  ? t("sidebar.outlineCollapseItem", {
                      title: item.displayTitle,
                      defaultValue: `Collapse: ${item.displayTitle}`,
                    })
                  : t("sidebar.outlineExpandItem", {
                      title: item.displayTitle,
                      defaultValue: `Expand: ${item.displayTitle}`,
                    });
                const lineBadge = t("sidebar.outlineLineBadge", {
                  line: node.lineNumber,
                  defaultValue: `L${node.lineNumber}`,
                });

                return (
                  <div
                    key={node.id}
                    ref={(el) => setItemRef(node.id, el)}
                    role="treeitem"
                    aria-level={item.depth + 1}
                    aria-expanded={
                      item.hasChildren ? item.isExpanded : undefined
                    }
                    aria-current={isActive ? "location" : undefined}
                    tabIndex={resolvedFocusedId === node.id ? 0 : -1}
                    className={classes.item}
                    data-kind={node.kind}
                    data-active={isActive ? "true" : "false"}
                    data-line-number={node.lineNumber}
                    style={
                      {
                        "--outline-depth": item.depth,
                      } as React.CSSProperties
                    }
                    onFocus={() => setFocusedId(node.id)}
                    onKeyDown={(event) => handleTreeKeyDown(event, index)}
                  >
                    {Array.from({ length: item.depth }, (_, guideIndex) => (
                      <span
                        key={guideIndex}
                        aria-hidden="true"
                        className={classes.guide}
                        style={{ left: 15 + guideIndex * 14 }}
                      />
                    ))}

                    {item.hasChildren ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        className={classes.chevronButton}
                        aria-label={expandLabel}
                        onClick={(event) => {
                          event.stopPropagation();
                          setFocusedId(node.id);
                          toggleExpand(node.id);
                        }}
                      >
                        <FontAwesomeIcon
                          icon={faChevronRight}
                          aria-hidden="true"
                          className={classes.chevronIcon}
                          data-expanded={item.isExpanded ? "true" : "false"}
                        />
                      </button>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={classes.chevronSpacer}
                      />
                    )}

                    <Tooltip
                      label={tooltipText}
                      position="right"
                      openDelay={450}
                      multiline
                      maw={320}
                    >
                      <button
                        type="button"
                        tabIndex={-1}
                        className={classes.labelButton}
                        onClick={() => {
                          setFocusedId(node.id);
                          onNavigate(node.lineNumber);
                        }}
                      >
                        {isLabel ? (
                          <FontAwesomeIcon
                            icon={faTag}
                            aria-hidden="true"
                            className={classes.labelIcon}
                          />
                        ) : item.number ? (
                          <span className={classes.number}>{item.number}</span>
                        ) : isStarredHeading ? (
                          <span
                            aria-hidden="true"
                            className={classes.starredMarker}
                          >
                            ∗
                          </span>
                        ) : null}

                        <span className={classes.title}>
                          {item.displayTitle}
                        </span>

                        <span className={classes.lineBadge}>{lineBadge}</span>
                      </button>
                    </Tooltip>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </div>
    );
  },
);
