import { useCallback, useState } from "react";

export const RECENT_PROJECTS_STORAGE_KEY = "recentProjects";
export const MAX_RECENT_PROJECTS = 10;

/** Collapse trailing separators so the same folder is not listed twice. */
export const normalizeRecentProjectPath = (rawPath: string): string => {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/[\\/]+$/, "");
  if (!stripped) return trimmed;
  if (/^[A-Za-z]:$/.test(stripped)) return trimmed;
  return stripped;
};

export const addRecentProject = (
  projects: readonly string[],
  rawPath: string,
): string[] => {
  const path = normalizeRecentProjectPath(rawPath);
  if (!path) return projects as string[];
  const rest = projects.filter(
    (entry) => normalizeRecentProjectPath(entry) !== path,
  );
  return [path, ...rest].slice(0, MAX_RECENT_PROJECTS);
};

export const removeRecentProject = (
  projects: readonly string[],
  rawPath: string,
): string[] => {
  const path = normalizeRecentProjectPath(rawPath);
  if (!path) return projects as string[];
  const next = projects.filter(
    (entry) => normalizeRecentProjectPath(entry) !== path,
  );
  return next.length === projects.length ? (projects as string[]) : next;
};

const readStoredRecentProjects = (): string[] => {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string") continue;
      const path = normalizeRecentProjectPath(entry);
      if (!path || seen.has(path)) continue;
      seen.add(path);
      result.push(path);
      if (result.length >= MAX_RECENT_PROJECTS) break;
    }
    return result;
  } catch {
    return [];
  }
};

const writeStoredRecentProjects = (projects: string[]) => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      RECENT_PROJECTS_STORAGE_KEY,
      JSON.stringify(projects),
    );
  } catch {
    // Storage failures must not break opening or closing a project.
  }
};

export function useRecentProjects() {
  const [recentProjects, setRecentProjects] = useState<string[]>(
    readStoredRecentProjects,
  );

  const addToRecent = useCallback((path: string) => {
    setRecentProjects((previous) => {
      const next = addRecentProject(previous, path);
      if (next.length === previous.length && next.every((entry, index) => entry === previous[index])) {
        return previous;
      }
      writeStoredRecentProjects(next);
      return next;
    });
  }, []);

  const removeFromRecent = useCallback((path: string) => {
    setRecentProjects((previous) => {
      const next = removeRecentProject(previous, path);
      if (next === previous) return previous;
      writeStoredRecentProjects(next);
      return next;
    });
  }, []);

  return {
    recentProjects,
    addToRecent,
    removeRecentProject: removeFromRecent,
  };
}
