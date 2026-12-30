import React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";

const invokeMock = vi.hoisted(() => vi.fn());
const readTextFileMock = vi.hoisted(() => vi.fn());
const chatMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: readTextFileMock,
  exists: vi.fn(),
  mkdir: vi.fn(),
  writeTextFile: vi.fn(),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("../../services/aiService", () => ({
  currentProvider: { chat: chatMock },
  getCurrentAgentRunId: () => null,
  stopCurrentAgentRun: vi.fn().mockResolvedValue(undefined),
}));

import { ChatPanel } from "./ChatPanel";
import {
  createDefaultProviderConfigs,
  useAIStore,
  type Message,
} from "../../stores/aiStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useProjectStore } from "../../stores/projectStore";
import { resetAIAssetsStoreForTests } from "../../stores/aiAssetsStore";
import { useAIApprovalStore } from "../../stores/aiApprovalStore";

const resources = [
  {
    id: "res-1",
    path: "/db/Documents/algebra-notes.tex",
    kind: "document",
    collection: "Documents",
    title: "Algebra Notes",
  },
];

const assetFiles = [
  {
    path: "/project/.agents/skills/table-builder/SKILL.md",
    scope: "project",
    sourceRoot: "/project",
    kind: "skill",
    raw: "---\ndescription: Build LaTeX tables\n---\nBuild tables carefully.",
  },
];

function renderWithProviders(ui: React.ReactElement) {
  return render(<MantineProvider env="test">{ui}</MantineProvider>);
}

Object.defineProperty(Element.prototype, "scrollTo", {
  value: vi.fn(),
  writable: true,
  configurable: true,
});

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  invokeMock.mockReset();
  readTextFileMock.mockReset();
  chatMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_resources_by_collections_cmd") {
      return Promise.resolve(resources);
    }
    if (command === "search_database_files") {
      return Promise.resolve({ matches: [] });
    }
    if (command === "list_ai_asset_files_cmd") {
      return Promise.resolve({
        files: assetFiles,
        globalRoot: "/home/user/.config/datatex",
        projectRoots: ["/project"],
      });
    }
    return Promise.resolve(null);
  });
  readTextFileMock.mockResolvedValue("\\documentclass{article}\n\\begin{document}Hi\\end{document}");
  chatMock.mockResolvedValue("Assistant reply");
  resetAIAssetsStoreForTests();
  useDatabaseStore.setState({
    collections: [{ name: "Documents", kind: "document", path: "/db/Documents" }],
  });
  useProjectStore.setState({
    rootPath: "/project",
    projectRoots: ["/project"],
    projectData: [],
    loadingFiles: false,
  });
  useAIStore.setState({
    conversations: [],
    activeConversationId: null,
    agents: [],
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    keyStatus: {},
    sessionKeys: {},
    keychainAvailable: null,
    legacySecrets: null,
    generation: { effort: "auto", showReasoning: true },
    modelOverrides: {},
    usageDaily: {},
    compaction: { enabled: true, thresholdPercent: 80, keepRecentMessages: 6 },
    providerModels: {},
    recentModels: [],
    favoriteModels: [],
  });
});

afterEach(() => {
  cleanup();
  resetAIAssetsStoreForTests();
  useAIApprovalStore.getState().cancelAll();
  useAIApprovalStore.getState().clearResolved();
});

describe("ChatPanel context attachments", () => {
  it("sends @ file contents to the model and stores them on the message", async () => {
    let capturedHistory: Message[] = [];
    chatMock.mockImplementation(async (history: Message[]) => {
      capturedHistory = history;
      return "Useful answer";
    });

    renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);
    expect(screen.getByRole("button", { name: /effort: auto/i })).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.change(textarea, { target: { value: "@alg" } });
    expect(await screen.findByText("Algebra Notes")).toBeInTheDocument();
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() =>
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
    );
    await waitFor(() => {
      expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
    });

    fireEvent.change(textarea, { target: { value: "Explain this" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => expect(chatMock).toHaveBeenCalledTimes(1));
    const lastMessage = capturedHistory[capturedHistory.length - 1];
    expect(lastMessage.content).toContain("[Attached database files]");
    expect(lastMessage.content).toContain("\\documentclass{article}");
    expect(lastMessage.content).toContain("Explain this");

    const conversation = useAIStore.getState().conversations[0];
    const userMessage = conversation.messages.find(
      (message) => message.role === "user",
    );
    expect(userMessage?.content).toBe("Explain this");
    expect(userMessage?.attachments).toEqual([
      expect.objectContaining({
        kind: "resource",
        resourceId: "res-1",
        title: "Algebra Notes",
      }),
    ]);
    expect(await screen.findByText("Algebra Notes")).toBeInTheDocument();
  });

  it("expands /skill input and sends the skill body with the remaining text", async () => {
    let capturedHistory: Message[] = [];
    chatMock.mockImplementation(async (history: Message[]) => {
      capturedHistory = history;
      return "Skill applied";
    });

    renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.change(textarea, {
      target: { value: "/table-builder make a grade table" },
    });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => expect(chatMock).toHaveBeenCalledTimes(1));
    const lastMessage = capturedHistory[capturedHistory.length - 1];
    expect(lastMessage.content).toContain("[Loaded skills]");
    expect(lastMessage.content).toContain("Build tables carefully.");
    expect(lastMessage.content).toContain("make a grade table");

    const conversation = useAIStore.getState().conversations[0];
    const userMessage = conversation.messages.find(
      (message) => message.role === "user",
    );
    expect(userMessage?.content).toBe("make a grade table");
    expect(userMessage?.attachments?.[0]).toMatchObject({
      kind: "skill",
      id: "table-builder",
    });
  });

  it("renders pending tool approvals inline in the conversation and resolves them", async () => {
    useAIStore.setState({
      conversations: [
        {
          id: "conv-ui",
          title: "Approvals",
          messages: [{ role: "user", content: "Edit the file" }],
          permissionMode: "ask",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      activeConversationId: "conv-ui",
    });
    renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);

    const pending = useAIApprovalStore.getState().requestApproval({
      tool: "propose_file_change",
      title: "Approve file edit",
      summary: "Edit notes.tex",
      conversationId: "conv-ui",
    });

    expect(await screen.findByText("Approve file edit")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^approve$/i }));
    await expect(pending).resolves.toBe(true);
    expect(
      await screen.findByText("Approved: Approve file edit"),
    ).toBeInTheDocument();
  });

  it("changes the conversation permission mode from the composer picker", async () => {
    useAIStore.setState({
      conversations: [
        {
          id: "conv-mode",
          title: "Mode",
          messages: [{ role: "user", content: "Plan this" }],
          permissionMode: "ask",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      activeConversationId: "conv-mode",
    });
    renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: /permissions: ask/i }),
    );
    const listbox = await screen.findByRole("listbox", {
      name: /permissions/i,
    });
    fireEvent.click(listbox.querySelector('[data-mode="plan"]')!);

    expect(
      useAIStore
        .getState()
        .conversations.find((c) => c.id === "conv-mode")?.permissionMode,
    ).toBe("plan");
    expect(
      await screen.findByText(/plan mode is read-only/i),
    ).toBeInTheDocument();
  });

  it("shows Continue with saved progress after remount and resumes from checkpoint", async () => {
    useAIStore.setState({
      conversations: [
        {
          id: "conv-resume",
          title: "Resume",
          messages: [
            { role: "user", content: "Build the table" },
            { role: "assistant", content: "HTTP 503: down", isError: true },
          ],
          createdAt: 1,
          updatedAt: 1,
          run: {
            status: "failed",
            toolTrace: [{ callId: "c1", name: "read_file", status: "success" }],
            thoughts: [{ kind: "tool", text: "read_file: success" }],
            error: "HTTP 503: down",
            startedAt: 1,
            updatedAt: 1,
          },
        },
      ],
      activeConversationId: "conv-resume",
    });
    const firstRender = renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);
    expect(
      await screen.findByRole("button", { name: /^continue$/i }),
    ).toBeInTheDocument();
    firstRender.unmount();

    renderWithProviders(<ChatPanel onInsertCode={vi.fn()} />);
    const continueButton = await screen.findByRole("button", {
      name: /^continue$/i,
    });
    chatMock.mockResolvedValueOnce("Continued answer");
    fireEvent.click(continueButton);

    await waitFor(() => expect(chatMock).toHaveBeenCalledTimes(1));
    expect(chatMock.mock.calls[0][1]).toMatchObject({
      conversationId: "conv-resume",
      resume: true,
    });
    await waitFor(() => {
      const conv = useAIStore
        .getState()
        .conversations.find((c) => c.id === "conv-resume");
      expect(conv?.messages[conv.messages.length - 1]?.content).toBe(
        "Continued answer",
      );
      expect(conv?.run).toBeUndefined();
    });
  });
});
