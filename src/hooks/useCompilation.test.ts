import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCompilation } from "./useCompilation";

const sourcePath = "/test/paper.tex";
const pdfPath = "/test/paper.pdf";
const settings = {
  pdfViewer: { autoRefresh: true },
  compilation: { defaultFilePreamble: "auto" },
  texEngine: { defaultEngine: "pdflatex" },
};
const listeners = new Map<string, (event: { payload: unknown }) => void>();
const invoke = vi.fn();
const stat = vi.fn();
const setCompileError = vi.fn();

vi.mock("../stores/settingsStore", () => ({
  useSettingsStore: Object.assign(
    (select: (store: unknown) => unknown) => select({ settings }),
    { getState: () => ({ settings }) },
  ),
}));
vi.mock("../stores/databaseStore", () => ({
  useDatabaseStore: { getState: () => ({ resources: [], allLoadedResources: [] }) },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  },
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  stat: (path: string) => stat(path),
  exists: async () => false,
}));

const renderCompilation = () => renderHook((id) => useCompilation({
  activeTab: { id },
  isTexFile: true,
  onSave: async () => true,
  setCompileError,
}), { initialProps: sourcePath });

const notice = (source = sourcePath, pdf = pdfPath) =>
  listeners.get("compiled-pdf-changed")?.({ payload: { sourcePath: source, pdfPath: pdf } });
const advance = async (ms: number) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
};

describe("compiled PDF refresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    settings.pdfViewer.autoRefresh = true;
    invoke.mockReset().mockResolvedValue(null);
    stat.mockReset().mockResolvedValue({ isFile: true, size: 800, mtime: new Date(1000) });
    setCompileError.mockReset();
  });

  afterEach(() => {
    cleanup();
    listeners.clear();
    vi.useRealTimers();
  });

  it("publishes one build, filters unrelated notices and accepts one external rewrite without polling", async () => {
    const { result, unmount } = renderCompilation();
    await act(async () => result.current.handleCompile());
    expect(result.current.pdfRefreshTrigger).toBe(1);
    expect(invoke).toHaveBeenCalledWith("watch_compiled_pdf_cmd", { sourcePath });
    await act(async () => notice());
    const count = stat.mock.calls.length;
    await advance(3000);
    expect(stat).toHaveBeenCalledTimes(count);
    stat.mockResolvedValue({ isFile: true, size: 800, mtime: new Date(2000) });
    await act(async () => {
      notice("/test/other.tex");
      notice(sourcePath, "/test/other.pdf");
    });
    expect(result.current.pdfRefreshTrigger).toBe(1);
    await act(async () => { notice(); notice(); });
    await act(async () => notice());
    expect(result.current.pdfRefreshTrigger).toBe(2);
    unmount();
    expect(listeners.size).toBe(0);
    expect(invoke).toHaveBeenCalledWith("unwatch_compiled_pdf_cmd");
  });

  it("polls only when the watcher fails, ignoring a truncated file and repeated stamps", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "watch_compiled_pdf_cmd") throw new Error("unavailable");
      return null;
    });
    const { result } = renderCompilation();
    await act(async () => result.current.handleCompile());
    stat.mockResolvedValueOnce({ isFile: true, size: 0, mtime: new Date(2000) });
    await advance(1000);
    expect(result.current.pdfRefreshTrigger).toBe(1);
    stat.mockResolvedValue({ isFile: true, size: 1200, mtime: new Date(1000) });
    await advance(3000);
    expect(result.current.pdfRefreshTrigger).toBe(2);
  });

  it("does not refresh an intermediate, failed or cancelled compilation", async () => {
    const { result } = renderCompilation();
    await act(async () => result.current.handleCompile());
    let reject!: (error: Error) => void;
    invoke.mockImplementation(async (command: string) => {
      if (command === "compile_tex") return new Promise((_, fail) => { reject = fail; });
      return null;
    });
    let build!: Promise<unknown>;
    await act(async () => { build = result.current.handleCompile(); });
    stat.mockResolvedValue({ isFile: true, size: 1100, mtime: new Date(3000) });
    await act(async () => notice());
    await advance(1500);
    expect(result.current.pdfRefreshTrigger).toBe(1);
    await act(async () => {
      reject(new Error("Compilation stopped by user"));
      await build;
    });
    await act(async () => notice());
    expect(setCompileError).toHaveBeenCalledWith("Error: Compilation stopped by user");
    expect(result.current.showLogPanel).toBe(true);
    expect(result.current.logEntries).toEqual([
      { type: "error", line: 0, message: "Error: Compilation stopped by user" },
    ]);
    expect(result.current.pdfRefreshTrigger).toBe(1);
  });

  it("applies a resource build to its initiating source after a tab switch", async () => {
    let finish!: () => void;
    invoke.mockImplementation(async (command: string) => {
      if (command === "find_latex_resource_id_cmd") return "resource-1";
      if (command === "compile_resource_cmd") return new Promise<void>((resolve) => { finish = resolve; });
      return null;
    });
    const { result, rerender } = renderCompilation();
    let build!: Promise<unknown>;
    await act(async () => { build = result.current.handleCompile(); });
    rerender("/test/other.tex");
    await act(async () => { finish(); await build; });
    expect(result.current.pdfRefreshTrigger).toBe(0);
    rerender(sourcePath);
    expect(result.current.pdfRefreshTrigger).toBe(1);
  });

  it("respects disabled auto refresh", async () => {
    settings.pdfViewer.autoRefresh = false;
    const { result } = renderCompilation();
    await act(async () => result.current.handleCompile());
    expect(result.current.pdfRefreshTrigger).toBe(0);
    expect(stat).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});
