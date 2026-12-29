import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import { useDatabaseStore } from "./databaseStore";

const mockedInvoke = vi.mocked(invoke);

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

describe("databaseStore connection status", () => {
  it("marks the database connected after a successful collections query", async () => {
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "get_collections_cmd") {
        return [{ name: "analysis", kind: "collection" }];
      }
      if (command === "get_db_path") return "/workspace/analysis/project.db";
      if (command === "get_resources_by_collections_cmd") return [];
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore.getState().refreshConnectionStatus();

    const state = useDatabaseStore.getState();
    expect(state.connectionStatus).toBe("connected");
    expect(state.dbPath).toBe("/workspace/analysis/project.db");
    expect(state.lastConnectionError).toBeNull();
    expect(state.collections).toHaveLength(1);
  });

  it("marks the database disconnected and keeps the failure reason", async () => {
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "get_db_path") return "/workspace/project.db";
      if (command === "get_collections_cmd") {
        throw new Error("database is locked");
      }
      throw new Error(`unexpected command ${command}`);
    });

    await useDatabaseStore.getState().refreshConnectionStatus();

    const state = useDatabaseStore.getState();
    expect(state.connectionStatus).toBe("disconnected");
    expect(state.lastConnectionError).toContain("database is locked");
    expect(state.dbPath).toBe("/workspace/project.db");
  });
});
