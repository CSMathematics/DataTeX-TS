import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Drawer,
  Group,
  Loader,
  Menu,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
  useComputedColorScheme,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faChevronDown,
  faCloud,
  faCodeBranch,
  faCopy,
  faMagnifyingGlass,
  faPencilAlt,
  faPlus,
  faSync,
  faTag,
  faTrash,
  faTriangleExclamation,
  faUndo,
} from "@fortawesome/free-solid-svg-icons";
import { formatDistanceToNow } from "date-fns";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";

export interface GitRefInfo {
  name: string;
  kind: "head" | "branch" | "remote" | "tag" | string;
}

export interface GitCommitInfo {
  id: string;
  short_id: string;
  message: string;
  author_name: string;
  author_email: string;
  timestamp: number;
  parent_ids: string[];
  refs?: string[];
  ref_details?: GitRefInfo[];
}

export interface BranchInfo {
  name: string;
  is_head: boolean;
  is_remote: boolean;
  commit_id?: string | null;
}

export interface TagInfo {
  name: string;
  commit_id: string;
  message: string | null;
  tagger: string | null;
  timestamp: number | null;
}

export interface GitCommitFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

export interface GitCommitDetails {
  id: string;
  short_id: string;
  message: string;
  author_name: string;
  author_email: string;
  timestamp: number;
  parent_ids: string[];
  refs: GitRefInfo[];
  files: GitCommitFile[];
  additions: number;
  deletions: number;
}

export type ResetMode = "soft" | "mixed" | "hard";

export interface GitGraphViewProps {
  repoPath: string;
  commits: GitCommitInfo[];
  loading: boolean;
  headCommitId: string | null;
  branches: BranchInfo[];
  branchFilter: string;
  onBranchFilterChange: (value: string) => void;
  hasMore: boolean;
  onLoadMore: () => void;
  onRefresh: () => void;
  onCheckoutCommit: (commitId: string) => Promise<void>;
  onCherryPick: (commitId: string) => Promise<void>;
  onRevertCommit: (commitId: string) => Promise<void>;
  onReset: (commitId: string, mode: ResetMode) => Promise<void>;
  onCreateBranchAt: (name: string, commitId: string) => Promise<void>;
  onCreateTagAt: (
    name: string,
    message: string,
    commitId: string,
  ) => Promise<void>;
  onDeleteTag: (name: string) => Promise<void>;
  onSwitchBranch: (name: string) => Promise<void>;
  onDeleteBranch: (name: string) => Promise<void>;
  onRenameBranch: (name: string) => void;
  onMergeBranch: (name: string) => Promise<void>;
}

interface GraphNode {
  commit: GitCommitInfo;
  firstLine: string;
  relativeTime: string;
  x: number;
  y: number;
  color: string;
  lane: number;
  refs: GitRefInfo[];
}

interface GraphEdgePath {
  d: string;
  color: string;
}

const LANES_COLORS_LIGHT = [
  "#0891b2",
  "#db2777",
  "#16a34a",
  "#ea580c",
  "#7c3aed",
  "#2563eb",
  "#b45309",
];

const LANES_COLORS_DARK = [
  "#00bcd4",
  "#e91e63",
  "#4caf50",
  "#ff9800",
  "#9c27b0",
  "#2196f3",
  "#ffeb3b",
];

const ROW_HEIGHTS: Record<string, number> = {
  compact: 28,
  comfortable: 34,
};

const X_SPACING = 20;
const CIRCLE_RADIUS = 5;
const OVERSCAN = 6;

function getCommitRefs(commit: GitCommitInfo): GitRefInfo[] {
  if (commit.ref_details && commit.ref_details.length > 0) {
    return commit.ref_details;
  }
  return (commit.refs ?? []).map((name) => ({ name, kind: "branch" }));
}

const CommitTooltipContent = React.memo<{ commit: GitCommitInfo }>(
  ({ commit }) => (
    <Box style={{ maxWidth: 350 }}>
      <Text size="sm" fw={600} mb={4}>
        {commit.message}
      </Text>
      <Text size="xs" c="dimmed">
        SHA: {commit.id}
      </Text>
      <Text size="xs" c="dimmed">
        {commit.author_name} &lt;{commit.author_email}&gt;
      </Text>
      <Text size="xs" c="dimmed">
        {new Date(commit.timestamp * 1000).toLocaleString()}
      </Text>
      {commit.parent_ids.length > 0 && (
        <Text size="xs" c="dimmed">
          {commit.parent_ids.map((p) => p.slice(0, 7)).join(", ")}
        </Text>
      )}
    </Box>
  ),
);

interface RefBadgeProps {
  gitRef: GitRefInfo;
  commitId: string;
  onAction: (gitRef: GitRefInfo, action: string, commitId: string) => void;
}

const RefBadge = React.memo<RefBadgeProps>(({ gitRef, commitId, onAction }) => {
  const { t } = useTranslation();
  const isDetachedHead = gitRef.kind === "head" && gitRef.name === "HEAD";
  const isLocalHead = gitRef.kind === "head" && !isDetachedHead;
  const isLocalBranch = gitRef.kind === "branch";
  const isRemote = gitRef.kind === "remote";
  const isTag = gitRef.kind === "tag";

  let color = "teal";
  let variant: "filled" | "light" | "outline" = "light";
  let icon = faCodeBranch;

  if (isLocalHead || isDetachedHead) {
    color = "blue";
    variant = "filled";
    icon = faCheck;
  } else if (isRemote) {
    color = "gray";
    variant = "outline";
    icon = faCloud;
  } else if (isTag) {
    color = "orange";
    icon = faTag;
  }

  const run = (action: string) => {
    onAction(gitRef, action, commitId);
  };

  return (
    <Menu shadow="md" width={210} position="bottom-start" withinPortal>
      <Menu.Target>
        <Badge
          size="xs"
          color={color}
          variant={variant}
          leftSection={<FontAwesomeIcon icon={icon} size="xs" />}
          style={{
            textTransform: "none",
            cursor: "pointer",
            flexShrink: 0,
            maxWidth: 160,
          }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.stopPropagation()}
        >
          <Text span size="xs" truncate>
            {gitRef.name}
          </Text>
        </Badge>
      </Menu.Target>
      <Menu.Dropdown onClick={(event) => event.stopPropagation()}>
        <Menu.Label>
          {isTag
            ? t("git.graph.actions.tag")
            : t("git.graph.actions.branch")}
        </Menu.Label>
        <Menu.Item
          leftSection={<FontAwesomeIcon icon={faCopy} />}
          onClick={() => run("copyName")}
        >
          {t("git.graph.actions.copyName")}
        </Menu.Item>
        {isLocalBranch && (
          <Menu.Item
            leftSection={<FontAwesomeIcon icon={faCheck} />}
            onClick={() => run("switch")}
          >
            {t("git.graph.actions.switchBranch")}
          </Menu.Item>
        )}
        {(isLocalBranch || isLocalHead) && (
          <Menu.Item
            leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
            onClick={() => run("merge")}
          >
            {t("git.graph.actions.mergeIntoCurrent")}
          </Menu.Item>
        )}
        {isTag && (
          <Menu.Item
            leftSection={<FontAwesomeIcon icon={faPlus} />}
            onClick={() => run("branchFrom")}
          >
            {t("git.graph.actions.createBranchFromTag")}
          </Menu.Item>
        )}
        {isLocalBranch && (
          <Menu.Item
            leftSection={<FontAwesomeIcon icon={faPencilAlt} />}
            onClick={() => run("rename")}
          >
            {t("git.graph.actions.renameBranch")}
          </Menu.Item>
        )}
        {isLocalHead && (
          <Menu.Item
            leftSection={<FontAwesomeIcon icon={faPencilAlt} />}
            onClick={() => run("rename")}
          >
            {t("git.graph.actions.renameBranch")}
          </Menu.Item>
        )}
        {isLocalBranch && (
          <Menu.Item
            color="var(--app-danger)"
            leftSection={<FontAwesomeIcon icon={faTrash} />}
            onClick={() => run("deleteBranch")}
          >
            {t("git.graph.actions.deleteBranch")}
          </Menu.Item>
        )}
        {isTag && (
          <Menu.Item
            color="var(--app-danger)"
            leftSection={<FontAwesomeIcon icon={faTrash} />}
            onClick={() => run("deleteTag")}
          >
            {t("git.graph.actions.deleteTag")}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
});

interface GitGraphRowProps {
  node: GraphNode;
  rowHeight: number;
  contentPadding: number;
  selected: boolean;
  isHeadCommit: boolean;
  showTags: boolean;
  onSelect: (commit: GitCommitInfo) => void;
  onOpenMenu: (commit: GitCommitInfo, event: React.MouseEvent<HTMLDivElement>) => void;
  onBadgeAction: (gitRef: GitRefInfo, action: string, commitId: string) => void;
}

const GitGraphRow = React.memo<GitGraphRowProps>(
  ({
    node,
    rowHeight,
    contentPadding,
    selected,
    isHeadCommit,
    showTags,
    onSelect,
    onOpenMenu,
    onBadgeAction,
  }) => {
    const { commit, firstLine, relativeTime, refs } = node;
    const visibleRefs = showTags
      ? refs
      : refs.filter((r) => r.kind !== "tag");

    return (
      <Tooltip
        label={<CommitTooltipContent commit={commit} />}
        position="right"
        withArrow
        multiline
        openDelay={350}
      >
        <Box
          onClick={() => onSelect(commit)}
          onContextMenu={(event) => onOpenMenu(commit, event)}
          style={{
            height: rowHeight,
            display: "flex",
            alignItems: "center",
            paddingLeft: contentPadding,
            paddingRight: 8,
            cursor: "pointer",
            backgroundColor: selected
              ? "var(--mantine-primary-color-light)"
              : isHeadCommit
                ? "var(--mantine-primary-color-light-hover)"
                : "transparent",
            borderBottom: "1px solid var(--mantine-color-default-border)",
          }}
        >
          <Group
            gap="xs"
            wrap="nowrap"
            style={{ width: "100%", overflow: "hidden" }}
          >
            <Text
              size="xs"
              c="dimmed"
              style={{ fontFamily: "monospace", minWidth: 58 }}
            >
              {commit.short_id}
            </Text>

            {visibleRefs.length > 0 && (
              <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
                {visibleRefs.map((gitRef) => (
                  <RefBadge
                    key={`${gitRef.kind}-${gitRef.name}`}
                    gitRef={gitRef}
                    commitId={commit.id}
                    onAction={onBadgeAction}
                  />
                ))}
              </Group>
            )}

            <Text
              size="sm"
              truncate
              fw={isHeadCommit ? 600 : 400}
              style={{ flex: 1 }}
            >
              {firstLine}
            </Text>

            <Text
              size="xs"
              c="dimmed"
              style={{ minWidth: 80, maxWidth: 110 }}
              truncate
            >
              {commit.author_name}
            </Text>

            <Text
              size="xs"
              c="dimmed"
              style={{ minWidth: 70 }}
              ta="right"
              truncate
            >
              {relativeTime}
            </Text>
          </Group>
        </Box>
      </Tooltip>
    );
  },
);

const FILE_STATUS_COLORS: Record<string, string> = {
  added: "green",
  modified: "yellow",
  deleted: "red",
  renamed: "blue",
  copied: "blue",
  changed: "gray",
};

const FILE_STATUS_LETTERS: Record<string, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  changed: "?",
};

export const GitGraphView: React.FC<GitGraphViewProps> = React.memo(
  ({
    repoPath,
    commits,
    loading,
    headCommitId,
    branches,
    branchFilter,
    onBranchFilterChange,
    hasMore,
    onLoadMore,
    onRefresh,
    onCheckoutCommit,
    onCherryPick,
    onRevertCommit,
    onReset,
    onCreateBranchAt,
    onCreateTagAt,
    onDeleteTag,
    onSwitchBranch,
    onDeleteBranch,
    onRenameBranch,
    onMergeBranch,
  }) => {
    const { t } = useTranslation();
    const colorScheme = useComputedColorScheme("dark");
    const laneColors = colorScheme === "dark" ? LANES_COLORS_DARK : LANES_COLORS_LIGHT;

    // Toolbar state
    const [search, setSearch] = useState("");
    const [authorFilter, setAuthorFilter] = useState<string | null>(null);
    const [showTags, setShowTags] = useState(true);
    const [density, setDensity] = useState<string>("comfortable");

    // Selection & drawer
    const [selectedCommitId, setSelectedCommitId] = useState<string | null>(
      null,
    );
    const [details, setDetails] = useState<GitCommitDetails | null>(null);
    const [detailsLoading, setDetailsLoading] = useState(false);

    // Context menu
    const [contextMenu, setContextMenu] = useState<{
      commit: GitCommitInfo;
      x: number;
      y: number;
    } | null>(null);

    // Dialog state
    const [branchModalCommit, setBranchModalCommit] = useState<string | null>(
      null,
    );
    const [branchNameInput, setBranchNameInput] = useState("");
    const [tagModalCommit, setTagModalCommit] = useState<string | null>(null);
    const [tagNameInput, setTagNameInput] = useState("");
    const [tagMessageInput, setTagMessageInput] = useState("");
    const [resetModalCommit, setResetModalCommit] = useState<string | null>(
      null,
    );
    const [resetMode, setResetMode] = useState<ResetMode | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const [copiedId, setCopiedId] = useState<string | null>(null);
    const copyTimerRef = useRef<number | null>(null);

    // Virtualization
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(600);

    const rowHeight = ROW_HEIGHTS[density] ?? ROW_HEIGHTS.comfortable;

    useEffect(
      () => () => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
      },
      [],
    );

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => setViewportHeight(el.clientHeight);
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    const authors = useMemo(() => {
      const set = new Set<string>();
      for (const commit of commits) {
        if (commit.author_name) set.add(commit.author_name);
      }
      return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [commits]);

    const filteredCommits = useMemo(() => {
      const query = search.trim().toLowerCase();
      return commits.filter((commit) => {
        if (authorFilter && commit.author_name !== authorFilter) return false;
        if (!query) return true;
        return (
          commit.message.toLowerCase().includes(query) ||
          commit.author_name.toLowerCase().includes(query) ||
          commit.id.toLowerCase().includes(query) ||
          commit.short_id.toLowerCase().includes(query)
        );
      });
    }, [commits, search, authorFilter]);

    const { nodes, regularEdges, mergeEdges, maxLane, height } = useMemo(() => {
      const computedNodes: GraphNode[] = [];
      const computedRegularEdges: GraphEdgePath[] = [];
      const computedMergeEdges: GraphEdgePath[] = [];
      const lanes: (string | null)[] = [];
      let computedMaxLane = 0;

      for (let index = 0; index < filteredCommits.length; index++) {
        const commit = filteredCommits[index];
        let laneIndex = lanes.indexOf(commit.id);

        if (laneIndex !== -1) {
          lanes[laneIndex] = null;
        } else {
          let freeSlot = lanes.indexOf(null);
          if (freeSlot === -1) {
            lanes.push(null);
            freeSlot = lanes.length - 1;
          }
          laneIndex = freeSlot;
        }

        if (laneIndex > computedMaxLane) {
          computedMaxLane = laneIndex;
        }

        const color = laneColors[laneIndex % laneColors.length];
        const x = laneIndex * X_SPACING + X_SPACING / 2;
        const y = index * rowHeight + rowHeight / 2;
        const newlineIdx = commit.message.indexOf("\n");
        const firstLine =
          newlineIdx === -1
            ? commit.message
            : commit.message.slice(0, newlineIdx);
        const relativeTime = formatDistanceToNow(
          new Date(commit.timestamp * 1000),
          { addSuffix: true },
        );

        computedNodes.push({
          commit,
          firstLine,
          relativeTime,
          x,
          y,
          color,
          lane: laneIndex,
          refs: getCommitRefs(commit),
        });

        const parentIds = commit.parent_ids;
        if (parentIds.length > 0) {
          lanes[laneIndex] = parentIds[0];
        }

        for (let i = 1; i < parentIds.length; i++) {
          const parentId = parentIds[i];
          if (lanes.indexOf(parentId) === -1) {
            const freeSlot = lanes.indexOf(null);
            if (freeSlot === -1) {
              lanes.push(parentId);
            } else {
              lanes[freeSlot] = parentId;
            }
          }
        }
      }

      const nodeMap = new Map<string, GraphNode>();
      for (const node of computedNodes) {
        nodeMap.set(node.commit.id, node);
      }

      const half = rowHeight / 2;
      for (const node of computedNodes) {
        const parentIds = node.commit.parent_ids;
        for (let pidIndex = 0; pidIndex < parentIds.length; pidIndex++) {
          const parentNode = nodeMap.get(parentIds[pidIndex]);
          const isMerge = pidIndex > 0;
          const p2x = parentNode ? parentNode.x : node.x;
          const p2y = parentNode ? parentNode.y : node.y + rowHeight;
          const d = `M ${node.x} ${node.y} C ${node.x} ${node.y + half}, ${p2x} ${p2y - half}, ${p2x} ${p2y}`;

          if (parentNode && isMerge) {
            computedMergeEdges.push({ d, color: parentNode.color });
          } else {
            computedRegularEdges.push({ d, color: node.color });
          }
        }
      }

      return {
        nodes: computedNodes,
        regularEdges: computedRegularEdges,
        mergeEdges: computedMergeEdges,
        maxLane: computedMaxLane,
        height: filteredCommits.length * rowHeight,
      };
    }, [filteredCommits, rowHeight, laneColors]);

    const contentPadding = (maxLane + 1) * X_SPACING + 12;

    const startIndex = Math.max(
      0,
      Math.floor(scrollTop / rowHeight) - OVERSCAN,
    );
    const endIndex = Math.min(
      nodes.length,
      Math.ceil((scrollTop + viewportHeight) / rowHeight) + OVERSCAN,
    );

    // Fetch details for the selected commit
    useEffect(() => {
      if (!selectedCommitId) {
        setDetails(null);
        return;
      }
      let cancelled = false;
      setDetails(null);
      setDetailsLoading(true);
      invoke<GitCommitDetails>("git_commit_details_cmd", {
        repoPath,
        commitId: selectedCommitId,
      })
        .then((result) => {
          if (!cancelled) setDetails(result);
        })
        .catch((err) => {
          if (!cancelled) {
            notifications.show({
              title: t("git.graph.errors.title"),
              message: t("git.graph.errors.actionFailed", {
                message: String(err),
              }),
              color: "red",
            });
          }
        })
        .finally(() => {
          if (!cancelled) setDetailsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [repoPath, selectedCommitId, t]);

    const runAction = useCallback(
      async (action: () => Promise<void>) => {
        try {
          await action();
        } catch (err) {
          notifications.show({
            title: t("git.graph.errors.title"),
            message: t("git.graph.errors.actionFailed", {
              message: String(err),
            }),
            color: "red",
          });
        }
      },
      [t],
    );

    const handleCopySha = useCallback(async (id: string) => {
      try {
        await navigator.clipboard.writeText(id);
        setCopiedId(id);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedId(null);
          copyTimerRef.current = null;
        }, 2000);
      } catch {
        // Clipboard access denied
      }
    }, []);

    const handleOpenMenu = useCallback(
      (commit: GitCommitInfo, event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        setContextMenu({ commit, x: event.clientX, y: event.clientY });
      },
      [],
    );

    const handleCloseMenu = useCallback(() => setContextMenu(null), []);

    const handleSelectCommit = useCallback((commit: GitCommitInfo) => {
      setSelectedCommitId(commit.id);
    }, []);

    const handleBadgeAction = useCallback(
      (gitRef: GitRefInfo, action: string, commitId: string) => {
        if (action === "copyName") {
          void navigator.clipboard
            .writeText(gitRef.name)
            .then(() =>
              notifications.show({
                message: t("git.graph.copiedName", { name: gitRef.name }),
                color: "green",
              }),
            )
            .catch(() => undefined);
          return;
        }
        if (action === "switch") {
          void runAction(() => onSwitchBranch(gitRef.name));
          return;
        }
        if (action === "merge") {
          if (gitRef.kind === "head") return;
          void runAction(() => onMergeBranch(gitRef.name));
          return;
        }
        if (action === "rename") {
          if (gitRef.name === "HEAD") return;
          onRenameBranch(gitRef.name);
          return;
        }
        if (action === "deleteBranch") {
          if (!window.confirm(t("git.graph.confirmDeleteBranch", { name: gitRef.name }))) {
            return;
          }
          void runAction(() => onDeleteBranch(gitRef.name));
          return;
        }
        if (action === "deleteTag") {
          if (!window.confirm(t("git.graph.confirmDeleteTag", { name: gitRef.name }))) {
            return;
          }
          void runAction(() => onDeleteTag(gitRef.name));
          return;
        }
        if (action === "branchFrom") {
          setBranchNameInput("");
          setBranchModalCommit(commitId);
        }
      },
      [runAction, onSwitchBranch, onMergeBranch, onRenameBranch, onDeleteBranch, onDeleteTag, t],
    );

    const openBranchModal = useCallback((commitId: string) => {
      setBranchNameInput("");
      setBranchModalCommit(commitId);
    }, []);

    const openTagModal = useCallback((commitId: string) => {
      setTagNameInput("");
      setTagMessageInput("");
      setTagModalCommit(commitId);
    }, []);

    const openResetModal = useCallback((commitId: string) => {
      setResetMode(null);
      setResetModalCommit(commitId);
    }, []);

    const handleCreateBranchSubmit = useCallback(async () => {
      if (!branchModalCommit || !branchNameInput.trim()) return;
      setSubmitting(true);
      try {
        await onCreateBranchAt(branchNameInput.trim(), branchModalCommit);
        notifications.show({
          message: t("git.graph.createdBranch", { name: branchNameInput.trim() }),
          color: "green",
        });
        setBranchModalCommit(null);
      } catch (err) {
        notifications.show({
          title: t("git.graph.errors.title"),
          message: t("git.graph.errors.actionFailed", { message: String(err) }),
          color: "red",
        });
      } finally {
        setSubmitting(false);
      }
    }, [branchModalCommit, branchNameInput, onCreateBranchAt, t]);

    const handleCreateTagSubmit = useCallback(async () => {
      if (!tagModalCommit || !tagNameInput.trim()) return;
      setSubmitting(true);
      try {
        await onCreateTagAt(
          tagNameInput.trim(),
          tagMessageInput.trim(),
          tagModalCommit,
        );
        notifications.show({
          message: t("git.graph.createdTag", { name: tagNameInput.trim() }),
          color: "green",
        });
        setTagModalCommit(null);
      } catch (err) {
        notifications.show({
          title: t("git.graph.errors.title"),
          message: t("git.graph.errors.actionFailed", { message: String(err) }),
          color: "red",
        });
      } finally {
        setSubmitting(false);
      }
    }, [tagModalCommit, tagNameInput, tagMessageInput, onCreateTagAt, t]);

    const handleResetSubmit = useCallback(async () => {
      if (!resetModalCommit || !resetMode) return;
      setSubmitting(true);
      try {
        await onReset(resetModalCommit, resetMode);
        notifications.show({
          message: t("git.graph.resetDone", {
            sha: resetModalCommit.slice(0, 7),
          }),
          color: "green",
        });
        setResetModalCommit(null);
        setSelectedCommitId(null);
      } catch (err) {
        notifications.show({
          title: t("git.graph.errors.title"),
          message: t("git.graph.errors.actionFailed", { message: String(err) }),
          color: "red",
        });
      } finally {
        setSubmitting(false);
      }
    }, [resetModalCommit, resetMode, onReset, t]);

    const handleKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Escape") {
          setSelectedCommitId(null);
          setContextMenu(null);
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        if (nodes.length === 0) return;
        event.preventDefault();
        const currentIndex = selectedCommitId
          ? nodes.findIndex((n) => n.commit.id === selectedCommitId)
          : -1;
        const nextIndex =
          event.key === "ArrowDown"
            ? Math.min(nodes.length - 1, currentIndex + 1)
            : Math.max(0, currentIndex - 1);
        if (nextIndex < 0) return;
        const nextNode = nodes[nextIndex];
        setSelectedCommitId(nextNode.commit.id);
        const el = containerRef.current;
        if (el) {
          const targetTop = nextIndex * rowHeight;
          if (targetTop < el.scrollTop) {
            el.scrollTop = targetTop;
          } else if (targetTop + rowHeight > el.scrollTop + el.clientHeight) {
            el.scrollTop = targetTop + rowHeight - el.clientHeight;
          }
        }
      },
      [nodes, selectedCommitId, rowHeight],
    );

    const branchOptions = useMemo(
      () => [
        { value: "all", label: t("git.graph.allBranches") },
        ...branches
          .filter((b) => b.name !== "HEAD")
          .map((b) => ({
            value: b.name,
            label: b.is_remote ? `${b.name} (remote)` : b.name,
          })),
      ],
      [branches, t],
    );

    const authorOptions = useMemo(
      () => [
        { value: "all", label: t("git.graph.allAuthors") },
        ...authors.map((a) => ({ value: a, label: a })),
      ],
      [authors, t],
    );

    const menuCommit = contextMenu?.commit ?? null;

    const renderDetails = () => {
      if (detailsLoading && !details) {
        return (
          <Stack align="center" justify="center" py="xl" gap="xs">
            <Loader size="sm" />
            <Text size="xs" c="dimmed">
              {t("git.graph.loading")}
            </Text>
          </Stack>
        );
      }
      if (!details) return null;

      return (
        <Stack gap="sm">
          <Text size="sm" fw={600} style={{ whiteSpace: "pre-wrap" }}>
            {details.message}
          </Text>

          {details.refs.length > 0 && (
            <Group gap={4} wrap="wrap">
              {details.refs.map((gitRef) => (
                <Badge
                  key={`${gitRef.kind}-${gitRef.name}`}
                  size="xs"
                  variant={gitRef.kind === "tag" ? "light" : "filled"}
                  color={
                    gitRef.kind === "tag"
                      ? "orange"
                      : gitRef.kind === "remote"
                        ? "gray"
                        : "blue"
                  }
                  style={{ textTransform: "none" }}
                >
                  {gitRef.name}
                </Badge>
              ))}
            </Group>
          )}

          <Paper withBorder p="xs" radius="sm">
            <Stack gap={4}>
              <Group justify="space-between" wrap="nowrap">
                <Text size="xs" c="dimmed">
                  {t("git.graph.details.author")}
                </Text>
                <Text size="xs" truncate>
                  {details.author_name} &lt;{details.author_email}&gt;
                </Text>
              </Group>
              <Group justify="space-between" wrap="nowrap">
                <Text size="xs" c="dimmed">
                  {t("git.graph.details.date")}
                </Text>
                <Text size="xs">
                  {new Date(details.timestamp * 1000).toLocaleString()}
                </Text>
              </Group>
              <Group justify="space-between" wrap="nowrap">
                <Text size="xs" c="dimmed">
                  SHA
                </Text>
                <Text size="xs" style={{ fontFamily: "monospace" }}>
                  {details.short_id}
                </Text>
              </Group>
              {details.parent_ids.length > 0 && (
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    {t("git.graph.details.parents")}
                  </Text>
                  <Group gap={4}>
                    {details.parent_ids.map((p) => (
                      <Badge
                        key={p}
                        size="xs"
                        variant="light"
                        color="var(--app-text-muted)"
                        style={{ fontFamily: "monospace" }}
                      >
                        {p.slice(0, 7)}
                      </Badge>
                    ))}
                  </Group>
                </Group>
              )}
            </Stack>
          </Paper>

          <Group gap={6}>
            <Button
              size="xs"
              variant="light"
              leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
              onClick={() => openBranchModal(details.id)}
            >
              {t("git.graph.actions.createBranchShort")}
            </Button>
            <Button
              size="xs"
              variant="light"
              color="var(--app-warning)"
              leftSection={<FontAwesomeIcon icon={faTag} />}
              onClick={() => openTagModal(details.id)}
            >
              {t("git.graph.actions.createTagShort")}
            </Button>
            <Button
              size="xs"
              variant="light"
              color="var(--app-text-muted)"
              leftSection={<FontAwesomeIcon icon={faCopy} />}
              onClick={() => void handleCopySha(details.id)}
            >
              {copiedId === details.id
                ? t("git.graph.actions.copied")
                : t("git.graph.actions.copySha")}
            </Button>
          </Group>

          <Divider
            label={t("git.graph.details.files")}
            labelPosition="left"
          />

          {details.files.length === 0 ? (
            <Text size="xs" c="dimmed">
              {t("git.graph.details.noFiles")}
            </Text>
          ) : (
            <>
              <Text size="xs" c="dimmed">
                {t("git.graph.details.stats", {
                  count: details.files.length,
                  additions: details.additions,
                  deletions: details.deletions,
                })}
              </Text>
              <Stack gap={4}>
                {details.files.map((file) => (
                  <Group
                    key={file.path}
                    justify="space-between"
                    wrap="nowrap"
                    gap="xs"
                  >
                    <Group gap={6} wrap="nowrap" style={{ overflow: "hidden" }}>
                      <Badge
                        size="xs"
                        variant="light"
                        color={FILE_STATUS_COLORS[file.status] ?? "gray"}
                        style={{ minWidth: 20 }}
                      >
                        {FILE_STATUS_LETTERS[file.status] ?? "?"}
                      </Badge>
                      <Text
                        size="xs"
                        truncate
                        style={{
                          fontFamily: "monospace",
                          direction: "rtl",
                          textAlign: "left",
                        }}
                      >
                        {file.path}
                      </Text>
                    </Group>
                    <Group gap={6} wrap="nowrap">
                      <Text size="xs" c="var(--app-success)">
                        +{file.additions}
                      </Text>
                      <Text size="xs" c="var(--app-danger)">
                        -{file.deletions}
                      </Text>
                    </Group>
                  </Group>
                ))}
              </Stack>
            </>
          )}
        </Stack>
      );
    };

    return (
      <Stack gap={0} h="100%" style={{ minHeight: 0 }}>
        {/* Toolbar */}
        <Paper withBorder p={6} radius="sm" mb={6}>
          <Stack gap={6}>
            <Group gap={6} wrap="nowrap">
              <TextInput
                size="xs"
                flex={1}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                placeholder={t("git.graph.searchPlaceholder")}
                leftSection={
                  <FontAwesomeIcon icon={faMagnifyingGlass} size="xs" />
                }
                rightSection={
                  search ? (
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="var(--app-text-muted)"
                      onClick={() => setSearch("")}
                    >
                      <Text size="xs">×</Text>
                    </ActionIcon>
                  ) : undefined
                }
              />
              <Tooltip label={t("git.graph.refresh")}>
                <ActionIcon
                  variant="default"
                  size="md"
                  onClick={onRefresh}
                  loading={loading}
                >
                  <FontAwesomeIcon icon={faSync} size="xs" />
                </ActionIcon>
              </Tooltip>
            </Group>

            <Group gap={6} wrap="nowrap">
              <Select
                size="xs"
                flex={1}
                value={branchFilter}
                onChange={(value) => onBranchFilterChange(value ?? "all")}
                data={branchOptions}
                placeholder={t("git.graph.allBranches")}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true }}
              />
              <Select
                size="xs"
                flex={1}
                value={authorFilter ?? "all"}
                onChange={(value) =>
                  setAuthorFilter(!value || value === "all" ? null : value)
                }
                data={authorOptions}
                placeholder={t("git.graph.allAuthors")}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true }}
              />
            </Group>

            <Group justify="space-between" gap={6} wrap="nowrap">
              <Group gap={8} wrap="nowrap">
                <Switch
                  size="xs"
                  label={t("git.graph.showTags")}
                  checked={showTags}
                  onChange={(e) => setShowTags(e.currentTarget.checked)}
                />
              </Group>
              <SegmentedControl
                size="xs"
                value={density}
                onChange={setDensity}
                data={[
                  { value: "compact", label: t("git.graph.compact") },
                  { value: "comfortable", label: t("git.graph.comfortable") },
                ]}
              />
            </Group>
          </Stack>
        </Paper>

        {/* Graph */}
        <Box style={{ flex: 1, minHeight: 0, position: "relative" }}>
          {loading && commits.length === 0 ? (
            <Stack align="center" justify="center" h="100%" gap="xs">
              <Loader size="sm" />
              <Text size="xs" c="dimmed">
                {t("git.graph.loading")}
              </Text>
            </Stack>
          ) : commits.length === 0 ? (
            <Stack align="center" justify="center" h="100%" gap="xs" p="md">
              <FontAwesomeIcon
                icon={faCodeBranch}
                size="2x"
                style={{ opacity: 0.3 }}
              />
              <Text size="sm" c="dimmed">
                {t("git.graph.empty")}
              </Text>
              <Text size="xs" c="dimmed" ta="center">
                {t("git.graph.emptyHint")}
              </Text>
            </Stack>
          ) : nodes.length === 0 ? (
            <Stack align="center" justify="center" h="100%" gap="xs" p="md">
              <FontAwesomeIcon
                icon={faMagnifyingGlass}
                size="2x"
                style={{ opacity: 0.3 }}
              />
              <Text size="sm" c="dimmed">
                {t("git.graph.noMatches")}
              </Text>
            </Stack>
          ) : (
            <Box
              ref={containerRef}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              onKeyDown={handleKeyDown}
              tabIndex={0}
              style={{
                height: "100%",
                overflow: "auto",
                position: "relative",
                outline: "none",
                fontFamily: "monospace",
              }}
            >
              <Box style={{ position: "relative", height, minWidth: 200 }}>
                <svg
                  width="100%"
                  height={height}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    pointerEvents: "none",
                  }}
                >
                  {regularEdges.map((edge, i) => (
                    <path
                      key={`edge-${i}`}
                      d={edge.d}
                      stroke={edge.color}
                      strokeWidth="2"
                      fill="none"
                      opacity={0.6}
                    />
                  ))}
                  {mergeEdges.map((edge, i) => (
                    <path
                      key={`merge-edge-${i}`}
                      d={edge.d}
                      stroke={edge.color}
                      strokeWidth="2"
                      strokeDasharray="4,2"
                      fill="none"
                      opacity={0.85}
                    />
                  ))}
                  {nodes.map((node) => (
                    <circle
                      key={`node-${node.commit.id}`}
                      cx={node.x}
                      cy={node.y}
                      r={CIRCLE_RADIUS}
                      fill={node.color}
                      stroke={
                        selectedCommitId === node.commit.id
                          ? "var(--app-accent-color)"
                          : "var(--mantine-color-body)"
                      }
                      strokeWidth={
                        selectedCommitId === node.commit.id ? 2.5 : 1.5
                      }
                    />
                  ))}
                </svg>

                <Box
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    transform: `translateY(${startIndex * rowHeight}px)`,
                  }}
                >
                  {nodes.slice(startIndex, endIndex).map((node) => (
                    <GitGraphRow
                      key={node.commit.id}
                      node={node}
                      rowHeight={rowHeight}
                      contentPadding={contentPadding}
                      selected={selectedCommitId === node.commit.id}
                      isHeadCommit={headCommitId === node.commit.id}
                      showTags={showTags}
                      onSelect={handleSelectCommit}
                      onOpenMenu={handleOpenMenu}
                      onBadgeAction={handleBadgeAction}
                    />
                  ))}
                </Box>
              </Box>
            </Box>
          )}
        </Box>

        {/* Footer: result count, load more, legend */}
        <Box pt={6}>
          <Group justify="space-between" gap={6} wrap="wrap">
            <Group gap={"xs"} wrap="wrap">
              <Group gap={4} wrap="nowrap">
                <Box
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 8,
                    backgroundColor: "var(--app-accent-color)",
                  }}
                />
                <Text size="xs" c="dimmed">
                  {t("git.graph.legend.head")}
                </Text>
              </Group>
              <Group gap={4} wrap="nowrap">
                <Box
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 8,
                    backgroundColor: "var(--app-success)",
                  }}
                />
                <Text size="xs" c="dimmed">
                  {t("git.graph.legend.branch")}
                </Text>
              </Group>
              <Group gap={4} wrap="nowrap">
                <Box
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 8,
                    border: "1px solid var(--app-border-strong)",
                  }}
                />
                <Text size="xs" c="dimmed">
                  {t("git.graph.legend.remote")}
                </Text>
              </Group>
              <Group gap={4} wrap="nowrap">
                <Box
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 8,
                    backgroundColor: "var(--app-warning)",
                  }}
                />
                <Text size="xs" c="dimmed">
                  {t("git.graph.legend.tag")}
                </Text>
              </Group>
            </Group>
            {hasMore && (
              <Button
                size="compact-xs"
                variant="subtle"
                loading={loading}
                onClick={onLoadMore}
                leftSection={<FontAwesomeIcon icon={faChevronDown} size="xs" />}
              >
                {t("git.graph.loadMore")}
              </Button>
            )}
          </Group>
        </Box>

        {/* Commit context menu */}
        <Menu
          shadow="md"
          width={240}
          position="bottom-start"
          opened={Boolean(menuCommit)}
          onClose={handleCloseMenu}
        >
          <Menu.Target>
            <Box
              aria-hidden="true"
              style={{
                position: "fixed",
                left: contextMenu?.x ?? 0,
                top: contextMenu?.y ?? 0,
                width: 1,
                height: 1,
                pointerEvents: "none",
              }}
            />
          </Menu.Target>
          {menuCommit && (
            <Menu.Dropdown>
              <Menu.Label>{t("git.graph.actions.commit")}</Menu.Label>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={copiedId === menuCommit.id ? faCheck : faCopy}
                  />
                }
                onClick={() => void handleCopySha(menuCommit.id)}
              >
                {copiedId === menuCommit.id
                  ? t("git.graph.actions.copied")
                  : t("git.graph.actions.copySha")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
                onClick={() => {
                  handleCloseMenu();
                  void runAction(() => onCheckoutCommit(menuCommit.id));
                }}
              >
                {t("git.graph.actions.checkout")}
              </Menu.Item>
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faPlus} />}
                onClick={() => {
                  handleCloseMenu();
                  openBranchModal(menuCommit.id);
                }}
              >
                {t("git.graph.actions.createBranch")}
              </Menu.Item>
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faTag} />}
                onClick={() => {
                  handleCloseMenu();
                  openTagModal(menuCommit.id);
                }}
              >
                {t("git.graph.actions.createTag")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
                onClick={() => {
                  handleCloseMenu();
                  void runAction(() => onCherryPick(menuCommit.id));
                }}
              >
                {t("git.graph.actions.cherryPick")}
              </Menu.Item>
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faUndo} />}
                onClick={() => {
                  handleCloseMenu();
                  void runAction(() => onRevertCommit(menuCommit.id));
                }}
              >
                {t("git.graph.actions.revert")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="var(--app-danger)"
                leftSection={<FontAwesomeIcon icon={faTriangleExclamation} />}
                onClick={() => {
                  handleCloseMenu();
                  openResetModal(menuCommit.id);
                }}
              >
                {t("git.graph.actions.reset")}
              </Menu.Item>
            </Menu.Dropdown>
          )}
        </Menu>

        {/* Commit details drawer */}
        <Drawer
          opened={selectedCommitId !== null}
          onClose={() => setSelectedCommitId(null)}
          position="right"
          size="md"
          title={t("git.graph.details.title")}
        >
          {renderDetails()}
        </Drawer>

        {/* Create branch modal */}
        <Modal
          opened={branchModalCommit !== null}
          onClose={() => setBranchModalCommit(null)}
          title={t("git.graph.createBranchTitle")}
          size="sm"
        >
          <Stack gap="md">
            <TextInput
              label={t("git.graph.branchName")}
              placeholder={t("git.graph.branchNamePlaceholder")}
              value={branchNameInput}
              onChange={(e) => setBranchNameInput(e.currentTarget.value)}
              data-autofocus
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateBranchSubmit();
              }}
            />
            <Group justify="flex-end">
              <Button
                variant="default"
                size="xs"
                onClick={() => setBranchModalCommit(null)}
              >
                {t("git.graph.cancel")}
              </Button>
              <Button
                size="xs"
                loading={submitting}
                disabled={!branchNameInput.trim()}
                onClick={() => void handleCreateBranchSubmit()}
              >
                {t("git.graph.create")}
              </Button>
            </Group>
          </Stack>
        </Modal>

        {/* Create tag modal */}
        <Modal
          opened={tagModalCommit !== null}
          onClose={() => setTagModalCommit(null)}
          title={t("git.graph.createTagTitle")}
          size="sm"
        >
          <Stack gap="md">
            <TextInput
              label={t("git.graph.tagName")}
              placeholder={t("git.graph.tagNamePlaceholder")}
              value={tagNameInput}
              onChange={(e) => setTagNameInput(e.currentTarget.value)}
              data-autofocus
            />
            <TextInput
              label={t("git.graph.tagMessage")}
              placeholder={t("git.graph.tagMessagePlaceholder")}
              value={tagMessageInput}
              onChange={(e) => setTagMessageInput(e.currentTarget.value)}
            />
            <Group justify="flex-end">
              <Button
                variant="default"
                size="xs"
                onClick={() => setTagModalCommit(null)}
              >
                {t("git.graph.cancel")}
              </Button>
              <Button
                size="xs"
                loading={submitting}
                disabled={!tagNameInput.trim()}
                onClick={() => void handleCreateTagSubmit()}
              >
                {t("git.graph.create")}
              </Button>
            </Group>
          </Stack>
        </Modal>

        {/* Reset confirmation modal */}
        <Modal
          opened={resetModalCommit !== null}
          onClose={() => setResetModalCommit(null)}
          title={t("git.graph.resetTitle")}
          size="md"
        >
          <Stack gap="md">
            <Text size="sm">
              {t("git.graph.resetWarning", {
                sha: (resetModalCommit ?? "").slice(0, 7),
              })}
            </Text>
            <Stack gap={6}>
              {(
                [
                  ["soft", t("git.graph.resetSoftDesc")],
                  ["mixed", t("git.graph.resetMixedDesc")],
                  ["hard", t("git.graph.resetHardDesc")],
                ] as [ResetMode, string][]
              ).map(([mode, desc]) => (
                <Button
                  key={mode}
                  variant={resetMode === mode ? "filled" : "outline"}
                  color={mode === "hard" ? "red" : "blue"}
                  size="xs"
                  justify="flex-start"
                  h="auto"
                  py={8}
                  styles={{ label: { whiteSpace: "normal", textAlign: "left" } }}
                  onClick={() => setResetMode(mode)}
                >
                  {desc}
                </Button>
              ))}
            </Stack>
            <Group justify="flex-end">
              <Button
                variant="default"
                size="xs"
                onClick={() => setResetModalCommit(null)}
              >
                {t("git.graph.cancel")}
              </Button>
              <Button
                size="xs"
                color={resetMode === "hard" ? "red" : "blue"}
                loading={submitting}
                disabled={!resetMode}
                onClick={() => void handleResetSubmit()}
              >
                {t("git.graph.resetConfirm")}
              </Button>
            </Group>
          </Stack>
        </Modal>
      </Stack>
    );
  },
);
