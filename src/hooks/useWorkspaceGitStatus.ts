import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface WorkspaceGitStatus {
  repoPath: string;
  branch: string | null;
  isDirty: boolean;
}

interface GitRepoInfo {
  path: string;
  branch: string | null;
  is_dirty: boolean;
}

/**
 * Detects the Git repository containing the workspace and tracks its branch
 * and dirty state. The sidebar's Git panel owns the single Rust file watcher,
 * so this hook listens to its `git-refresh` notifications instead of
 * registering a competing watcher, and refreshes on window focus as a fallback.
 */
export function useWorkspaceGitStatus(
  workspacePath?: string | null,
): WorkspaceGitStatus | null {
  const [status, setStatus] = useState<WorkspaceGitStatus | null>(null);

  useEffect(() => {
    if (!workspacePath) {
      setStatus(null);
      return undefined;
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;
    let timer: number | undefined;
    let requestId = 0;

    const detect = async () => {
      const currentRequest = ++requestId;
      try {
        const info = await invoke<GitRepoInfo | null>("git_detect_repo_cmd", {
          path: workspacePath,
        });
        if (disposed || currentRequest !== requestId) return;
        setStatus(
          info
            ? {
                repoPath: info.path,
                branch: info.branch,
                isDirty: info.is_dirty,
              }
            : null,
        );
      } catch {
        if (!disposed && currentRequest === requestId) setStatus(null);
      }
    };

    const scheduleDetect = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void detect();
      }, delay);
    };

    void detect();

    const handleFocus = () => scheduleDetect(150);
    const handleGitRefresh = () => scheduleDetect(300);
    window.addEventListener("focus", handleFocus);
    void listen("git-refresh", handleGitRefresh)
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Browser/test environments without the Tauri event bridge keep the
        // initial detection and focus refresh working.
      });

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", handleFocus);
      unlisten?.();
    };
  }, [workspacePath]);

  return status;
}
