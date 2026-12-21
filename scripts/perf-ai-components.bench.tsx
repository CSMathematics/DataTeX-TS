import React, { Profiler } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as core from "@tauri-apps/api/core";
import * as events from "@tauri-apps/api/event";
import { initializeProviderKeys } from "../src/services/providerService";
import { aiProxy } from "../src/services/aiService";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../src/i18n";
import { createDefaultProviderConfigs, useAIStore, type Message } from "../src/stores/aiStore";
import { ChatPanel } from "../src/components/ai/ChatPanel";
import { ConversationList } from "../src/components/ai/ConversationList";
import { AISidebar } from "../src/components/ai/AISidebar";

vi.mock("@tauri-apps/api/core", { spy: true });
vi.mock("@tauri-apps/api/event", { spy: true });

if (typeof Element !== "undefined" && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = function () {} as any;
}

function renderWithProviders(ui: React.ReactElement) {
  return render(<MantineProvider env="test">{ui}</MantineProvider>);
}

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const mdBody = (i: number) => `Here is an explanation number ${i}.

Some **bold text** and *italic* with inline math $\\frac{a_${i}}{b}$ and a list:

- first item with \`inline_code(${i})\`
- second item referencing https://example.com/${i}
- third item with more words to simulate a realistic assistant answer about LaTeX and databases.

\`\`\`latex
\\begin{align}
  E &= mc^2 \\\\
  F &= ma \\\\
  \\int_0^1 x^${i} dx &= \\frac{1}{${i + 1}}
\\end{align}
\`\`\`

And a closing paragraph with Greek: η γρήγορη καφέ αλεπού πηδά πάνω από τον τεμπέλη σκύλο.`;

function seedConversation(messagePairs: number) {
  const messages: Message[] = [];
  for (let i = 0; i < messagePairs; i++) {
    messages.push({
      role: "user",
      content: `Question ${i}: how do I solve this integral and why does my LaTeX fail?`,
      createdAt: 1_700_000_000_000 + i * 1000,
    });
    messages.push({
      role: "assistant",
      content: mdBody(i),
      createdAt: 1_700_000_000_500 + i * 1000,
      model: "gpt-4o",
      providerId: "openai",
      modelId: "gpt-4o",
      usage: {
        promptTokens: 1200,
        completionTokens: 600,
        totalTokens: 1800,
        latencyMs: 1400,
      },
    });
  }
  const convs = [
    {
      id: "active",
      title: "Perf conversation",
      messages,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    },
  ];
  useAIStore.setState({
    provider: "openai",
    providerConfigs: {
      ...createDefaultProviderConfigs(),
      openai: { model: "gpt-4o" },
    },
    keyStatus: { openai: true },
    conversations: convs,
    activeConversationId: "active",
    generation: { effort: "auto", showReasoning: true },
    modelOverrides: {},
    usageDaily: {},
    compaction: { enabled: true, thresholdPercent: 80, keepRecentMessages: 6 },
    providerModels: {},
    recentModels: [],
    favoriteModels: [],
  });
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sorted.length === 0) {
    return { n: 0, total: 0, mean: 0, median: 0, p95: 0, max: 0 };
  }
  return {
    n: sorted.length,
    total: +sum.toFixed(1),
    mean: +(sum / sorted.length).toFixed(2),
    median: +sorted[Math.floor(sorted.length / 2)].toFixed(2),
    p95: +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
  };
}

describe("AI components benchmark", () => {
  it("sidebar open with 60 messages", () => {
    seedConversation(30);
    const start = performance.now();
    renderWithProviders(<AISidebar onInsertCode={() => {}} onClose={() => {}} />);
    console.log("OPEN_BENCH", JSON.stringify({
      ms: +(performance.now() - start).toFixed(1),
      messages: document.querySelectorAll("[data-role]").length,
    }));
    expect(document.body.textContent).toContain("explanation number 29");
  });

  it("provider key discovery with persisted history", async () => {
    seedConversation(300);
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const ipc = vi.mocked(core.invoke).mockImplementation(async (command, args: any) =>
      command === "has_provider_key" ? false :
        Object.fromEntries(args.providerIds.map((id: string) => [id, false])),
    );
    const writes = vi.spyOn(Storage.prototype, "setItem");
    const times = [];
    for (let i = 0; i < 10; i++) {
      useAIStore.setState({ keyStatus: {}, keychainAvailable: null });
      ipc.mockClear();
      writes.mockClear();
      const start = performance.now();
      await initializeProviderKeys();
      times.push(performance.now() - start);
      expect(useAIStore.getState().keyStatus.openai).toBe(false);
    }
    console.log("KEYS_BENCH", JSON.stringify({
      ipc: ipc.mock.calls.length, writes: writes.mock.calls.length, ms: stats(times),
    }));
  });

  it("agent start with simulated 2 ms event registration", async () => {
    seedConversation(0);
    const times = [];
    let finish: (event: any) => void;
    vi.mocked(events.listen).mockImplementation(async (name, handler) => {
      await new Promise(resolve => setTimeout(resolve, 2));
      if (name === "agent-finished") finish = handler;
      return () => {};
    });
    vi.mocked(core.invoke).mockImplementation(async (command, args: any) => {
      if (command === "start_agent_cmd") finish({ payload: { runId: args.runId } });
    });
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      await aiProxy.chat([{ role: "user", content: "ping" }], () => {});
      times.push(performance.now() - start);
    }
    console.log("AGENT_BENCH", JSON.stringify(stats(times)));
  });

  it("chat typing with 60 messages", () => {
    seedConversation(30);
    const commits: { duration: number; phase: string }[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      commits.push({ duration: actualDuration, phase });
    };
    const t0 = performance.now();
    renderWithProviders(
      <Profiler id="chat" onRender={onRender}>
        <ChatPanel onInsertCode={() => {}} />
      </Profiler>,
    );
    const mountMs = performance.now() - t0;
    const mountCommits = commits.length;
    const mountDuration = commits.reduce((a, c) => a + c.duration, 0);

    commits.length = 0;
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      fireEvent.change(textarea, { target: { value: "warmup".slice(0, i + 1) } });
    }
    fireEvent.change(textarea, { target: { value: "" } });
    commits.length = 0;
    const chars = "The quick brown fox jumps over the lazy dog. ".repeat(3);
    const t1 = performance.now();
    for (let i = 0; i < 40; i++) {
      fireEvent.change(textarea, { target: { value: chars.slice(0, i + 1) } });
    }
    const typingMs = performance.now() - t1;
    const typingDurations = commits.filter((c) => c.phase === "update").map((c) => c.duration);
    console.log("CHAT_BENCH", JSON.stringify({
      mountMs: +mountMs.toFixed(1),
      mountCommits,
      mountDuration: +mountDuration.toFixed(1),
      mountMessageCount: document.querySelectorAll('[data-role]').length,
      typingMs: +typingMs.toFixed(1),
      typingCommits: typingDurations.length,
      typingActual: stats(typingDurations),
    }));
    expect(typingDurations.length).toBeGreaterThan(0);
  }, 60000);

  it("chat typing with 0 messages", () => {
    seedConversation(0);
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="chat-empty" onRender={onRender}>
        <ChatPanel onInsertCode={() => {}} />
      </Profiler>,
    );
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    for (let i = 0; i < 5; i++) {
      fireEvent.change(textarea, { target: { value: "warmup".slice(0, i + 1) } });
    }
    fireEvent.change(textarea, { target: { value: "" } });
    commits.length = 0;
    const chars = "The quick brown fox jumps over the lazy dog. ".repeat(3);
    const t1 = performance.now();
    for (let i = 0; i < 40; i++) {
      fireEvent.change(textarea, { target: { value: chars.slice(0, i + 1) } });
    }
    const typingMs = performance.now() - t1;
    console.log("CHAT_EMPTY_BENCH", JSON.stringify({
      typingMs: +typingMs.toFixed(1),
      typingCommits: commits.length,
      typingActual: stats(commits),
    }));
    expect(commits.length).toBeGreaterThan(0);
  }, 60000);

  it("conversation list with 300 conversations", () => {
    const conversations = Array.from({ length: 300 }, (_, i) => ({
      id: `c${i}`,
      title: `Conversation number ${i} about topic ${i % 17}`,
      messages: Array.from({ length: (i % 5) + 1 }, () => ({
        role: "user" as const,
        content: "hi",
      })),
      createdAt: Date.now() - i * 60_000,
      updatedAt: Date.now() - i * 60_000,
    }));
    useAIStore.setState({ conversations, activeConversationId: "c0" });
    const commits: number[] = [];
    const mountCommits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "mount") mountCommits.push(actualDuration);
      if (phase === "update") commits.push(actualDuration);
    };
    const t0 = performance.now();
    renderWithProviders(
      <Profiler id="list" onRender={onRender}>
        <ConversationList />
      </Profiler>,
    );
    const mountMs = performance.now() - t0;
    const mountItems = document.querySelectorAll('[role="listitem"]').length;
    const input = document.querySelector("input") as HTMLInputElement;

    commits.length = 0;
    const tFilter = performance.now();
    fireEvent.change(input, { target: { value: "topic 3" } });
    const filterMs = performance.now() - tFilter;
    const filterItems = document.querySelectorAll('[role="listitem"]').length;
    const filterCommit = stats(commits);

    commits.length = 0;
    const tClear = performance.now();
    fireEvent.change(input, { target: { value: "" } });
    const clearMs = performance.now() - tClear;
    const clearItems = document.querySelectorAll('[role="listitem"]').length;
    const clearCommit = stats(commits);

    commits.length = 0;
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) {
      fireEvent.change(input, { target: { value: i % 2 === 0 ? "topic 3" : "" } });
    }
    const searchMs = performance.now() - t1;
    console.log("LIST_BENCH", JSON.stringify({
      mountMs: +mountMs.toFixed(1),
      mountCommit: stats(mountCommits),
      mountItems,
      filterMs: +filterMs.toFixed(1),
      filterItems,
      filterCommit,
      clearMs: +clearMs.toFixed(1),
      clearItems,
      clearCommit,
      searchMs: +searchMs.toFixed(1),
      updateCommits: stats(commits),
    }));
    expect(commits.length).toBeGreaterThan(0);
  }, 60000);

  it("conversation list incremental typing", () => {
    const conversations = Array.from({ length: 300 }, (_, i) => ({
      id: `c${i}`,
      title: `Conversation number ${i} about topic ${i % 17}`,
      messages: Array.from({ length: (i % 5) + 1 }, () => ({
        role: "user" as const,
        content: "hi",
      })),
      createdAt: Date.now() - i * 60_000,
      updatedAt: Date.now() - i * 60_000,
    }));
    useAIStore.setState({ conversations, activeConversationId: "c0" });
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="list-inc" onRender={onRender}>
        <ConversationList />
      </Profiler>,
    );
    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "warm" } });
    fireEvent.change(input, { target: { value: "" } });
    commits.length = 0;
    const query = "conversation number 2";
    const t1 = performance.now();
    for (let i = 1; i <= query.length; i++) {
      fireEvent.change(input, { target: { value: query.slice(0, i) } });
    }
    fireEvent.change(input, { target: { value: "" } });
    const ms = performance.now() - t1;
    console.log("LIST_INC_BENCH", JSON.stringify({
      ms: +ms.toFixed(1),
      commits: stats(commits),
    }));
    expect(commits.length).toBeGreaterThan(0);
  }, 60000);

  it("chat ignores unrelated usage store updates", () => {
    seedConversation(30);
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="chat-store" onRender={onRender}>
        <ChatPanel onInsertCode={() => {}} />
      </Profiler>,
    );
    for (let i = 0; i < 10; i++) {
      act(() => {
        useAIStore.setState({
          usageDaily: {
            "2026-12-18::openai::gpt-4o": {
              requests: i,
              promptTokens: 1,
              completionTokens: 1,
              reasoningTokens: 0,
              cachedTokens: 0,
              totalTokens: 2,
              costUsd: 0,
              totalLatencyMs: 1,
            },
          },
        });
      });
    }
    console.log("CHAT_STORE_BENCH", JSON.stringify({
      updateCommits: stats(commits),
    }));
    expect(commits.length).toBe(0);
  }, 60000);

  it("chat typing with 300 cached models (picker closed)", () => {
    seedConversation(30);
    const models = Array.from({ length: 300 }, (_, i) => ({
      id: `vendor/model-${i}-${i % 7 === 0 ? "free" : "pro"}`,
      name: `Vendor: Model ${i} ${i % 7 === 0 ? "(free)" : "Pro"}`,
      contextWindow: 128_000,
    }));
    useAIStore.setState({
      provider: "openrouter",
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        openrouter: { model: "vendor/model-0-free" },
      },
      keyStatus: { openrouter: true },
      providerModels: {
        openrouter: { fetchedAt: Date.now(), models },
      },
    });
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="chat-models" onRender={onRender}>
        <ChatPanel onInsertCode={() => {}} />
      </Profiler>,
    );
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    for (let i = 0; i < 5; i++) {
      fireEvent.change(textarea, { target: { value: "warmup".slice(0, i + 1) } });
    }
    fireEvent.change(textarea, { target: { value: "" } });
    commits.length = 0;
    const chars = "The quick brown fox jumps over the lazy dog. ".repeat(3);
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) {
      fireEvent.change(textarea, { target: { value: chars.slice(0, i + 1) } });
    }
    const ms = performance.now() - t1;
    console.log("CHAT_MODELS_BENCH", JSON.stringify({
      ms: +ms.toFixed(1),
      commits: stats(commits),
    }));
    expect(commits.length).toBeGreaterThan(0);
  }, 60000);

  it("composer model picker with 300 models", async () => {
    seedConversation(5);
    const models = Array.from({ length: 300 }, (_, i) => ({
      id: `vendor/model-${i}-${i % 7 === 0 ? "free" : "pro"}`,
      name: `Vendor: Model ${i} ${i % 7 === 0 ? "(free)" : "Pro"}`,
      contextWindow: 128_000,
    }));
    useAIStore.setState({
      provider: "openrouter",
      providerConfigs: {
        openrouter: { model: "vendor/model-0-free" },
      },
      keyStatus: { openrouter: true },
      providerModels: {
        openrouter: { fetchedAt: Date.now(), models },
      },
    });
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="picker" onRender={onRender}>
        <ChatPanel onInsertCode={() => {}} />
      </Profiler>,
    );
    const trigger = document.querySelector(
      `button[aria-label^="Model and controls"]`,
    ) as HTMLButtonElement;
    const openStart = performance.now();
    fireEvent.click(trigger);
    const openMs = performance.now() - openStart;
    const mounted = document.querySelectorAll('button[aria-pressed]').length;
    const search = document.querySelector(
      `input[placeholder^="Search models"]`,
    ) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "z" } });
    const clearStart = performance.now();
    fireEvent.change(search, { target: { value: "" } });
    const clearMs = performance.now() - clearStart;
    commits.length = 0;
    const t1 = performance.now();
    const query = "model 12";
    for (let i = 1; i <= query.length; i++) {
      fireEvent.change(search, { target: { value: query.slice(0, i) } });
    }
    const ms = performance.now() - t1;
    console.log("PICKER_BENCH", JSON.stringify({
      openMs: +openMs.toFixed(1), mounted, clearMs: +clearMs.toFixed(1),
      ms: +ms.toFixed(1),
      commits: stats(commits),
    }));
    expect(search).toBeTruthy();
    await act(async () => {});
  }, 60000);

  it("sidebar ignores unrelated usage store updates", () => {
    seedConversation(30);
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="sidebar" onRender={onRender}>
        <AISidebar onInsertCode={() => {}} onClose={() => {}} />
      </Profiler>,
    );
    for (let i = 0; i < 10; i++) {
      act(() => {
        useAIStore.setState({ usageDaily: { [`2026-12-18::openai::gpt-4o`]: {
          requests: i, promptTokens: 1, completionTokens: 1, reasoningTokens: 0,
          cachedTokens: 0, totalTokens: 2, costUsd: 0, totalLatencyMs: 1,
        } } });
      });
    }
    console.log("SIDEBAR_BENCH", JSON.stringify({ updateCommits: stats(commits) }));
    expect(commits.length).toBe(0);
  }, 60000);

  it("sidebar agent switch", () => {
    seedConversation(30);
    const commits: number[] = [];
    const onRender = (_id: string, phase: string, actualDuration: number) => {
      if (phase === "update") commits.push(actualDuration);
    };
    renderWithProviders(
      <Profiler id="sidebar-agent" onRender={onRender}>
        <AISidebar onInsertCode={() => {}} onClose={() => {}} />
      </Profiler>,
    );
    act(() => {
      useAIStore.getState().setActiveAgent("latex_expert");
    });
    commits.length = 0;
    for (let i = 0; i < 10; i++) {
      act(() => {
        useAIStore.getState().setActiveAgent(i % 2 === 0 ? null : "latex_expert");
      });
    }
    console.log("SIDEBAR_AGENT_BENCH", JSON.stringify({
      updateCommits: stats(commits),
    }));
    expect(commits.length).toBeGreaterThan(0);
  }, 60000);
});
