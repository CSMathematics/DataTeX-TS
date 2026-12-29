import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_RECENT_PROJECTS,
  RECENT_PROJECTS_STORAGE_KEY,
  addRecentProject,
  normalizeRecentProjectPath,
  removeRecentProject,
  useRecentProjects,
} from "./useRecentProjects";

beforeEach(() => {
  localStorage.clear();
});

describe("recent project helpers", () => {
  it("normalizes trailing separators without collapsing root paths", () => {
    expect(normalizeRecentProjectPath("/home/user/project/")).toBe(
      "/home/user/project",
    );
    expect(normalizeRecentProjectPath("/")).toBe("/");
    expect(normalizeRecentProjectPath("C:\\")).toBe("C:\\");
    expect(normalizeRecentProjectPath("   ")).toBe("");
  });

  it("adds the newest project first, dedupes and keeps the limit", () => {
    let projects: string[] = [];
    for (let index = 0; index < MAX_RECENT_PROJECTS + 3; index += 1) {
      projects = addRecentProject(projects, `/projects/${index}`);
    }
    expect(projects).toHaveLength(MAX_RECENT_PROJECTS);
    expect(projects[0]).toBe(`/projects/${MAX_RECENT_PROJECTS + 2}`);

    const reopened = addRecentProject(projects, "/projects/5/");
    expect(reopened[0]).toBe("/projects/5");
    expect(reopened.filter((entry) => entry === "/projects/5")).toHaveLength(1);
    expect(reopened).toHaveLength(MAX_RECENT_PROJECTS);
  });

  it("removes a project without touching unrelated entries", () => {
    const projects = ["/a", "/b", "/c"];
    expect(removeRecentProject(projects, "/b/")).toEqual(["/a", "/c"]);
    expect(removeRecentProject(projects, "/missing")).toBe(projects);
  });
});

describe("useRecentProjects", () => {
  it("loads valid entries from storage and filters corrupted data", () => {
    localStorage.setItem(
      RECENT_PROJECTS_STORAGE_KEY,
      JSON.stringify([
        "/first/",
        "/first",
        null,
        42,
        "/second",
      ]),
    );
    const { result } = renderHook(() => useRecentProjects());
    expect(result.current.recentProjects).toEqual(["/first", "/second"]);

    localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, "{broken");
    const broken = renderHook(() => useRecentProjects());
    expect(broken.result.current.recentProjects).toEqual([]);
  });

  it("persists additions and removals", () => {
    const { result } = renderHook(() => useRecentProjects());

    act(() => result.current.addToRecent("/one"));
    act(() => result.current.addToRecent("/two/"));
    expect(result.current.recentProjects).toEqual(["/two", "/one"]);
    expect(
      JSON.parse(localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY) ?? "[]"),
    ).toEqual(["/two", "/one"]);

    act(() => result.current.removeRecentProject("/one"));
    expect(result.current.recentProjects).toEqual(["/two"]);
    expect(
      JSON.parse(localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY) ?? "[]"),
    ).toEqual(["/two"]);
  });
});
