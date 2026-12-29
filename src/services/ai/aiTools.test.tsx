import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
const fsMock = vi.hoisted(() => ({
  exists: vi.fn(),
  mkdir: vi.fn(),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-fs", () => fsMock);

import { executeAgentTool, getAgentToolDefinitions } from "./toolRegistry";
import { buildAgentSystemPrompt } from "./agentPrompt";
import { useAIStore } from "../../stores/aiStore";
import { useAIApprovalStore } from "../../stores/aiApprovalStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useProjectStore } from "../../stores/projectStore";
import { registerAppCommands } from "../appCommandRegistry";
import type { PermissionMode } from "./permissionPolicy";

function setConversationPermissionMode(
  id: string,
  mode: PermissionMode,
): void {
  useAIStore.setState({
    conversations: [
      {
        id,
        title: "Test",
        messages: [],
        permissionMode: mode,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeConversationId: id,
  });
}

beforeEach(() => {
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_collections_cmd") return Promise.resolve([]);
    if (command === "get_resources_by_collections_cmd") return Promise.resolve([]);
    return Promise.resolve(null);
  });
});

afterEach(() => {
  vi.clearAllMocks();
  useAIApprovalStore.getState().cancelAll();
  useAIApprovalStore.getState().clearResolved();
  useAIStore.setState({ conversations: [], activeConversationId: null });
  useDatabaseStore.setState({
    collections: [],
    resources: [],
    allLoadedResources: [],
    loadedCollections: [],
  });
  useProjectStore.setState({ projectRoots: [], rootPath: null, projectData: [] });
});

describe("AI tool registry", () => {
  it("exposes the core application tools", () => {
    const names = getAgentToolDefinitions().map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "get_workspace_context",
        "open_resource",
        "read_resource",
        "propose_file_change",
        "create_resource",
        "update_resource_metadata",
        "set_resource_tags",
        "auto_link_bibliography_sources",
        "apply_package_change",
        "open_wizard",
        "list_app_commands",
        "invoke_app_command",
      ]),
    );
  });

  it("lists app commands with mutation risk classification", async () => {
    const result = await executeAgentTool("list_app_commands", {
      query: "git_commit_cmd",
    });
    expect(result.ok).toBe(true);
    const data = result.data as {
      commands: Array<{ name: string; readOnly: boolean }>;
    };
    const commit = data.commands.find((item) => item.name === "git_commit_cmd");
    expect(commit?.readOnly).toBe(false);

    const readResult = await executeAgentTool("list_app_commands", {
      query: "get_collections_cmd",
    });
    const readData = readResult.data as {
      commands: Array<{ name: string; readOnly: boolean }>;
    };
    expect(readData.commands[0]?.readOnly).toBe(true);
  });

  it("runs read-only app commands directly", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "Algebra" }]);
    const result = await executeAgentTool("invoke_app_command", {
      command: "get_collections_cmd",
      args: {},
    });
    expect(result.ok).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("get_collections_cmd", {});
    expect(useAIApprovalStore.getState().pending).toBeNull();
  });

  it("requires approval for mutating app commands and blocks rejected commands", async () => {
    const toolPromise = executeAgentTool("invoke_app_command", {
      command: "git_commit_cmd",
      args: { message: "AI change" },
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending?.tool).toBe(
        "invoke_app_command",
      ),
    );
    expect(invokeMock).not.toHaveBeenCalled();
    useAIApprovalStore.getState().reject();
    const result = await toolPromise;
    expect(result.ok).toBe(false);
    expect(result.rejected).toBe(true);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("executes mutating app commands after approval", async () => {
    invokeMock.mockResolvedValueOnce(null);
    const toolPromise = executeAgentTool("invoke_app_command", {
      command: "git_commit_cmd",
      args: { message: "AI change" },
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending).not.toBeNull(),
    );
    useAIApprovalStore.getState().approve();
    const result = await toolPromise;
    expect(result.ok).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("git_commit_cmd", {
      message: "AI change",
    });
  });


  it("propose_file_change requires approval and writes only when approved", async () => {
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    fsMock.exists.mockResolvedValue(false);
    fsMock.mkdir.mockResolvedValue(undefined);
    fsMock.writeTextFile.mockResolvedValue(undefined);

    const rejectedPromise = executeAgentTool("propose_file_change", {
      path: "/workspace/project/new.tex",
      content: "\\documentclass{article}",
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending?.tool).toBe(
        "propose_file_change",
      ),
    );
    useAIApprovalStore.getState().reject();
    const rejected = await rejectedPromise;
    expect(rejected.rejected).toBe(true);
    expect(fsMock.writeTextFile).not.toHaveBeenCalled();

    fsMock.exists.mockResolvedValue(false);
    const approvedPromise = executeAgentTool("propose_file_change", {
      path: "/workspace/project/new.tex",
      content: "\\documentclass{article}",
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending).not.toBeNull(),
    );
    useAIApprovalStore.getState().approve();
    const approved = await approvedPromise;
    expect(approved.ok).toBe(true);
    expect(fsMock.writeTextFile).toHaveBeenCalledWith(
      "/workspace/project/new.tex",
      "\\documentclass{article}",
    );
  });

  it("blocks file changes outside the workspace", async () => {
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    const result = await executeAgentTool("propose_file_change", {
      path: "/etc/passwd",
      content: "nope",
    });
    expect(result.ok).toBe(false);
    expect(useAIApprovalStore.getState().pending).toBeNull();
    expect(fsMock.writeTextFile).not.toHaveBeenCalled();
  });

  it("blocks symlink escapes by checking canonical paths", async () => {
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    invokeMock.mockImplementation((command: string, args?: any) => {
      if (command === "canonicalize_path_cmd") {
        if (args?.path === "/workspace/project/link.tex") {
          return Promise.resolve("/outside/secret.tex");
        }
        return Promise.resolve(args?.path ?? "");
      }
      if (command === "get_collections_cmd") return Promise.resolve([]);
      if (command === "get_resources_by_collections_cmd") return Promise.resolve([]);
      return Promise.resolve(null);
    });
    const result = await executeAgentTool("propose_file_change", {
      path: "/workspace/project/link.tex",
      content: "nope",
    });
    expect(result.ok).toBe(false);
    expect(useAIApprovalStore.getState().pending).toBeNull();
    expect(fsMock.writeTextFile).not.toHaveBeenCalled();
  });

  it("uses the selected agent prompt and runtime instructions", async () => {
    useAIStore.setState({
      builtInAgents: [
        {
          id: "builtin_latex_expert",
          name: "Test Agent",
          description: "",
          systemPrompt: "CUSTOM_AGENT_PROMPT_MARKER",
        },
      ],
      agents: [],
      activeAgentId: "builtin_latex_expert",
    });
    const prompt = await buildAgentSystemPrompt();
    expect(prompt).toContain("CUSTOM_AGENT_PROMPT_MARKER");
    expect(prompt).toContain("Approval policy");
    expect(prompt).toContain("open_wizard");
  });

  it("update_resource_metadata requires approval before writing typed metadata", async () => {
    invokeMock.mockImplementation((command: string, args?: any) => {
      if (command === "get_resource_cmd" && args?.id === "res-1") {
        return Promise.resolve({
          id: "res-1",
          path: "/workspace/project/a.tex",
          title: "a.tex",
          kind: "file",
          collection: "c",
          metadata: { field: "old" },
        });
      }
      if (command === "get_collections_cmd") return Promise.resolve([]);
      if (command === "get_resources_by_collections_cmd") return Promise.resolve([]);
      return Promise.resolve(null);
    });
    const toolPromise = executeAgentTool("update_resource_metadata", {
      resourceId: "res-1",
      metadata: { field_id: "new" },
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending?.tool).toBe(
        "update_resource_metadata",
      ),
    );
    expect(
      invokeMock.mock.calls.some(
        ([command]) => command === "save_typed_metadata_cmd",
      ),
    ).toBe(false);
    useAIApprovalStore.getState().reject();
    const result = await toolPromise;
    expect(result.rejected).toBe(true);
    expect(
      invokeMock.mock.calls.some(
        ([command]) => command === "save_typed_metadata_cmd",
      ),
    ).toBe(false);
  });

  it("lists and invokes registered app actions", async () => {
    const unregister = registerAppCommands({
      "ai:get-test-value": () => ({ value: 42 }),
      "ai:update-test-value": () => ({ updated: true }),
    });
    try {
      const listed = await executeAgentTool("list_app_actions", {
        query: "get-test",
      });
      expect(listed.data).toContain("ai:get-test-value");

      const direct = await executeAgentTool("invoke_app_action", {
        action: "ai:get-test-value",
        args: {},
      });
      expect(direct.ok).toBe(true);
      expect(useAIApprovalStore.getState().pending).toBeNull();

      const mutating = executeAgentTool("invoke_app_action", {
        action: "ai:update-test-value",
        args: {},
      });
      await vi.waitFor(() =>
        expect(useAIApprovalStore.getState().pending?.tool).toBe(
          "invoke_app_action",
        ),
      );
      useAIApprovalStore.getState().approve();
      expect((await mutating).ok).toBe(true);
    } finally {
      unregister();
    }
  });

  it("updates an approved application setting and rejects invalid keys", async () => {
    const original = useSettingsStore.getState().settings.editor.fontSize;
    const toolPromise = executeAgentTool("update_app_setting", {
      section: "editor",
      key: "fontSize",
      value: 16,
    });
    await vi.waitFor(() =>
      expect(useAIApprovalStore.getState().pending?.tool).toBe(
        "update_app_setting",
      ),
    );
    useAIApprovalStore.getState().approve();
    const result = await toolPromise;
    expect(result.ok).toBe(true);
    expect(useSettingsStore.getState().settings.editor.fontSize).toBe(16);
    useSettingsStore.getState().updateEditorSetting("fontSize", original);

    const invalid = await executeAgentTool("update_app_setting", {
      section: "editor",
      key: "doesNotExist",
      value: 4,
    });
    expect(invalid.ok).toBe(false);
  });

  it("controls workspace layout through app actions", async () => {
    const calls: Array<{ name: string; args: unknown }> = [];
    const unregister = registerAppCommands({
      "ai:workspace-get-state": () => {
        calls.push({ name: "get", args: null });
        return {
          mode: "editor",
          visible: ["source", "pdf"],
          splitAxis: "x",
          presets: ["right", "left", "bottom"],
        };
      },
      "ai:workspace-apply-preset": (args) => {
        calls.push({ name: "preset", args });
        return { preset: args.preset, visible: ["source", "pdf"], splitAxis: "y" };
      },
      "ai:workspace-toggle-pane": (args) => {
        calls.push({ name: "toggle", args });
        return { visible: ["source"] };
      },
    });
    try {
      const state = await executeAgentTool("workspace_layout", { action: "get" });
      expect(state.ok).toBe(true);
      const applied = await executeAgentTool("workspace_layout", {
        action: "preset",
        preset: "bottom",
      });
      expect(applied.ok).toBe(true);
      expect(applied.message).toContain("bottom");
      const toggled = await executeAgentTool("workspace_layout", {
        action: "toggle_pane",
        pane: "pdf",
      });
      expect(toggled.ok).toBe(true);
      expect(calls).toEqual([
        { name: "get", args: null },
        { name: "preset", args: { preset: "bottom" } },
        { name: "toggle", args: { pane: "pdf", fallback: undefined } },
      ]);
    } finally {
      unregister();
    }
  });

  it("controls Stoicheia view actions directly and gates source edits with approval", async () => {
    const unregister = registerAppCommands({
      "stoicheia:get-state": () => ({
        activeTool: "cursor",
        zoomLevel: 1,
        sourceLength: 42,
      }),
      "stoicheia:get-source": () => ({ source: "\\draw (0,0) -- (1,1);" }),
      "stoicheia:set-zoom": (args) => ({ zoomLevel: args.zoom }),
      "stoicheia:undo": () => ({ canUndo: false }),
      "stoicheia:insert-command": (args) => ({ inserted: args.command }),
    });
    try {
      const unsupported = await executeAgentTool("stoicheia_control", {
        action: "set_zoom",
        zoom: 2,
      });
      expect(unsupported.ok).toBe(true);
      expect(useAIApprovalStore.getState().pending).toBeNull();

      const state = await executeAgentTool("stoicheia_control", {
        action: "get_state",
      });
      expect(state.ok).toBe(true);
      expect((state.data as any).activeTool).toBe("cursor");

      const undoPromise = executeAgentTool("stoicheia_control", {
        action: "undo",
      });
      await vi.waitFor(() =>
        expect(useAIApprovalStore.getState().pending?.tool).toBe(
          "stoicheia_control",
        ),
      );
      useAIApprovalStore.getState().reject();
      expect((await undoPromise).rejected).toBe(true);

      const insertPromise = executeAgentTool("stoicheia_control", {
        action: "insert_command",
        command: "\\draw (0,0) -- (1,0);",
      });
      await vi.waitFor(() =>
        expect(useAIApprovalStore.getState().pending?.tool).toBe(
          "stoicheia_control",
        ),
      );
      useAIApprovalStore.getState().approve();
      const inserted = await insertPromise;
      expect(inserted.ok).toBe(true);
    } finally {
      unregister();
    }
  });

  it("blocks state-changing tools in Plan mode and allows read-only calls", async () => {
    setConversationPermissionMode("conv-plan", "plan");
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    const context = { conversationId: "conv-plan" };

    const blockedWrite = await executeAgentTool(
      "propose_file_change",
      { path: "/workspace/project/plan.tex", content: "nope" },
      context,
    );
    expect(blockedWrite.ok).toBe(false);
    expect(blockedWrite.message).toContain("Blocked by Plan mode");
    expect(fsMock.writeTextFile).not.toHaveBeenCalled();
    expect(useAIApprovalStore.getState().pending).toBeNull();

    const read = await executeAgentTool(
      "list_app_commands",
      { query: "git_status_cmd" },
      context,
    );
    expect(read.ok).toBe(true);

    const readOnlyCommand = await executeAgentTool(
      "invoke_app_command",
      { command: "get_collections_cmd", args: {} },
      context,
    );
    expect(readOnlyCommand.ok).toBe(true);

    const blockedCommand = await executeAgentTool(
      "invoke_app_command",
      { command: "git_commit_cmd", args: { message: "blocked" } },
      context,
    );
    expect(blockedCommand.ok).toBe(false);
    expect(blockedCommand.message).toContain("Blocked by Plan mode");
    expect(useAIApprovalStore.getState().pending).toBeNull();

    const blockedStoicheia = await executeAgentTool(
      "stoicheia_control",
      { action: "set_source", source: "x" },
      context,
    );
    expect(blockedStoicheia.ok).toBe(false);
    expect(blockedStoicheia.message).toContain("Blocked by Plan mode");
  });

  it("auto-approves workspace edits in Auto edits mode but still asks for other changes", async () => {
    setConversationPermissionMode("conv-auto", "auto-edit");
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    fsMock.exists.mockResolvedValue(false);
    fsMock.mkdir.mockResolvedValue(undefined);
    fsMock.writeTextFile.mockResolvedValue(undefined);
    const context = { conversationId: "conv-auto" };

    const edit = await executeAgentTool(
      "propose_file_change",
      {
        path: "/workspace/project/auto.tex",
        content: "\\documentclass{article}",
      },
      context,
    );
    expect(edit.ok).toBe(true);
    expect(fsMock.writeTextFile).toHaveBeenCalledWith(
      "/workspace/project/auto.tex",
      "\\documentclass{article}",
    );
    expect(useAIApprovalStore.getState().pending).toBeNull();

    const commandPromise = executeAgentTool(
      "invoke_app_command",
      { command: "git_commit_cmd", args: { message: "auto edits still asks" } },
      context,
    );
    await vi.waitFor(() =>
      expect(
        useAIApprovalStore.getState().pendingByConversation["conv-auto"],
      ).toHaveLength(1),
    );
    const pending = useAIApprovalStore.getState().pending!;
    expect(pending.tool).toBe("invoke_app_command");
    expect(pending.conversationId).toBe("conv-auto");
    useAIApprovalStore.getState().reject(pending.id);
    const rejected = await commandPromise;
    expect(rejected.rejected).toBe(true);
  });

  it("runs all tools without approval in Full access mode", async () => {
    setConversationPermissionMode("conv-full", "full");
    useProjectStore.setState({ projectRoots: ["/workspace/project"] });
    fsMock.exists.mockResolvedValue(false);
    fsMock.mkdir.mockResolvedValue(undefined);
    fsMock.writeTextFile.mockResolvedValue(undefined);
    const context = { conversationId: "conv-full" };

    const edit = await executeAgentTool(
      "propose_file_change",
      {
        path: "/workspace/project/full.tex",
        content: "\\documentclass{article}",
      },
      context,
    );
    expect(edit.ok).toBe(true);
    expect(fsMock.writeTextFile).toHaveBeenCalled();
    expect(useAIApprovalStore.getState().pending).toBeNull();

    const command = await executeAgentTool(
      "invoke_app_command",
      { command: "git_commit_cmd", args: { message: "full access" } },
      context,
    );
    expect(command.ok).toBe(true);
    expect(useAIApprovalStore.getState().pending).toBeNull();
  });

  it("includes the active permission mode in the system prompt", async () => {
    const planPrompt = await buildAgentSystemPrompt({
      permissionMode: "plan",
    });
    expect(planPrompt).toContain("Plan (read-only)");
    const fullPrompt = await buildAgentSystemPrompt({
      permissionMode: "full",
    });
    expect(fullPrompt).toContain("Full access");
  });

  it("opens wizards with prefill data and returns insert guidance", async () => {
    const calls: Array<{ wizard?: string; prefill?: Record<string, unknown> }> = [];
    const unregister = registerAppCommands({
      "ai:open-wizard": (args) => {
        calls.push(args);
        return { view: `wizard-${args.wizard}` };
      },
    });
    try {
      const result = await executeAgentTool("open_wizard", {
        wizard: "graphicx",
        prefill: { filePath: "fig.png", width: "0.5", widthUnit: "\\textwidth" },
      });
      expect(result.ok).toBe(true);
      expect(result.message).toMatch(/press Insert/i);
      expect(calls).toEqual([
        {
          wizard: "graphicx",
          prefill: {
            filePath: "fig.png",
            width: "0.5",
            widthUnit: "\\textwidth",
          },
        },
      ]);
    } finally {
      unregister();
    }
  });
});
