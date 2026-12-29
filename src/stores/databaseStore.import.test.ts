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

beforeEach(() => {
  mockedInvoke.mockReset();
  useDatabaseStore.setState({
    collections: [],
    resources: [],
    allLoadedResources: [],
    loadedCollections: [],
    activeCollection: null,
    activeResourceId: null,
    isLoading: false,
    error: null,
    collectionStats: {},
    connectionStatus: "connecting",
    dbPath: null,
    lastConnectionError: null,
  });
});

describe("databaseStore.importFile", () => {
  it("loads an unloaded target collection so the new resource becomes visible", async () => {
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "import_file_cmd") return undefined;
      if (command === "get_resources_by_collections_cmd") return [resource];
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore
      .getState()
      .importFile(resource.path, resource.collection);

    expect(mockedInvoke).toHaveBeenCalledWith("import_file_cmd", {
      path: resource.path,
      collectionName: resource.collection,
    });
    expect(mockedInvoke).toHaveBeenCalledWith(
      "get_resources_by_collections_cmd",
      { collections: [resource.collection] },
    );
    const state = useDatabaseStore.getState();
    expect(state.loadedCollections).toEqual([resource.collection]);
    expect(state.allLoadedResources).toEqual([resource]);
  });

  it("refreshes an already loaded collection without duplicating it", async () => {
    useDatabaseStore.setState({ loadedCollections: ["course"] });
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "import_file_cmd") return undefined;
      if (command === "get_resources_by_collections_cmd") return [resource];
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore
      .getState()
      .importFile(resource.path, resource.collection);

    expect(mockedInvoke).toHaveBeenCalledWith(
      "get_resources_by_collections_cmd",
      { collections: ["course"] },
    );
    const state = useDatabaseStore.getState();
    expect(state.loadedCollections).toEqual(["course"]);
    expect(state.allLoadedResources).toEqual([resource]);
  });
});
