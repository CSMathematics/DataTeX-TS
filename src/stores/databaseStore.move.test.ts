import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import { useDatabaseStore, type Resource } from "./databaseStore";

const mockedInvoke = vi.mocked(invoke);

const resource: Resource = {
  id: "resource-1",
  path: "/library/course/lesson.tex",
  kind: "file",
  collection: "course",
  title: "lesson.tex",
  metadata: {},
};

const movedResource: Resource = { ...resource, collection: "archive" };

beforeEach(() => {
  mockedInvoke.mockReset();
  useDatabaseStore.setState({
    collections: [],
    resources: [],
    allLoadedResources: [resource],
    loadedCollections: ["course"],
    activeCollection: null,
    activeResourceId: null,
    isLoading: false,
    error: null,
    collectionStats: {},
    connectionStatus: "connected",
    dbPath: null,
    lastConnectionError: null,
  });
});

describe("databaseStore.moveResource", () => {
  it("loads an unloaded destination collection so the moved resource is visible", async () => {
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "update_cell_cmd") return undefined;
      if (command === "get_resources_by_collections_cmd") return [movedResource];
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore
      .getState()
      .moveResource(resource.id, "archive");

    expect(mockedInvoke).toHaveBeenCalledWith("update_cell_cmd", {
      tableName: "resources",
      id: resource.id,
      column: "collection",
      value: "archive",
    });
    expect(mockedInvoke).toHaveBeenCalledWith(
      "get_resources_by_collections_cmd",
      { collections: ["course", "archive"] },
    );
    const state = useDatabaseStore.getState();
    expect(state.loadedCollections).toEqual(["course", "archive"]);
    expect(state.allLoadedResources).toEqual([movedResource]);
  });

  it("updates the local row without refetching when the destination is already loaded", async () => {
    useDatabaseStore.setState({
      loadedCollections: ["course", "archive"],
    });
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "update_cell_cmd") return undefined;
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore
      .getState()
      .moveResource(resource.id, "archive");

    const state = useDatabaseStore.getState();
    expect(state.loadedCollections).toEqual(["course", "archive"]);
    expect(state.allLoadedResources).toEqual([movedResource]);
  });

  it("propagates failures so callers can report them", async () => {
    mockedInvoke.mockRejectedValue(new Error("database is locked"));

    await expect(
      useDatabaseStore.getState().moveResource(resource.id, "archive"),
    ).rejects.toThrow("database is locked");

    const state = useDatabaseStore.getState();
    expect(state.error).toContain("database is locked");
    expect(state.allLoadedResources).toEqual([resource]);
  });
});
