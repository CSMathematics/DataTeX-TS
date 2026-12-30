import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Stack,
  Text,
  Group,
  ScrollArea,
  ActionIcon,
  Button,
  Tooltip,
  Badge,
  Box,
  Loader,
  Paper,
  Collapse,
  Textarea,
  Modal,
  Menu,
  TextInput,
  Checkbox,
  Tabs,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCodeBranch,
  faPlus,
  faMinus,
  faCheck,
  faUndo,
  faChevronRight,
  faChevronDown,
  faSync,
  faEye,
  faFolderPlus,
  faTrash,
  faCodeBranch as faBranch,
  faArrowUp,
  faArrowDown,
  faFileCode,
  faTriangleExclamation,
  faHistory,
  faPencilAlt,
} from "@fortawesome/free-solid-svg-icons";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useDebouncedCallback } from "use-debounce";
import { useTranslation } from "react-i18next";

import {
  GitGraphView,
  type BranchInfo,
  type GitCommitInfo,
  type ResetMode,
  type TagInfo,
} from "./GitGraphView";
import { ConflictResolver, ConflictFile } from "./ConflictResolver";
import { getFileIcon } from "../shared/tree";
import { useTabsStore } from "../../stores/useTabsStore";

// Types from Rust backend
interface GitRepoInfo {
  path: string;
  branch: string | null;
  remote_url: string | null;
  is_dirty: boolean;
  head_commit: string | null;
}

interface GitFileStatus {
  path: string;
  status: string;
  is_staged: boolean;
}


interface RemoteInfo {
  name: string;
  url: string;
}

interface GitPanelProps {
  projectPath: string | null;
  onOpenFile: (path: string) => void;
}

interface StashInfo {
  index: number;
  message: string;
  commit_id: string;
}


function fileNameFromPath(path: string): string {
  const lastSlash = path.lastIndexOf("/");
  return lastSlash === -1 ? path : path.slice(lastSlash + 1) || path;
}

function getStatusColor(status: string): string {
  switch (status) {
    case "modified":
      return "yellow";
    case "new":
    case "untracked":
      return "green";
    case "deleted":
      return "red";
    case "renamed":
      return "blue";
    default:
      return "gray";
  }
}

function getStatusIcon(status: string): string {
  switch (status) {
    case "modified":
      return "M";
    case "new":
    case "untracked":
      return "A";
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    default:
      return "?";
  }
}

const GitCommitComposer = React.memo<{
  repoPath: string;
  stagedCount: number;
  hasCommits: boolean;
  hasChanges: boolean;
  onOpenStashModal: () => void;
  onCommitted: () => Promise<void>;
  onError: (message: string) => void;
}>(({
  repoPath,
  stagedCount,
  hasCommits,
  hasChanges,
  onOpenStashModal,
  onCommitted,
  onError,
}) => {
  const [commitMessage, setCommitMessage] = useState("");
  const [amendMode, setAmendMode] = useState(false);

  const handleAmendToggle = async (checked: boolean) => {
    setAmendMode(checked);
    if (checked) {
      try {
        const lastMsg = await invoke<string>(
          "git_get_last_commit_message_cmd",
          { repoPath },
        );
        setCommitMessage(lastMsg);
      } catch (err) {
        console.error("Failed to get last commit message:", err);
      }
    }
  };

  const handleCommit = async () => {
    if (!commitMessage.trim()) return;
    try {
      await invoke("git_commit_cmd", {
        repoPath,
        message: commitMessage,
      });
      setCommitMessage("");
      await onCommitted();
    } catch (err) {
      console.error("Failed to commit:", err);
      onError(String(err));
    }
  };

  return (
    <>
      <Textarea
        placeholder="Commit message..."
        value={commitMessage}
        onChange={(e) => setCommitMessage(e.currentTarget.value)}
        minRows={2}
        maxRows={4}
        size="xs"
      />

      <Group gap="xs">
        <Checkbox
          size="xs"
          label="Amend"
          checked={amendMode}
          onChange={(e) => void handleAmendToggle(e.currentTarget.checked)}
          disabled={!hasCommits}
        />
        <Tooltip label="Stash changes">
          <Button
            size="xs"
            variant="light"
            onClick={onOpenStashModal}
            disabled={!hasChanges}
          >
            Stash
          </Button>
        </Tooltip>
      </Group>

      <Button
        size="xs"
        disabled={!commitMessage.trim() || (stagedCount === 0 && !amendMode)}
        onClick={() => void handleCommit()}
        leftSection={<FontAwesomeIcon icon={faCheck} />}
      >
        {amendMode ? "Amend Commit" : `Commit (${stagedCount} staged)`}
      </Button>
    </>
  );
});

function dirFromPath(path: string): string {
  const lastSlash = path.lastIndexOf("/");
  return lastSlash === -1 ? "" : path.slice(0, lastSlash);
}

function getStatusLabelKey(status: string): string {
  switch (status) {
    case "modified":
      return "git.diff.status.modified";
    case "new":
      return "git.diff.status.added";
    case "untracked":
      return "git.diff.status.untracked";
    case "deleted":
      return "git.diff.status.deleted";
    case "renamed":
      return "git.diff.status.renamed";
    default:
      return "git.diff.status.changed";
  }
}

const GitFileRow = React.memo<{
  file: GitFileStatus;
  variant: "staged" | "unstaged";
  selected: boolean;
  isActiveDiff: boolean;
  onToggleSelect: (path: string) => void;
  onOpenFile?: (path: string) => void;
  onBlame: (path: string) => void;
  onViewDiff: (file: GitFileStatus) => void;
  onPrimaryAction: (file: GitFileStatus) => void;
  onDiscard?: (file: GitFileStatus) => void;
}>(({
  file,
  variant,
  selected,
  isActiveDiff,
  onToggleSelect,
  onOpenFile,
  onBlame,
  onViewDiff,
  onPrimaryAction,
  onDiscard,
}) => {
  const { t } = useTranslation();
  const fileName = fileNameFromPath(file.path);
  const dirPath = dirFromPath(file.path);
  const statusLabel = t(getStatusLabelKey(file.status), {
    defaultValue: file.status,
  });
  const viewDiffLabel = t("git.diff.actions.viewDiff", {
    name: fileName,
    defaultValue: `View diff for ${fileName}`,
  });
  const blameLabel = t("git.diff.actions.blame", {
    name: fileName,
    defaultValue: `View blame for ${fileName}`,
  });
  const primaryLabel =
    variant === "staged"
      ? t("git.diff.actions.unstage", {
          name: fileName,
          defaultValue: `Unstage ${fileName}`,
        })
      : t("git.diff.actions.stage", {
          name: fileName,
          defaultValue: `Stage ${fileName}`,
        });
  const discardLabel = t("git.diff.actions.discard", {
    name: fileName,
    defaultValue: `Discard changes in ${fileName}`,
  });

  return (
    <Box
      className="git-file-row"
      data-active={isActiveDiff ? "true" : undefined}
    >
      <Group justify="space-between" wrap="nowrap" gap={4}>
        <Group gap={6} wrap="nowrap" style={{ overflow: "hidden", flex: 1, minWidth: 0 }}>
          <Checkbox
            size="xs"
            checked={selected}
            aria-label={t("git.diff.actions.select", {
              name: fileName,
              defaultValue: `Select ${fileName}`,
            })}
            onChange={() => onToggleSelect(file.path)}
          />
          <Tooltip label={statusLabel} openDelay={300}>
            <Badge
              size="xs"
              color={getStatusColor(file.status)}
              variant="light"
              style={{ minWidth: 20, flexShrink: 0 }}
              aria-label={statusLabel}
            >
              {getStatusIcon(file.status)}
            </Badge>
          </Tooltip>
          {onOpenFile ? (
            <Tooltip
              label={t("git.diff.actions.openFile", {
                path: file.path,
                defaultValue: `Open ${file.path}`,
              })}
              openDelay={350}
            >
              <button
                type="button"
                className="git-file-row__name"
                onClick={() => onOpenFile(file.path)}
              >
                <Box style={{ flexShrink: 0, display: "flex" }} aria-hidden="true">
                  {getFileIcon(fileName, "file")}
                </Box>
                <Text
                  size="xs"
                  fw={isActiveDiff ? 600 : 500}
                  truncate
                  style={{ flex: "0 1 auto", maxWidth: "100%", minWidth: 40 }}
                >
                  {fileName}
                </Text>
                {dirPath ? (
                  <Text
                    size="xs"
                    c="var(--app-text-muted)"
                    truncate
                    style={{ flex: "1 1 0", minWidth: 0 }}
                  >
                    {dirPath}
                  </Text>
                ) : null}
              </button>
            </Tooltip>
          ) : (
            <Tooltip label={file.path} openDelay={350}>
              <Group gap={6} wrap="nowrap" style={{ overflow: "hidden", minWidth: 0, flex: 1 }}>
                <Box style={{ flexShrink: 0, display: "flex" }} aria-hidden="true">
                  {getFileIcon(fileName, "file")}
                </Box>
                <Text
                  size="xs"
                  fw={isActiveDiff ? 600 : 500}
                  truncate
                  style={{ flex: "0 1 auto", maxWidth: "100%", minWidth: 40 }}
                >
                  {fileName}
                </Text>
                {dirPath ? (
                  <Text
                    size="xs"
                    c="var(--app-text-muted)"
                    truncate
                    style={{ flex: "1 1 0", minWidth: 0 }}
                  >
                    {dirPath}
                  </Text>
                ) : null}
              </Group>
            </Tooltip>
          )}
        </Group>
        <Group gap={2} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Tooltip label={t("git.diff.viewDiff", { defaultValue: "View diff" })}>
            <ActionIcon
              size="sm"
              miw={24}
              mih={24}
              variant={isActiveDiff ? "light" : "subtle"}
              color={isActiveDiff ? "var(--app-accent-color)" : "var(--app-text-muted)"}
              aria-label={viewDiffLabel}
              aria-pressed={isActiveDiff}
              onClick={() => onViewDiff(file)}
            >
              <FontAwesomeIcon icon={faEye} size="xs" />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("git.diff.blame", { defaultValue: "Blame" })}>
            <ActionIcon
              size="sm"
              miw={24}
              mih={24}
              variant="subtle"
              color="var(--app-text-muted)"
              aria-label={blameLabel}
              onClick={() => onBlame(file.path)}
            >
              <FontAwesomeIcon icon={faHistory} size="xs" />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={
              variant === "staged"
                ? t("git.diff.unstage", { defaultValue: "Unstage" })
                : t("git.diff.stage", { defaultValue: "Stage" })
            }
          >
            <ActionIcon
              size="sm"
              miw={24}
              mih={24}
              variant="subtle"
              color={variant === "unstaged" ? "var(--app-success)" : "var(--app-text-muted)"}
              aria-label={primaryLabel}
              onClick={() => onPrimaryAction(file)}
            >
              <FontAwesomeIcon
                icon={variant === "staged" ? faMinus : faPlus}
                size="xs"
              />
            </ActionIcon>
          </Tooltip>
          {variant === "unstaged" && onDiscard && (
            <Tooltip label={t("git.diff.discard", { defaultValue: "Discard" })}>
              <ActionIcon
                size="sm"
                miw={24}
                mih={24}
                variant="subtle"
                color="var(--app-danger)"
                aria-label={discardLabel}
                onClick={() => onDiscard(file)}
              >
                <FontAwesomeIcon icon={faUndo} size="xs" />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      </Group>
    </Box>
  );
});

export const GitPanel: React.FC<GitPanelProps> = React.memo(({
  projectPath,
  onOpenFile,
}) => {
  const [repoInfo, setRepoInfo] = useState<GitRepoInfo | null>(null);
  const repoInfoPathRef = useRef<string | null>(null);
  repoInfoPathRef.current = repoInfo?.path ?? null;

  const [stagedFiles, setStagedFiles] = useState<GitFileStatus[]>([]);
  const [unstagedFiles, setUnstagedFiles] = useState<GitFileStatus[]>([]);
  const [commits, setCommits] = useState<GitCommitInfo[]>([]);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initLoading, setInitLoading] = useState(false);

  // History (graph) state
  const [activeTab, setActiveTab] = useState("changes");
  const [commitLimit, setCommitLimit] = useState(200);
  const [branchFilter, setBranchFilter] = useState("all");
  const [historyLoading, setHistoryLoading] = useState(false);

  // Branch state
  const [createBranchOpen, setCreateBranchOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");

  const [gitignoreOpen, setGitignoreOpen] = useState(false);
  const [gitignoreContent, setGitignoreContent] = useState("");

  // Stash state
  const [stashes, setStashes] = useState<StashInfo[]>([]);
  const [showStashes, setShowStashes] = useState(false);
  const [stashMessage, setStashMessage] = useState("");
  const [stashModalOpen, setStashModalOpen] = useState(false);

  // Tags state
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [showTags, setShowTags] = useState(false);
  const [createTagOpen, setCreateTagOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagMessage, setNewTagMessage] = useState("");

  // Multi-select state
  const [selectedUnstaged, setSelectedUnstaged] = useState<Set<string>>(
    new Set(),
  );
  const [selectedStaged, setSelectedStaged] = useState<Set<string>>(new Set());

  const [conflicts, setConflicts] = useState<ConflictFile[]>([]);
  const [showConflictResolver, setShowConflictResolver] = useState(false);

  // Branch Ops
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [branchToRename, setBranchToRename] = useState("");
  const [renameBranchName, setRenameBranchName] = useState("");

  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [branchToMerge, setBranchToMerge] = useState("");

  const handleRenameBranch = async () => {
    if (!branchToRename || !newBranchName) return;
    try {
      await invoke("git_rename_branch_cmd", {
        repoPath: repoInfo?.path,
        oldName: branchToRename,
        newName: newBranchName,
      });
      notifications.show({
        title: "Success",
        message: `Renamed branch ${branchToRename} to ${newBranchName}`,
        color: "green",
      });
      setRenameModalOpen(false);
      setNewBranchName("");
      if (repoInfo?.path) refreshStatus(repoInfo.path);
    } catch (err) {
      notifications.show({
        title: "Error",
        message: `Failed to rename branch: ${err}`,
        color: "red",
      });
    }
  };

  const handleMergeBranch = async () => {
    if (!branchToMerge || !repoInfo) return;
    try {
      const result = await invoke<string>("git_merge_branch_cmd", {
        repoPath: repoInfo.path,
        branchName: branchToMerge,
      });
      notifications.show({
        title: "Merge Result",
        message: result,
        color: result.includes("Conflict") ? "orange" : "green",
      });
      setMergeModalOpen(false);
      setBranchToMerge("");
      await refreshStatus(repoInfo.path);
    } catch (err) {
      notifications.show({
        title: "Error",
        message: `Merge failed: ${err}`,
        color: "red",
      });
    }
  };

  const openRenameModal = (branchName: string) => {
    setBranchToRename(branchName);
    setNewBranchName(branchName);
    setRenameModalOpen(true);
  };

  const openMergeModal = () => {
    setBranchToMerge("");
    setMergeModalOpen(true);
  };

  // Tabs store
  const openTab = useTabsStore((state) => state.openTab);
  const activeTabId = useTabsStore((state) => state.activeTabId);

  const checkConflicts = useCallback(async (path: string) => {
    try {
      const hasConflicts = await invoke<boolean>("git_has_conflicts_cmd", {
        repoPath: path,
      });

      if (hasConflicts) {
        const conflictFiles = await invoke<ConflictFile[]>(
          "git_get_conflict_files_cmd",
          {
            repoPath: path,
          },
        );
        setConflicts(conflictFiles);
      } else {
        setConflicts([]);
        setShowConflictResolver(false);
      }
    } catch (err) {
      console.error("Failed to check conflicts:", err);
    }
  }, []);

  const refreshStatus = useCallback(
    async (repoPath: string, options?: { skipDetect?: boolean }) => {
      try {
        const [statuses, branchList, remoteList, hasConflicts, info] =
          await Promise.all([
            invoke<GitFileStatus[]>("git_status_cmd", { repoPath }),
            invoke<BranchInfo[]>("git_list_branches_cmd", { repoPath }),
            invoke<RemoteInfo[]>("git_list_remotes_cmd", { repoPath }).catch(
              (e) => {
                console.warn("Failed to list remotes:", e);
                return null;
              },
            ),
            invoke<boolean>("git_has_conflicts_cmd", { repoPath }).catch(
              (e) => {
                console.error("Failed to check conflicts:", e);
                return false;
              },
            ),
            options?.skipDetect
              ? Promise.resolve<GitRepoInfo | null>(null)
              : invoke<GitRepoInfo | null>("git_detect_repo_cmd", {
                  path: repoPath,
                }),
          ]);

        const nextStaged: GitFileStatus[] = [];
        const nextUnstaged: GitFileStatus[] = [];
        for (let i = 0; i < statuses.length; i++) {
          const item = statuses[i];
          if (item.is_staged) {
            nextStaged.push(item);
          } else {
            nextUnstaged.push(item);
          }
        }
        setStagedFiles(nextStaged);
        setUnstagedFiles(nextUnstaged);

        setBranches(branchList.filter((b) => !b.is_remote));
        if (remoteList !== null) {
          setRemotes(remoteList);
        }
        if (info) {
          setRepoInfo(info);
        }

        if (hasConflicts) {
          const conflictFiles = await invoke<ConflictFile[]>(
            "git_get_conflict_files_cmd",
            { repoPath },
          );
          setConflicts(conflictFiles);
        } else {
          setConflicts([]);
          setShowConflictResolver(false);
        }
      } catch (err) {
        console.error("Failed to get status:", err);
      }
    },
    [],
  );

  // Detect repo on project path change
  const detectRepo = useCallback(async () => {
    if (!projectPath) {
      setRepoInfo(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const info = await invoke<GitRepoInfo | null>("git_detect_repo_cmd", {
        path: projectPath,
      });
      setRepoInfo(info);

      if (info) {
        await refreshStatus(info.path, { skipDetect: true });
      }
    } catch (err) {
      console.error("Failed to detect repo:", err);
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [projectPath, refreshStatus]);

  useEffect(() => {
    void detectRepo();
  }, [detectRepo]);

  // Debounced refresh
  const debouncedRefresh = useDebouncedCallback((path: string) => {
    void refreshStatus(path);
  }, 500);

  const repoPathForWatch = repoInfo?.path ?? null;

  // Watch for changes
  useEffect(() => {
    if (!repoPathForWatch) return;

    let disposed = false;
    let unlisten: (() => void) | undefined;

    const startWatching = async () => {
      try {
        await invoke("git_watch_repo_cmd", { repoPath: repoPathForWatch });
      } catch (e) {
        console.warn("Failed to start git watcher:", e);
      }
      if (disposed) return;

      const unlistenFn = await listen("git-refresh", () => {
        debouncedRefresh(repoPathForWatch);
      });
      if (disposed) {
        unlistenFn();
      } else {
        unlisten = unlistenFn;
      }
    };

    void startWatching();

    return () => {
      disposed = true;
      debouncedRefresh.cancel();
      if (unlisten) unlisten();
      invoke("git_unwatch_repo_cmd").catch((e) =>
        console.warn("Failed to stop git watcher:", e),
      );
    };
  }, [repoPathForWatch, debouncedRefresh]);

  const handleViewDiff = useCallback(
    (file: GitFileStatus) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      openTab({
        id: `git-diff-${file.path}`,
        title: fileNameFromPath(file.path) || "Diff",
        type: "git-view",
        gitData: {
          repoPath,
          filePath: file.path,
          initialView: "diff",
        },
      });
    },
    [openTab],
  );

  const handleBlame = useCallback(
    (filePath: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      openTab({
        id: `git-blame-${filePath}`,
        title: fileNameFromPath(filePath) || "Blame",
        type: "git-view",
        gitData: {
          repoPath,
          filePath,
          initialView: "blame",
        },
      });
    },
    [openTab],
  );

  const handleOpenRepoFile = useCallback(
    (relativePath: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      onOpenFile(`${repoPath}/${relativePath}`);
    },
    [onOpenFile],
  );

  const handleCreateBranch = async () => {
    if (!repoInfo || !newBranchName.trim()) return;
    try {
      await invoke("git_create_branch_cmd", {
        repoPath: repoInfo.path,
        name: newBranchName.trim(),
      });
      setNewBranchName("");
      setCreateBranchOpen(false);
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to create branch:", err);
      setError(String(err));
    }
  };

  const handleSwitchBranch = async (name: string) => {
    if (!repoInfo) return;
    try {
      await invoke("git_switch_branch_cmd", {
        repoPath: repoInfo.path,
        name,
      });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to switch branch:", err);
      setError(String(err));
      throw err;
    }
  };

  const handleDeleteBranch = async (name: string) => {
    if (!repoInfo) return;
    try {
      await invoke("git_delete_branch_cmd", {
        repoPath: repoInfo.path,
        name,
      });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to delete branch:", err);
      setError(String(err));
      throw err;
    }
  };

  const handlePush = async () => {
    if (!repoInfo || !repoInfo.branch) return;
    setLoading(true);
    try {
      const remote = remotes.length > 0 ? remotes[0].name : "origin";
      await invoke("git_push_remote_cmd", {
        repoPath: repoInfo.path,
        remote,
        branch: repoInfo.branch,
      });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Push failed:", err);
      setError("Push failed: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePull = async () => {
    if (!repoInfo || !repoInfo.branch) return;
    setLoading(true);
    try {
      const remote = remotes.length > 0 ? remotes[0].name : "origin";
      await invoke("git_pull_remote_cmd", {
        repoPath: repoInfo.path,
        remote,
        branch: repoInfo.branch,
      });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Pull failed:", err);
      setError("Pull failed: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFetch = async () => {
    if (!repoInfo) return;
    setLoading(true);
    try {
      const remote = remotes.length > 0 ? remotes[0].name : "origin";
      await invoke("git_fetch_remote_cmd", { repoPath: repoInfo.path, remote });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Fetch failed:", err);
      setError("Fetch failed: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenGitignore = async () => {
    if (!repoInfo) return;
    try {
      const content = await invoke<string>("git_read_gitignore_cmd", {
        repoPath: repoInfo.path,
      });
      setGitignoreContent(content);
      setGitignoreOpen(true);
    } catch (err) {
      console.error("Failed to read .gitignore:", err);
      setError("Failed to read .gitignore: " + String(err));
    }
  };

  const handleSaveGitignore = async () => {
    if (!repoInfo) return;
    try {
      await invoke("git_write_gitignore_cmd", {
        repoPath: repoInfo.path,
        content: gitignoreContent,
      });
      setGitignoreOpen(false);
      refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to write .gitignore:", err);
      setError("Failed to write .gitignore: " + String(err));
    }
  };

  // ============================================================================
  // Stash Handlers
  // ============================================================================

  const loadStashes = useCallback(async (targetPath?: string) => {
    const repoPath = targetPath ?? repoInfoPathRef.current;
    if (!repoPath) return;
    try {
      const list = await invoke<StashInfo[]>("git_list_stashes_cmd", {
        repoPath,
      });
      setStashes(list);
    } catch (err) {
      console.error("Failed to load stashes:", err);
    }
  }, []);

  const handleCreateStash = async () => {
    if (!repoInfo) return;
    try {
      await invoke("git_create_stash_cmd", {
        repoPath: repoInfo.path,
        message: stashMessage || null,
      });
      setStashMessage("");
      setStashModalOpen(false);
      await Promise.all([
        refreshStatus(repoInfo.path),
        loadStashes(repoInfo.path),
      ]);
    } catch (err) {
      console.error("Failed to create stash:", err);
      setError("Failed to create stash: " + String(err));
    }
  };

  const handleApplyStash = async (index: number) => {
    if (!repoInfo) return;
    try {
      await invoke("git_apply_stash_cmd", { repoPath: repoInfo.path, index });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to apply stash:", err);
      setError("Failed to apply stash: " + String(err));
    }
  };

  const handlePopStash = async (index: number) => {
    if (!repoInfo) return;
    try {
      await invoke("git_pop_stash_cmd", { repoPath: repoInfo.path, index });
      await Promise.all([
        refreshStatus(repoInfo.path),
        loadStashes(repoInfo.path),
      ]);
    } catch (err) {
      console.error("Failed to pop stash:", err);
      setError("Failed to pop stash: " + String(err));
    }
  };

  const handleDropStash = async (index: number) => {
    if (!repoInfo) return;
    try {
      await invoke("git_drop_stash_cmd", { repoPath: repoInfo.path, index });
      await loadStashes(repoInfo.path);
    } catch (err) {
      console.error("Failed to drop stash:", err);
      setError("Failed to drop stash: " + String(err));
    }
  };

  // ============================================================================
  // Multi-select Handlers
  // ============================================================================

  const toggleUnstagedSelection = useCallback((path: string) => {
    setSelectedUnstaged((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const toggleStagedSelection = useCallback((path: string) => {
    setSelectedStaged((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const handleStageSelected = async () => {
    if (!repoInfo || selectedUnstaged.size === 0) return;
    setLoading(true);
    try {
      for (const path of selectedUnstaged) {
        await invoke("git_stage_file_cmd", {
          repoPath: repoInfo.path,
          filePath: path,
        });
      }
      setSelectedUnstaged(new Set());
      await refreshStatus(repoInfo.path);
    } catch (err) {
      setError("Failed to stage files: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUnstageSelected = async () => {
    if (!repoInfo || selectedStaged.size === 0) return;
    setLoading(true);
    try {
      for (const path of selectedStaged) {
        await invoke("git_unstage_file_cmd", {
          repoPath: repoInfo.path,
          filePath: path,
        });
      }
      setSelectedStaged(new Set());
      await refreshStatus(repoInfo.path);
    } catch (err) {
      setError("Failed to unstage files: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadCommitHistory = useCallback(async (targetPath?: string) => {
    const repoPath = targetPath ?? repoInfoPathRef.current;
    if (!repoPath) return;

    setHistoryLoading(true);
    try {
      const log = await invoke<GitCommitInfo[]>("git_log_cmd", {
        repoPath,
        limit: commitLimit,
        all: true,
        branch: branchFilter === "all" ? null : branchFilter,
      });
      setCommits(log);
    } catch (err) {
      console.error("Failed to load commits:", err);
    } finally {
      setHistoryLoading(false);
    }
  }, [commitLimit, branchFilter]);

  // ============================================================================
  // Checkout & Cherry-pick Handlers
  // ============================================================================

  const handleCheckoutCommit = useCallback(
    async (commitId: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      try {
        await invoke("git_checkout_commit_cmd", {
          repoPath,
          commitId,
        });
        await Promise.all([
          refreshStatus(repoPath),
          loadCommitHistory(repoPath),
        ]);
      } catch (err) {
        console.error("Failed to checkout commit:", err);
        setError("Failed to checkout commit: " + String(err));
        throw err;
      }
    },
    [refreshStatus, loadCommitHistory],
  );

  const handleCherryPick = useCallback(
    async (commitId: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      try {
        await invoke("git_cherry_pick_cmd", {
          repoPath,
          commitId,
        });
        await Promise.all([
          refreshStatus(repoPath),
          loadCommitHistory(repoPath),
        ]);
      } catch (err) {
        console.error("Failed to cherry-pick:", err);
        setError("Failed to cherry-pick: " + String(err));
        throw err;
      }
    },
    [refreshStatus, loadCommitHistory],
  );

  const handleRevertCommit = useCallback(
    async (commitId: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      try {
        await invoke("git_revert_commit_cmd", {
          repoPath,
          commitId,
        });
        await Promise.all([
          refreshStatus(repoPath),
          loadCommitHistory(repoPath),
        ]);
      } catch (err) {
        console.error("Failed to revert commit:", err);
        setError("Failed to revert commit: " + String(err));
        throw err;
      }
    },
    [refreshStatus, loadCommitHistory],
  );

  // ============================================================================
  // Graph Actions
  // ============================================================================

  const handleCreateBranchAt = useCallback(
    async (name: string, commitId: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      await invoke("git_branch_at_commit_cmd", { repoPath, name, commitId });
      await Promise.all([refreshStatus(repoPath), loadCommitHistory(repoPath)]);
    },
    [refreshStatus, loadCommitHistory],
  );

  const handleCreateTagAt = useCallback(
    async (name: string, message: string, commitId: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      await invoke("git_create_tag_cmd", {
        repoPath,
        name,
        commitId,
        message: message || null,
      });
      const tagList = await invoke<TagInfo[]>("git_list_tags_cmd", {
        repoPath,
      });
      setTags(tagList);
      await Promise.all([refreshStatus(repoPath), loadCommitHistory(repoPath)]);
    },
    [refreshStatus, loadCommitHistory],
  );

  const handleResetCommit = useCallback(
    async (commitId: string, mode: ResetMode) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      await invoke("git_reset_cmd", { repoPath, commitId, mode });
      await Promise.all([refreshStatus(repoPath), loadCommitHistory(repoPath)]);
    },
    [refreshStatus, loadCommitHistory],
  );

  const handleMergeBranchByName = useCallback(
    async (name: string) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;
      const result = await invoke<string>("git_merge_branch_cmd", {
        repoPath,
        branchName: name,
      });
      notifications.show({
        title: "Merge Result",
        message: result,
        color: result.includes("Conflict") ? "orange" : "green",
      });
      await Promise.all([refreshStatus(repoPath), loadCommitHistory(repoPath)]);
    },
    [refreshStatus, loadCommitHistory],
  );

  // ============================================================================
  // Tags Handlers
  // ============================================================================

  const loadTags = useCallback(async (targetPath?: string) => {
    const repoPath = targetPath ?? repoInfoPathRef.current;
    if (!repoPath) return;
    try {
      const list = await invoke<TagInfo[]>("git_list_tags_cmd", {
        repoPath,
      });
      setTags(list);
    } catch (err) {
      console.error("Failed to load tags:", err);
    }
  }, []);

  const handleCreateTag = async () => {
    if (!repoInfo || !newTagName.trim()) return;
    try {
      await invoke("git_create_tag_cmd", {
        repoPath: repoInfo.path,
        name: newTagName.trim(),
        commitId: null, // Tag current HEAD
        message: newTagMessage.trim() || null,
      });
      setNewTagName("");
      setNewTagMessage("");
      setCreateTagOpen(false);
      await loadTags(repoInfo.path);
    } catch (err) {
      console.error("Failed to create tag:", err);
      setError("Failed to create tag: " + String(err));
    }
  };

  const handleDeleteTag = async (name: string) => {
    if (!repoInfo) return;
    try {
      await invoke("git_delete_tag_cmd", {
        repoPath: repoInfo.path,
        name,
      });
      await loadTags(repoInfo.path);
    } catch (err) {
      console.error("Failed to delete tag:", err);
      setError("Failed to delete tag: " + String(err));
      throw err;
    }
  };

  const repoHeadCommit = repoInfo?.head_commit ?? null;

  useEffect(() => {
    if (showTags && repoPathForWatch) {
      void loadTags(repoPathForWatch);
    }
  }, [showTags, repoPathForWatch, loadTags]);

  useEffect(() => {
    if (repoPathForWatch) {
      void loadCommitHistory(repoPathForWatch);
    }
  }, [repoPathForWatch, repoHeadCommit, loadCommitHistory]);

  const handleBranchFilterChange = useCallback((value: string) => {
    setBranchFilter(value);
    setCommitLimit(200);
  }, []);

  const handleLoadMore = useCallback(() => {
    setCommitLimit((current) => current + 200);
  }, []);

  const handleRefreshHistory = useCallback(() => {
    const repoPath = repoInfoPathRef.current;
    if (repoPath) void loadCommitHistory(repoPath);
  }, [loadCommitHistory]);

  const handleStageFile = useCallback(
    async (file: GitFileStatus) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;

      try {
        await invoke("git_stage_file_cmd", {
          repoPath,
          filePath: file.path,
        });
        await refreshStatus(repoPath);
      } catch (err) {
        console.error("Failed to stage file:", err);
      }
    },
    [refreshStatus],
  );

  const handleUnstageFile = useCallback(
    async (file: GitFileStatus) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;

      try {
        await invoke("git_unstage_file_cmd", {
          repoPath,
          filePath: file.path,
        });
        await refreshStatus(repoPath);
      } catch (err) {
        console.error("Failed to unstage file:", err);
      }
    },
    [refreshStatus],
  );

  const handleStageAll = async () => {
    if (!repoInfo) return;

    try {
      await invoke("git_stage_all_cmd", { repoPath: repoInfo.path });
      await refreshStatus(repoInfo.path);
    } catch (err) {
      console.error("Failed to stage all:", err);
    }
  };

  const handleCommitted = useCallback(async () => {
    const repoPath = repoInfoPathRef.current;
    if (!repoPath) return;
    await Promise.all([refreshStatus(repoPath), loadCommitHistory(repoPath)]);
  }, [refreshStatus, loadCommitHistory]);

  const handleOpenStashModal = useCallback(() => setStashModalOpen(true), []);
  const handleSetError = useCallback((message: string) => setError(message), []);

  const handleDiscardChanges = useCallback(
    async (file: GitFileStatus) => {
      const repoPath = repoInfoPathRef.current;
      if (!repoPath) return;

      if (!window.confirm(`Discard changes in ${file.path}?`)) return;

      try {
        await invoke("git_discard_changes_cmd", {
          repoPath,
          filePath: file.path,
        });
        await refreshStatus(repoPath);
      } catch (err) {
        console.error("Failed to discard changes:", err);
      }
    },
    [refreshStatus],
  );

  const handleInitRepo = async () => {
    if (!projectPath) return;

    setInitLoading(true);
    setError(null);

    try {
      const info = await invoke<GitRepoInfo>("git_init_repo_cmd", {
        path: projectPath,
      });
      setRepoInfo(info);
    } catch (err) {
      console.error("Failed to initialize repo:", err);
      setError(String(err));
    } finally {
      setInitLoading(false);
    }
  };

  if (!projectPath) {
    return (
      <Stack align="center" justify="center" h="100%" gap="sm">
        <FontAwesomeIcon
          icon={faCodeBranch}
          size="2x"
          style={{ opacity: 0.3 }}
        />
        <Text size="sm" c="dimmed">
          No project opened
        </Text>
      </Stack>
    );
  }

  if (loading) {
    return (
      <Stack align="center" justify="center" h="100%">
        <Loader size="sm" />
        <Text size="sm" c="dimmed">
          Detecting repository...
        </Text>
      </Stack>
    );
  }

  if (!repoInfo) {
    return (
      <Stack align="center" justify="center" h="100%" gap="sm" p="md">
        <FontAwesomeIcon
          icon={faCodeBranch}
          size="2x"
          style={{ opacity: 0.3 }}
        />
        <Text size="sm" c="dimmed">
          Not a Git repository
        </Text>
        <Text size="xs" c="dimmed" ta="center" maw={200}>
          Initialize Git to track changes in this database
        </Text>
        <Button
          size="sm"
          variant="light"
          leftSection={<FontAwesomeIcon icon={faFolderPlus} />}
          onClick={handleInitRepo}
          loading={initLoading}
        >
          Initialize Repository
        </Button>
        {error && (
          <Text size="xs" c="var(--app-danger)">
            {error}
          </Text>
        )}
      </Stack>
    );
  }

  return (
    <Stack gap="sm" p="sm" h="100%" style={{ overflow: "hidden" }}>
      {/* Header */}
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Menu shadow="md" width={250} position="bottom-start" withArrow>
            <Menu.Target>
              <Button
                variant="subtle"
                size="xs"
                color="var(--app-text-muted)"
                leftSection={<FontAwesomeIcon icon={faBranch} />}
                rightSection={
                  <FontAwesomeIcon icon={faChevronDown} size="xs" />
                }
                styles={{
                  root: {
                    paddingLeft: 4,
                    paddingRight: 4,
                    height: 24,
                  },
                  label: {
                    maxWidth: 120,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  },
                }}
              >
                {repoInfo.branch || "HEAD"}
              </Button>
            </Menu.Target>

            <Menu.Dropdown>
              <Menu.Label>Switch Branch</Menu.Label>
              <ScrollArea.Autosize mah={200}>
                {branches.length === 0 ? (
                  <Menu.Item disabled>No branches found</Menu.Item>
                ) : (
                  branches.map((branch) => (
                    <Menu.Item
                      key={branch.name}
                      leftSection={
                        branch.is_head ? (
                          <FontAwesomeIcon icon={faCheck} size="xs" />
                        ) : (
                          <Box w={12} />
                        )
                      }
                      onClick={() =>
                        void handleSwitchBranch(branch.name).catch(
                          () => undefined,
                        )
                      }
                      rightSection={
                        !branch.is_head &&
                        !branch.is_remote && (
                          <Group gap={4}>
                            <ActionIcon
                              size="xs"
                              variant="subtle"
                              color="var(--app-accent-color)"
                              onClick={(e) => {
                                e.stopPropagation();
                                openRenameModal(branch.name);
                              }}
                            >
                              <FontAwesomeIcon icon={faPencilAlt} />
                            </ActionIcon>
                            <ActionIcon
                              size="xs"
                              color="var(--app-danger)"
                              variant="subtle"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteBranch(branch.name).catch(
                                  () => undefined,
                                );
                              }}
                            >
                              <FontAwesomeIcon icon={faTrash} />
                            </ActionIcon>
                          </Group>
                        )
                      }
                    >
                      <Text size="xs" truncate>
                        {branch.name}
                      </Text>
                    </Menu.Item>
                  ))
                )}
              </ScrollArea.Autosize>
              <Menu.Divider />
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faPlus} />}
                onClick={() => setCreateBranchOpen(true)}
              >
                Create Branch...
              </Menu.Item>
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
                onClick={openMergeModal}
              >
                Merge Branch...
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          {repoInfo.is_dirty && (
            <Badge size="xs" color="var(--app-warning)">
              Uncommitted
            </Badge>
          )}
        </Group>
        <Group gap={0}>
          <Menu shadow="md" width={150}>
            <Menu.Target>
              <Tooltip label="Sync">
                <ActionIcon variant="subtle" size="xs" color="var(--app-text-muted)">
                  <FontAwesomeIcon icon={faArrowUp} size="xs" />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Remote Operations</Menu.Label>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon icon={faSync} color="var(--app-text-muted)" size="xs" />
                }
                onClick={handleFetch}
              >
                Fetch
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon
                    icon={faArrowDown}
                    color="var(--app-text-muted)"
                    size="xs"
                  />
                }
                onClick={handlePull}
              >
                Pull
              </Menu.Item>
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon icon={faArrowUp} color="var(--app-text-muted)" size="xs" />
                }
                onClick={handlePush}
              >
                Push
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={
                  <FontAwesomeIcon icon={faFileCode} color="var(--app-text-muted)" size="xs" />
                }
                onClick={handleOpenGitignore}
              >
                Edit .gitignore
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>

          <Tooltip label="Refresh">
            <ActionIcon
              variant="subtle"
              size="xs"
              onClick={() => refreshStatus(repoInfo.path)}
              color="var(--app-text-muted)"
            >
              <FontAwesomeIcon icon={faSync} size="xs" />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>

      {/* Error */}
      {error && (
        <Text size="xs" c="var(--app-danger)">
          {error}
        </Text>
      )}

      <Tabs
        value={activeTab}
        onChange={(value) => setActiveTab(value ?? "changes")}
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Tabs.List>
          <Tabs.Tab
            value="changes"
            leftSection={<FontAwesomeIcon icon={faFileCode} size="xs" />}
          >
            Changes ({stagedFiles.length + unstagedFiles.length})
          </Tabs.Tab>
          <Tabs.Tab
            value="history"
            leftSection={<FontAwesomeIcon icon={faCodeBranch} size="xs" />}
          >
            History ({commits.length})
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel
          value="changes"
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            paddingTop: 8,
          }}
        >
          <GitCommitComposer
            repoPath={repoInfo.path}
            stagedCount={stagedFiles.length}
            hasCommits={commits.length > 0}
            hasChanges={unstagedFiles.length > 0 || stagedFiles.length > 0}
            onOpenStashModal={handleOpenStashModal}
            onCommitted={handleCommitted}
            onError={handleSetError}
          />

          <ScrollArea style={{ flex: 1, minHeight: 0 }}>
            <Stack gap="xs">
          {/* Staged Changes */}
          <Box>
            <Group justify="space-between" mb={4}>
              <Group gap="xs">
                <Checkbox
                  size="xs"
                  checked={
                    selectedStaged.size === stagedFiles.length &&
                    stagedFiles.length > 0
                  }
                  indeterminate={
                    selectedStaged.size > 0 &&
                    selectedStaged.size < stagedFiles.length
                  }
                  onChange={(e) => {
                    if (e.currentTarget.checked) {
                      setSelectedStaged(
                        new Set(stagedFiles.map((f) => f.path)),
                      );
                    } else {
                      setSelectedStaged(new Set());
                    }
                  }}
                />
                <Text size="xs" fw={500} tt="uppercase" c="dimmed">
                  Staged Changes ({stagedFiles.length})
                </Text>
              </Group>
              {selectedStaged.size > 0 && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  onClick={handleUnstageSelected}
                >
                  Unstage Selected
                </Button>
              )}
            </Group>

            {/* Conflict Warning */}
            {conflicts.length > 0 && (
              <Button
                color="var(--app-danger)"
                fullWidth
                mb="xs"
                leftSection={<FontAwesomeIcon icon={faTriangleExclamation} />}
                onClick={() => setShowConflictResolver(true)}
              >
                Resolve {conflicts.length} Conflicts
              </Button>
            )}

            {stagedFiles.length === 0 ? (
              <Text size="xs" c="dimmed" fs="italic">
                No staged changes
              </Text>
            ) : (
              <Stack gap={2}>
                {stagedFiles.map((file) => (
                  <GitFileRow
                    key={file.path}
                    file={file}
                    variant="staged"
                    selected={selectedStaged.has(file.path)}
                    isActiveDiff={activeTabId === `git-diff-${file.path}`}
                    onToggleSelect={toggleStagedSelection}
                    onOpenFile={handleOpenRepoFile}
                    onBlame={handleBlame}
                    onViewDiff={handleViewDiff}
                    onPrimaryAction={handleUnstageFile}
                  />
                ))}
              </Stack>
            )}
          </Box>

          {/* Unstaged Changes */}
          <Box>
            <Group justify="space-between" mb={4}>
              <Group gap="xs">
                <Checkbox
                  size="xs"
                  checked={
                    selectedUnstaged.size === unstagedFiles.length &&
                    unstagedFiles.length > 0
                  }
                  indeterminate={
                    selectedUnstaged.size > 0 &&
                    selectedUnstaged.size < unstagedFiles.length
                  }
                  onChange={(e) => {
                    if (e.currentTarget.checked) {
                      setSelectedUnstaged(
                        new Set(unstagedFiles.map((f) => f.path)),
                      );
                    } else {
                      setSelectedUnstaged(new Set());
                    }
                  }}
                />
                <Text size="xs" fw={500} tt="uppercase" c="dimmed">
                  Changes ({unstagedFiles.length})
                </Text>
              </Group>
              <Group gap={2}>
                {selectedUnstaged.size > 0 && (
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={handleStageSelected}
                    color="var(--app-text-muted)"
                    style={{ fontWeight: "400" }}
                  >
                    Stage Selected
                  </Button>
                )}
                {unstagedFiles.length > 0 && (
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={handleStageAll}
                    color="var(--app-text-muted)"
                    style={{ fontWeight: "400" }}
                  >
                    Stage all
                  </Button>
                )}
              </Group>
            </Group>
            {unstagedFiles.length === 0 ? (
              <Text size="xs" c="dimmed" fs="italic">
                No changes
              </Text>
            ) : (
              <Stack gap={2}>
                {unstagedFiles.map((file) => (
                  <GitFileRow
                    key={file.path}
                    file={file}
                    variant="unstaged"
                    selected={selectedUnstaged.has(file.path)}
                    isActiveDiff={activeTabId === `git-diff-${file.path}`}
                    onToggleSelect={toggleUnstagedSelection}
                    onOpenFile={handleOpenRepoFile}
                    onBlame={handleBlame}
                    onViewDiff={handleViewDiff}
                    onPrimaryAction={handleStageFile}
                    onDiscard={handleDiscardChanges}
                  />
                ))}
              </Stack>
            )}
          </Box>

          {/* Diff Modal */}
          {/* Modals removed */}

              {/* Stash List Section - Collapsible */}
              {stashes.length > 0 && (
                <Box mt="xs">
                  <Group
                    gap="xs"
                    mb={4}
                    style={{ cursor: "pointer" }}
                    onClick={() => setShowStashes(!showStashes)}
                  >
                    <FontAwesomeIcon
                      icon={showStashes ? faChevronDown : faChevronRight}
                      size="xs"
                    />
                    <Text size="xs" fw={500} tt="uppercase" c="dimmed">
                      Stashes ({stashes.length})
                    </Text>
                  </Group>
                  <Collapse in={showStashes}>
                    <Stack gap={2}>
                      {stashes.map((stash) => (
                        <Paper key={stash.commit_id} p={4} withBorder>
                          <Group justify="space-between" wrap="nowrap">
                            <Text size="xs" truncate flex={1}>
                              {stash.message}
                            </Text>
                            <Group gap={2}>
                              <Tooltip label="Apply">
                                <ActionIcon
                                  size="xs"
                                  variant="subtle"
                                  onClick={() => handleApplyStash(stash.index)}
                                >
                                  <FontAwesomeIcon icon={faCheck} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label="Pop">
                                <ActionIcon
                                  size="xs"
                                  variant="subtle"
                                  color="var(--app-success)"
                                  onClick={() => handlePopStash(stash.index)}
                                >
                                  <FontAwesomeIcon icon={faUndo} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label="Drop">
                                <ActionIcon
                                  size="xs"
                                  variant="subtle"
                                  color="var(--app-danger)"
                                  onClick={() => handleDropStash(stash.index)}
                                >
                                  <FontAwesomeIcon icon={faTrash} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Group>
                        </Paper>
                      ))}
                    </Stack>
                  </Collapse>
                </Box>
              )}

              {/* Tags Section */}
              <Box mt="xs">
                <Group
                  gap="xs"
                  mb={4}
                  style={{ cursor: "pointer" }}
                  onClick={() => setShowTags(!showTags)}
                >
                  <FontAwesomeIcon
                    icon={showTags ? faChevronDown : faChevronRight}
                    size="xs"
                  />
                  <Text size="xs" fw={500} tt="uppercase" c="dimmed">
                    Tags ({tags.length})
                  </Text>
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCreateTagOpen(true);
                    }}
                  >
                    <FontAwesomeIcon icon={faPlus} />
                  </ActionIcon>
                </Group>
                <Collapse in={showTags}>
                  <Stack gap={2}>
                    {tags.length === 0 ? (
                      <Text size="xs" c="dimmed">
                        No tags
                      </Text>
                    ) : (
                      tags.map((tag) => (
                        <Paper key={tag.name} p={4} withBorder>
                          <Group justify="space-between" wrap="nowrap">
                            <Text size="xs" truncate flex={1}>
                              {tag.name}
                            </Text>
                            <Group gap={2}>
                              <Badge size="xs" variant="light" color="var(--app-text-muted)">
                                {tag.commit_id.slice(0, 7)}
                              </Badge>
                              <Tooltip label="Delete">
                                <ActionIcon
                                  size="xs"
                                  variant="subtle"
                                  color="var(--app-danger)"
                                  onClick={() =>
                                    void handleDeleteTag(tag.name).catch(
                                      () => undefined,
                                    )
                                  }
                                >
                                  <FontAwesomeIcon icon={faTrash} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Group>
                        </Paper>
                      ))
                    )}
                  </Stack>
                </Collapse>
              </Box>
            </Stack>
          </ScrollArea>
        </Tabs.Panel>

        <Tabs.Panel
          value="history"
          style={{ flex: 1, minHeight: 0, paddingTop: 8 }}
        >
          <GitGraphView
            repoPath={repoInfo.path}
            commits={commits}
            loading={historyLoading}
            headCommitId={repoInfo.head_commit}
            branches={branches}
            branchFilter={branchFilter}
            onBranchFilterChange={handleBranchFilterChange}
            hasMore={commits.length >= commitLimit}
            onLoadMore={handleLoadMore}
            onRefresh={handleRefreshHistory}
            onCheckoutCommit={handleCheckoutCommit}
            onCherryPick={handleCherryPick}
            onRevertCommit={handleRevertCommit}
            onReset={handleResetCommit}
            onCreateBranchAt={handleCreateBranchAt}
            onCreateTagAt={handleCreateTagAt}
            onDeleteTag={handleDeleteTag}
            onSwitchBranch={handleSwitchBranch}
            onDeleteBranch={handleDeleteBranch}
            onRenameBranch={openRenameModal}
            onMergeBranch={handleMergeBranchByName}
          />
        </Tabs.Panel>
      </Tabs>
      <Modal
        opened={createBranchOpen}
        onClose={() => setCreateBranchOpen(false)}
        title="Create New Branch"
        size="sm"
      >
        <Stack gap="md">
          <TextInput
            label="Branch Name"
            placeholder="feature/new-feature"
            value={newBranchName}
            onChange={(e) => setNewBranchName(e.currentTarget.value)}
            data-autofocus
            onKeyDown={(e) => {
              if (e.key === "Enter" && newBranchName.trim()) {
                handleCreateBranch();
              }
            }}
          />
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => setCreateBranchOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreateBranch}
              disabled={!newBranchName.trim()}
            >
              Create
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={gitignoreOpen}
        onClose={() => setGitignoreOpen(false)}
        title="Edit .gitignore"
        size="lg"
      >
        <Stack>
          <Text size="xs" c="dimmed">
            Each line is a pattern to exclude files/folders from version
            control.
          </Text>
          <Textarea
            value={gitignoreContent}
            onChange={(e) => setGitignoreContent(e.currentTarget.value)}
            minRows={10}
            maxRows={20}
            autosize
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setGitignoreOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveGitignore}>Save</Button>
          </Group>
        </Stack>
      </Modal>

      {/* Conflict Resolver Modal */}
      <Modal
        opened={showConflictResolver}
        onClose={() => setShowConflictResolver(false)}
        title="Resolve Conflicts"
        size="xl"
      >
        {repoInfo && (
          <ConflictResolver
            repoPath={repoInfo.path}
            files={conflicts}
            onResolve={() => {
              setShowConflictResolver(false);
              refreshStatus(repoInfo.path);
              checkConflicts(repoInfo.path);
            }}
            onCancel={() => setShowConflictResolver(false)}
          />
        )}
      </Modal>

      {/* Rename Branch Modal */}
      <Modal
        opened={renameModalOpen}
        onClose={() => setRenameModalOpen(false)}
        title="Rename Branch"
        size="sm"
      >
        <Stack>
          <Text size="sm">
            Renaming branch: <b>{branchToRename}</b>
          </Text>
          <TextInput
            label="New Name"
            value={renameBranchName}
            onChange={(e) => setRenameBranchName(e.currentTarget.value)}
            data-autofocus
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRenameModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleRenameBranch}>Rename</Button>
          </Group>
        </Stack>
      </Modal>

      {/* Merge Branch Modal */}
      <Modal
        opened={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        title="Merge Branch"
        size="sm"
      >
        <Stack>
          <Text size="sm">
            Select a branch to merge into <b>{repoInfo?.branch || "HEAD"}</b>:
          </Text>
          <ScrollArea.Autosize mah={200}>
            <Stack gap="xs">
              {mergeModalOpen &&
                branches
                  .filter((b) => b.name !== repoInfo?.branch)
                  .map((b) => (
                    <Button
                      key={b.name}
                      variant={branchToMerge === b.name ? "filled" : "outline"}
                      color={b.is_remote ? "red" : "blue"}
                      size="xs"
                      onClick={() => setBranchToMerge(b.name)}
                      fullWidth
                      justify="flex-start"
                    >
                      {b.name} {b.is_remote ? "(Remote)" : ""}
                    </Button>
                  ))}
            </Stack>
          </ScrollArea.Autosize>
          <Group justify="flex-end" mt="md">
            <Button variant="default" onClick={() => setMergeModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleMergeBranch} disabled={!branchToMerge}>
              Merge
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Stash Modal */}
      <Modal
        opened={stashModalOpen}
        onClose={() => setStashModalOpen(false)}
        title="Create Stash"
        size="sm"
      >
        <Stack gap="md">
          <TextInput
            label="Stash Message (optional)"
            placeholder="WIP on feature..."
            value={stashMessage}
            onChange={(e) => setStashMessage(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setStashModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateStash}>Create Stash</Button>
          </Group>
        </Stack>
      </Modal>

      {/* Create Tag Modal */}
      <Modal
        opened={createTagOpen}
        onClose={() => setCreateTagOpen(false)}
        title="Create Tag"
        size="sm"
      >
        <Stack gap="md">
          <TextInput
            label="Tag Name"
            placeholder="v1.0.0"
            value={newTagName}
            onChange={(e) => setNewTagName(e.currentTarget.value)}
            data-autofocus
          />
          <TextInput
            label="Message (optional)"
            placeholder="Release notes..."
            value={newTagMessage}
            onChange={(e) => setNewTagMessage(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setCreateTagOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateTag} disabled={!newTagName.trim()}>
              Create Tag
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
});
