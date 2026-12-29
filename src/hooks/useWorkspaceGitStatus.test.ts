import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listeners = new Map<string, (event: { payload: unknown }) => void>();
const invoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  },
}));

import { useWorkspaceGitStatus } from "./useWorkspaceGitStatus";

beforeEach(() => {
  invoke.mockReset();
  listeners.clear();
});

afterEach(() => {
  cleanup();
  listeners.clear();
});

describe("useWorkspaceGitStatus", () => {
  it("detects the repository and refreshes on git-refresh events", async () => {
    let dirty = false;
    let branch = "main";
    invoke.mockImplementation(async (command: string) => {
      if (command === "git_detect_repo_cmd") {
        return { path: "/repo", branch, is_dirty: dirty };
      }
      throw new Error(`unexpected command ${command}`);
    });

    const { result, unmount } = renderHook(() =>
      useWorkspaceGitStatus("/repo/chapters"),
    );

    await waitFor(() =>
      expect(result.current).toEqual({
        repoPath: "/repo",
        branch: "main",
        isDirty: false,
      }),
    );

    dirty = true;
    branch = "feature/status-bar";
    await act(async () => {
      listeners.get("git-refresh")?.({ payload: null });
      await new Promise((resolve) => window.setTimeout(resolve, 350));
    });

    await waitFor(() =>
      expect(result.current).toEqual({
        repoPath: "/repo",
        branch: "feature/status-bar",
        isDirty: true,
      }),
    );

    unmount();
    expect(listeners.has("git-refresh")).toBe(false);
  });

  it("clears the status when the path is outside a repository or absent", async () => {
    invoke.mockResolvedValueOnce(null);
    const initialProps: { path: string | null } = { path: "/tmp/not-a-repo" };
    const { result, rerender } = renderHook(
      ({ path }: { path: string | null }) => useWorkspaceGitStatus(path),
      { initialProps },
    );

    await waitFor(() => expect(result.current).toBeNull());
    expect(invoke).toHaveBeenCalledWith("git_detect_repo_cmd", {
      path: "/tmp/not-a-repo",
    });

    invoke.mockClear();
    rerender({ path: null });
    expect(result.current).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
