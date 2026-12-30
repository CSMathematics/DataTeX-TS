import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
  flushSharedPreferences,
  initSharedPreferences,
  resetSharedPreferencesForTests,
} from "./sharedPreferences";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const invokeMock = vi.mocked(invoke);

describe("sharedPreferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSharedPreferencesForTests();
    window.localStorage.clear();
    window.sessionStorage.clear();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });

  afterEach(() => {
    resetSharedPreferencesForTests();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("is a no-op outside the Tauri runtime", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    await initSharedPreferences();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("seeds the backend file from localStorage when none exists yet", async () => {
    window.localStorage.setItem("recentProjects", '["/home/user/proj"]');
    window.localStorage.setItem("stoicheia-perf", "1");
    invokeMock.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined);

    await initSharedPreferences();

    expect(invokeMock).toHaveBeenNthCalledWith(1, "load_shared_preferences_cmd");
    expect(invokeMock).toHaveBeenNthCalledWith(
      2,
      "patch_shared_preferences_cmd",
      {
        set: { recentProjects: '["/home/user/proj"]' },
        remove: [],
        clear: true,
      },
    );
  });

  it("hydrates localStorage from backend file and removes stale non-transient keys", async () => {
    window.localStorage.setItem("staleKey", "old");
    window.localStorage.setItem("stoicheia-perf", "1");
    window.localStorage.setItem("recentProjects", '["/old"]');
    invokeMock.mockResolvedValueOnce({
      recentProjects: '["/shared"]',
      "app-settings-store": '{"theme":"dark"}',
    });

    await initSharedPreferences();

    expect(window.localStorage.getItem("staleKey")).toBeNull();
    expect(window.localStorage.getItem("stoicheia-perf")).toBe("1");
    expect(window.localStorage.getItem("recentProjects")).toBe('["/shared"]');
    expect(window.localStorage.getItem("app-settings-store")).toBe(
      '{"theme":"dark"}',
    );
  });

  it("mirrors localStorage writes, removals, and ignores sessionStorage and transient keys", async () => {
    invokeMock.mockResolvedValueOnce({}).mockResolvedValueOnce(undefined);

    await initSharedPreferences();
    invokeMock.mockClear();

    window.localStorage.setItem("recentProjects", '["/a"]');
    window.localStorage.setItem("recentProjects", '["/a","/b"]');
    window.localStorage.setItem("toRemove", "temp");
    window.localStorage.removeItem("toRemove");
    window.localStorage.setItem("datatex-stoicheia-perf-capture", "1");
    window.sessionStorage.setItem("tabOnly", "ignore");

    await flushSharedPreferences();

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("patch_shared_preferences_cmd", {
      set: { recentProjects: '["/a","/b"]' },
      remove: ["toRemove"],
      clear: false,
    });
  });

  it("keeps the app usable and skips mirroring when loading fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    invokeMock.mockRejectedValueOnce(new Error("corrupt file"));

    await initSharedPreferences();
    invokeMock.mockClear();

    window.localStorage.setItem("recentProjects", '["/local"]');
    await flushSharedPreferences();

    expect(invokeMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("recentProjects")).toBe('["/local"]');
    warnSpy.mockRestore();
  });
});
