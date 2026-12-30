import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowDown,
  faArrowUp,
  faArrowUpRightFromSquare,
  faCheckCircle,
  faColumns,
  faCompress,
  faExchangeAlt,
  faExpand,
  faHistory,
  faList,
  faSync,
  faTriangleExclamation,
  faAlignLeft,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import {
  DiffViewer,
  type DiffViewerHandle,
  type StructuredDiff,
} from "./DiffViewer";
import { BlameViewer } from "./BlameViewer";
import { getFileIcon } from "../shared/tree";

export interface GitViewData {
  repoPath: string;
  filePath: string;
  initialView: "diff" | "blame";
}

interface GitFileViewerProps {
  data: GitViewData;
  onOpenFile?: (path: string) => void;
}

interface DiffLoadState {
  key: string | null;
  data: StructuredDiff | null;
  error: string | null;
}

function splitRelativePath(filePath: string): {
  fileName: string;
  dirPath: string;
} {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash === -1) return { fileName: normalized, dirPath: "" };
  return {
    fileName: normalized.slice(lastSlash + 1) || normalized,
    dirPath: normalized.slice(0, lastSlash),
  };
}

export const GitFileViewer: React.FC<GitFileViewerProps> = ({
  data,
  onOpenFile,
}) => {
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState<"diff" | "blame">(data.initialView);
  const [layout, setLayout] = useState<"unified" | "split">("split");
  const [collapseUnchanged, setCollapseUnchanged] = useState(true);
  const [wordWrap, setWordWrap] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffState, setDiffState] = useState<DiffLoadState>({
    key: null,
    data: null,
    error: null,
  });
  const [changeNav, setChangeNav] = useState({ total: 0, current: 0 });

  const diffViewerRef = useRef<DiffViewerHandle | null>(null);
  const requestIdRef = useRef(0);
  const lastFetchedRef = useRef<string | null>(null);

  const currentKey = `${data.repoPath}\0${data.filePath}`;
  const fetchToken = `${currentKey}\0${refreshTick}`;

  useEffect(() => {
    if (viewMode !== "diff") return;
    if (lastFetchedRef.current === fetchToken) return;

    const requestId = ++requestIdRef.current;
    let cancelled = false;

    setLoadingDiff(true);
    setDiffState((prev) =>
      prev.key === currentKey
        ? { ...prev, error: null }
        : { key: currentKey, data: null, error: null },
    );

    void invoke<StructuredDiff>("git_get_structured_diff_cmd", {
      repoPath: data.repoPath,
      filePath: data.filePath,
    })
      .then((diff) => {
        if (cancelled || requestId !== requestIdRef.current) return;
        lastFetchedRef.current = fetchToken;
        setDiffState({ key: currentKey, data: diff, error: null });
      })
      .catch((err) => {
        if (cancelled || requestId !== requestIdRef.current) return;
        lastFetchedRef.current = fetchToken;
        console.error("Failed to load diff:", err);
        setDiffState((prev) => ({
          key: currentKey,
          data: prev.key === currentKey ? prev.data : null,
          error: String(err),
        }));
      })
      .finally(() => {
        if (!cancelled && requestId === requestIdRef.current) {
          setLoadingDiff(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, currentKey, fetchToken, data.repoPath, data.filePath]);

  const activeDiff = diffState.key === currentKey ? diffState.data : null;
  const activeError = diffState.key === currentKey ? diffState.error : null;

  const { fileName, dirPath } = useMemo(
    () => splitRelativePath(data.filePath),
    [data.filePath],
  );

  const fullPath = useMemo(() => {
    const base = data.repoPath.replace(/[/\\]+$/, "");
    return `${base}/${data.filePath.replace(/^[/\\]+/, "")}`;
  }, [data.repoPath, data.filePath]);

  const hasChanges =
    activeDiff !== null && activeDiff.old_content !== activeDiff.new_content;
  const isNewFile =
    activeDiff !== null &&
    activeDiff.old_content === "" &&
    activeDiff.new_content !== "";

  const additions = activeDiff?.stats.additions ?? 0;
  const deletions = activeDiff?.stats.deletions ?? 0;
  const totalLines = additions + deletions;
  const addPercent = totalLines > 0 ? (additions / totalLines) * 100 : 0;
  const delPercent = totalLines > 0 ? (deletions / totalLines) * 100 : 0;

  const handleRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const handleOpenSourceFile = useCallback(() => {
    onOpenFile?.(fullPath);
  }, [onOpenFile, fullPath]);

  const handleChangeCount = useCallback((total: number, current: number) => {
    setChangeNav((prev) =>
      prev.total === total && prev.current === current
        ? prev
        : { total, current },
    );
  }, []);

  const handlePreviousChange = useCallback(() => {
    diffViewerRef.current?.goToChange("previous");
  }, []);

  const handleNextChange = useCallback(() => {
    diffViewerRef.current?.goToChange("next");
  }, []);

  return (
    <Stack gap={0} h="100%" w="100%" style={{ overflow: "hidden" }}>
      {/* Single unified toolbar */}
      <Group
        justify="space-between"
        wrap="wrap"
        className="git-diff-toolbar"
        role="toolbar"
        aria-label={t("git.diff.viewerAria", {
          defaultValue: "Git diff viewer",
        })}
      >
        <Group gap="xs" wrap="nowrap" style={{ minWidth: 0, flex: "1 1 220px" }}>
          <Box style={{ flexShrink: 0, display: "flex" }} aria-hidden="true">
            {getFileIcon(fileName, "file")}
          </Box>
          <Tooltip label={fullPath} openDelay={300}>
            <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
              <Text size="sm" fw={600} truncate>
                {fileName}
              </Text>
              {dirPath ? (
                <Text size="xs" c="var(--app-text-muted)" truncate>
                  {dirPath}
                </Text>
              ) : null}
            </Group>
          </Tooltip>
          {viewMode === "diff" && activeDiff ? (
            <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
              {isNewFile ? (
                <Badge
                  size="xs"
                  variant="outline"
                  style={{
                    color: "var(--app-text)",
                    backgroundColor:
                      "color-mix(in srgb, var(--app-info) 16%, transparent)",
                    borderColor:
                      "color-mix(in srgb, var(--app-info) 45%, transparent)",
                  }}
                >
                  {t("git.diff.newFile", { defaultValue: "New file" })}
                </Badge>
              ) : null}
              <span
                className="git-diff-stat git-diff-stat--add"
                aria-label={t("git.diff.additions", {
                  count: additions,
                  defaultValue: "{{count}} additions",
                })}
              >
                <span aria-hidden="true">+</span>
                {additions}
              </span>
              <span
                className="git-diff-stat git-diff-stat--del"
                aria-label={t("git.diff.deletions", {
                  count: deletions,
                  defaultValue: "{{count}} deletions",
                })}
              >
                <span aria-hidden="true">−</span>
                {deletions}
              </span>
              {totalLines > 0 ? (
                <span
                  className="git-diff-bar"
                  role="img"
                  aria-label={t("git.diff.statsSummary", {
                    additions,
                    deletions,
                    defaultValue:
                      "{{additions}} additions, {{deletions}} deletions",
                  })}
                >
                  {additions > 0 ? (
                    <span
                      className="git-diff-bar__add"
                      style={{ width: `${addPercent}%`, minWidth: 2 }}
                    />
                  ) : null}
                  {deletions > 0 ? (
                    <span
                      className="git-diff-bar__del"
                      style={{ width: `${delPercent}%`, minWidth: 2 }}
                    />
                  ) : null}
                </span>
              ) : null}
            </Group>
          ) : null}
        </Group>

        <Group gap={6} wrap="wrap" style={{ flexShrink: 0 }}>
          {viewMode === "diff" && hasChanges ? (
            <>
              <Group gap={2} wrap="nowrap">
                <Tooltip
                  label={t("git.diff.previousChange", {
                    defaultValue: "Previous change",
                  })}
                >
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    miw={28}
                    mih={28}
                    color="var(--app-text)"
                    disabled={changeNav.total === 0}
                    onClick={handlePreviousChange}
                    aria-label={t("git.diff.previousChange", {
                      defaultValue: "Previous change",
                    })}
                  >
                    <FontAwesomeIcon icon={faArrowUp} size="xs" />
                  </ActionIcon>
                </Tooltip>
                {changeNav.total > 0 ? (
                  <Text
                    size="xs"
                    c="var(--app-text-muted)"
                    style={{
                      fontVariantNumeric: "tabular-nums",
                      minWidth: 34,
                      textAlign: "center",
                    }}
                  >
                    {t("git.diff.changePosition", {
                      current: changeNav.current,
                      total: changeNav.total,
                      defaultValue: "{{current}} / {{total}}",
                    })}
                  </Text>
                ) : null}
                <Tooltip
                  label={t("git.diff.nextChange", {
                    defaultValue: "Next change",
                  })}
                >
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    miw={28}
                    mih={28}
                    color="var(--app-text)"
                    disabled={changeNav.total === 0}
                    onClick={handleNextChange}
                    aria-label={t("git.diff.nextChange", {
                      defaultValue: "Next change",
                    })}
                  >
                    <FontAwesomeIcon icon={faArrowDown} size="xs" />
                  </ActionIcon>
                </Tooltip>
              </Group>

              <Divider orientation="vertical" my={4} />

              <SegmentedControl
                size="xs"
                value={layout}
                onChange={(v) => setLayout(v as "unified" | "split")}
                data={[
                  {
                    value: "unified",
                    label: (
                      <Group gap={4} wrap="nowrap">
                        <FontAwesomeIcon
                          icon={faList}
                          style={{ fontSize: 10 }}
                        />
                        <span>
                          {t("git.diff.unified", { defaultValue: "Unified" })}
                        </span>
                      </Group>
                    ),
                  },
                  {
                    value: "split",
                    label: (
                      <Group gap={4} wrap="nowrap">
                        <FontAwesomeIcon
                          icon={faColumns}
                          style={{ fontSize: 10 }}
                        />
                        <span>
                          {t("git.diff.split", { defaultValue: "Split" })}
                        </span>
                      </Group>
                    ),
                  },
                ]}
              />

              <Tooltip
                label={
                  collapseUnchanged
                    ? t("git.diff.showFullFile", {
                        defaultValue: "Show full file",
                      })
                    : t("git.diff.collapseUnchanged", {
                        defaultValue: "Show changes only",
                      })
                }
              >
                <ActionIcon
                  size="sm"
                  miw={28}
                  mih={28}
                  variant={collapseUnchanged ? "light" : "subtle"}
                  color={
                    collapseUnchanged
                      ? "var(--app-accent-color)"
                      : "var(--app-text)"
                  }
                  aria-pressed={collapseUnchanged}
                  aria-label={t("git.diff.collapseUnchanged", {
                    defaultValue: "Show changes only",
                  })}
                  onClick={() => setCollapseUnchanged((value) => !value)}
                >
                  <FontAwesomeIcon
                    icon={collapseUnchanged ? faExpand : faCompress}
                    size="xs"
                  />
                </ActionIcon>
              </Tooltip>

              <Tooltip
                label={t("git.diff.wordWrap", { defaultValue: "Word wrap" })}
              >
                <ActionIcon
                  size="sm"
                  miw={28}
                  mih={28}
                  variant={wordWrap ? "light" : "subtle"}
                  color={
                    wordWrap ? "var(--app-accent-color)" : "var(--app-text)"
                  }
                  aria-pressed={wordWrap}
                  aria-label={t("git.diff.wordWrap", {
                    defaultValue: "Word wrap",
                  })}
                  onClick={() => setWordWrap((value) => !value)}
                >
                  <FontAwesomeIcon icon={faAlignLeft} size="xs" />
                </ActionIcon>
              </Tooltip>

              <Divider orientation="vertical" my={4} />
            </>
          ) : null}

          {viewMode === "diff" ? (
            <Tooltip
              label={t("git.diff.refresh", { defaultValue: "Refresh diff" })}
            >
              <ActionIcon
                size="sm"
                miw={28}
                mih={28}
                variant="subtle"
                color="var(--app-text)"
                loading={loadingDiff && activeDiff !== null}
                onClick={handleRefresh}
                aria-label={t("git.diff.refresh", {
                  defaultValue: "Refresh diff",
                })}
              >
                <FontAwesomeIcon icon={faSync} size="xs" />
              </ActionIcon>
            </Tooltip>
          ) : null}

          {onOpenFile ? (
            <Tooltip
              label={t("git.diff.openFile", { defaultValue: "Open file" })}
            >
              <ActionIcon
                size="sm"
                miw={28}
                mih={28}
                variant="subtle"
                color="var(--app-text)"
                onClick={handleOpenSourceFile}
                aria-label={t("git.diff.openFile", {
                  defaultValue: "Open file",
                })}
              >
                <FontAwesomeIcon icon={faArrowUpRightFromSquare} size="xs" />
              </ActionIcon>
            </Tooltip>
          ) : null}

          <SegmentedControl
            size="xs"
            value={viewMode}
            onChange={(v) => setViewMode(v as "diff" | "blame")}
            data={[
              {
                value: "diff",
                label: (
                  <Group gap={4} wrap="nowrap">
                    <FontAwesomeIcon
                      icon={faExchangeAlt}
                      style={{ fontSize: 10 }}
                    />
                    <span>{t("git.diff.diff", { defaultValue: "Diff" })}</span>
                  </Group>
                ),
              },
              {
                value: "blame",
                label: (
                  <Group gap={4} wrap="nowrap">
                    <FontAwesomeIcon
                      icon={faHistory}
                      style={{ fontSize: 10 }}
                    />
                    <span>
                      {t("git.diff.blame", { defaultValue: "Blame" })}
                    </span>
                  </Group>
                ),
              },
            ]}
          />
        </Group>
      </Group>

      {/* Content */}
      <Box
        style={{
          flex: 1,
          minHeight: 0,
          overflow: viewMode === "blame" ? "auto" : "hidden",
        }}
      >
        {viewMode === "blame" ? (
          <BlameViewer repoPath={data.repoPath} filePath={data.filePath} />
        ) : activeError ? (
          <Stack
            align="center"
            justify="center"
            h="100%"
            gap="sm"
            p="xl"
            role="alert"
          >
            <FontAwesomeIcon
              icon={faTriangleExclamation}
              size="lg"
              color="var(--app-danger)"
              aria-hidden="true"
            />
            <Text size="sm" fw={600}>
              {t("git.diff.errorTitle", {
                defaultValue: "Could not load diff",
              })}
            </Text>
            <Text size="xs" c="var(--app-text-muted)" ta="center" maw={420}>
              {t("git.diff.errorHint", {
                defaultValue:
                  "Check whether the file was deleted, moved, or is binary.",
              })}
            </Text>
            <Text
              size="xs"
              c="var(--app-text-muted)"
              ta="center"
              maw={520}
              style={{ fontFamily: "monospace", wordBreak: "break-word" }}
            >
              {activeError}
            </Text>
            <Group gap="xs" mt="xs">
              <Button size="xs" variant="light" onClick={handleRefresh}>
                {t("git.diff.retry", { defaultValue: "Retry" })}
              </Button>
              {onOpenFile ? (
                <Button
                  size="xs"
                  variant="default"
                  onClick={handleOpenSourceFile}
                >
                  {t("git.diff.openFile", { defaultValue: "Open file" })}
                </Button>
              ) : null}
            </Group>
          </Stack>
        ) : !activeDiff ? (
          <Stack align="center" justify="center" h="100%" gap="xs">
            <Loader size="sm" />
            <Text size="xs" c="var(--app-text-muted)">
              {t("git.diff.loading", { defaultValue: "Loading diff..." })}
            </Text>
          </Stack>
        ) : !hasChanges ? (
          <Stack align="center" justify="center" h="100%" gap="sm" p="xl">
            <FontAwesomeIcon
              icon={faCheckCircle}
              size="lg"
              color="var(--app-success)"
              aria-hidden="true"
            />
            <Text size="sm" fw={600}>
              {t("git.diff.emptyTitle", {
                defaultValue: "No changes compared to HEAD",
              })}
            </Text>
            <Text size="xs" c="var(--app-text-muted)" ta="center" maw={360}>
              {t("git.diff.emptyHint", {
                defaultValue: "This file matches the last commit.",
              })}
            </Text>
            <Group gap="xs" mt="xs">
              <Button size="xs" variant="light" onClick={handleRefresh}>
                {t("git.diff.refresh", { defaultValue: "Refresh diff" })}
              </Button>
              {onOpenFile ? (
                <Button
                  size="xs"
                  variant="default"
                  onClick={handleOpenSourceFile}
                >
                  {t("git.diff.openFile", { defaultValue: "Open file" })}
                </Button>
              ) : null}
            </Group>
          </Stack>
        ) : (
          <DiffViewer
            ref={diffViewerRef}
            diff={activeDiff}
            layout={layout}
            collapseUnchanged={collapseUnchanged}
            wordWrap={wordWrap}
            onChangeCount={handleChangeCount}
          />
        )}
      </Box>
    </Stack>
  );
};
