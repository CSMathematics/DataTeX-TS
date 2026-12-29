/**
 * Desktop E2E smoke probe loaded only when VITE_AI_SMOKE_PROBE=1
 * (see src/main.tsx). Runs inside the real Tauri WebView with a throwaway
 * app-data copy and reports results to scripts/smoke-ai-desktop.mjs.
 */
import { invoke } from "@tauri-apps/api/core";
import { exists, readTextFile } from "@tauri-apps/plugin-fs";
import i18n from "../i18n";
import { useAIStore } from "../stores/aiStore";
import { executeAppCommand, hasAppCommand } from "../services/appCommandRegistry";
import { executeAgentTool } from "../services/ai/toolRegistry";

const ENDPOINT = "http://127.0.0.1:17832";
const DEFAULT_TIMEOUT = 60000;

type SmokeConfig = {
  smokeRoot?: string;
  timeoutMs?: number;
};

type StepResult = {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const waitFor = async <T>(
  find: () => T | null | undefined | false,
  timeoutMs: number,
  what: string,
): Promise<T> => {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = find();
    if (value) return value as T;
    if (performance.now() > deadline) {
      throw new Error(`timeout waiting for ${what}`);
    }
    await sleep(25);
  }
};

const setNativeValue = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  element.focus();
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
  let inputEvent: Event;
  try {
    inputEvent = new InputEvent("input", {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: "insertText",
      data: value,
    });
  } catch {
    inputEvent = new Event("input", { bubbles: true, cancelable: true, composed: true });
  }
  element.dispatchEvent(inputEvent);
  element.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
};

const postProbe = async (payload: unknown) => {
  try {
    await fetch(`${ENDPOINT}/probe`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Runner sees process exit anyway.
  }
};

export const runAiDesktopSmokeProbe = async (): Promise<void> => {
  const steps: StepResult[] = [];
  const marks: Array<{ name: string; at: number; data?: unknown }> = [];
  const mark = (name: string, data?: unknown) =>
    marks.push({ name, at: performance.now(), data });

  const step = async (name: string, fn: () => Promise<string | void>) => {
    const started = performance.now();
    try {
      const detail = await fn();
      steps.push({
        name,
        ok: true,
        ms: Math.round(performance.now() - started),
        ...(detail ? { detail } : {}),
      });
      mark(`step:${name}:ok`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      steps.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - started),
        detail: message,
      });
      mark(`step:${name}:fail`, { message });
      throw new Error(`${name}: ${message}`);
    }
  };

  let error: string | null = null;
  let config: SmokeConfig = {};
  try {
    const response = await fetch(`${ENDPOINT}/config`, { cache: "no-store" });
    if (!response.ok) throw new Error(`config HTTP ${response.status}`);
    config = (await response.json()) as SmokeConfig;
  } catch (configurationError) {
    await postProbe({
      ok: false,
      error: `config unavailable: ${String(configurationError)}`,
      steps,
      marks,
    });
    return;
  }
  const timeout = config.timeoutMs ?? DEFAULT_TIMEOUT;
  const smokeRoot = config.smokeRoot;
  if (!smokeRoot) {
    await postProbe({ ok: false, error: "missing smokeRoot", steps, marks });
    return;
  }

  try {
    await step("app-ready", async () => {
      await waitFor(
        () => hasAppCommand("ai:get-ui-state"),
        timeout,
        "App and AI app commands to register",
      );
      return "app commands registered";
    });

    await step("workspace-layout", async () => {
      const initial = await executeAgentTool("workspace_layout", { action: "get" });
      if (!initial.ok) throw new Error(initial.message);
      const applied = await executeAgentTool("workspace_layout", {
        action: "preset",
        preset: "bottom",
      });
      if (!applied.ok) throw new Error(applied.message);
      if ((applied.data as any)?.splitAxis !== "y") {
        throw new Error(`expected vertical preset, got ${JSON.stringify(applied.data)}`);
      }
      await waitFor(
        () => {
          try {
            const saved = JSON.parse(
              localStorage.getItem("datatex-workspace-v1:editor") ?? "null",
            );
            return saved?.current?.root?.axis === "y";
          } catch {
            return false;
          }
        },
        timeout,
        "workspace layout persistence",
      );
      const restored = await executeAgentTool("workspace_layout", {
        action: "preset",
        preset: "right",
      });
      if (!restored.ok) throw new Error(restored.message);
      if ((restored.data as any)?.splitAxis !== "x") {
        throw new Error(`expected horizontal preset, got ${JSON.stringify(restored.data)}`);
      }
      return "preset bottom persisted, restored right";
    });

    await step("wizard-prefill", async () => {
      const result = await executeAgentTool("open_wizard", {
        wizard: "graphicx",
        prefill: {
          filePath: "figures/e2e.png",
          width: "0.5",
          widthUnit: "\\textwidth",
        },
      });
      if (!result.ok) throw new Error(result.message);
      const input = await waitFor(
        () =>
          document.querySelector<HTMLInputElement>(
            'input[placeholder="path/to/image.png"]',
          ),
        timeout,
        "prefilled GraphicxWizard input",
      );
      if (input.value !== "figures/e2e.png") {
        throw new Error(`unexpected prefilled value '${input.value}'`);
      }
      await executeAppCommand("ai:open-view", { view: "editor" });
      return `input value=${input.value}`;
    });

    await step("chat-mock-roundtrip", async () => {
      const aiState = useAIStore.getState();
      useAIStore.setState({
        provider: "mock",
        providerConfigs: {
          ...aiState.providerConfigs,
          mock: { model: "" },
        },
        conversations: [],
        activeConversationId: null,
      });
      await executeAppCommand("ai:open-view", { view: "ai-assistant" });
      const placeholder = i18n.t("ai.inputPlaceholder");
      const textarea = await waitFor(
        () =>
          document.querySelector<HTMLTextAreaElement>(
            `textarea[placeholder="${CSS.escape(placeholder)}"]:not(.inputarea)`,
          ),
        timeout,
        "chat composer textarea",
      );
      const ping = "E2E smoke ping";
      setNativeValue(textarea, ping);
      await sleep(80);
      const sendLabel = i18n.t("ai.send");
      const sendButton = await waitFor(
        () =>
          document.querySelector<HTMLButtonElement>(
            `button[aria-label="${CSS.escape(sendLabel)}"]`,
          ) ?? document.querySelector<HTMLButtonElement>(
            'button[aria-label="Send"]',
          ),
        timeout,
        "chat send button",
      );
      if (sendButton.disabled) {
        throw new Error(
          `send button stayed disabled; textarea="${textarea.value}" html="${textarea.outerHTML.slice(0, 300)}"`,
        );
      }
      sendButton.click();
      try {
        await waitFor(
          () =>
            document.body.textContent?.includes(`Mock AI response: ${ping}`) ??
            false,
          Math.min(timeout, 12000),
          "mock AI response in chat",
        );
      } catch (chatError) {
        const state = useAIStore.getState();
        const lastMessages =
          state.conversations[0]?.messages
            .slice(-3)
            .map((message) => `${message.role}:${message.content}`)
            .join(" | ") ?? "";
        throw new Error(
          `${String(chatError)}; conversations=${state.conversations.length}; last=${lastMessages}; body=${(document.body.textContent ?? "").slice(-800)}`,
        );
      }
      if (!useAIStore.getState().conversations.length) {
        throw new Error("conversation was not created");
      }
      return "backend agent loop produced Mock AI response";
    });

    await step("chat-history-and-model-picker", async () => {
      const state = useAIStore.getState();
      const models = Array.from({ length: 300 }, (_, i) => ({ id: `smoke-model-${i}` }));
      const now = Date.now();
      useAIStore.setState({
        providerConfigs: { openrouter: { model: models[0].id } },
        keyStatus: { openrouter: true },
        providerModels: { openrouter: { fetchedAt: now, models } },
        activeConversationId: "smoke-log",
        conversations: [{
          id: "smoke-log", title: "Test", createdAt: now, updatedAt: now,
          messages: Array.from({ length: 60 }, (_, i) => ({
            role: "user", content: `History message ${i}`,
          })),
        }],
      });
      const latest = await waitFor(
        () => Array.from(document.querySelectorAll<HTMLElement>('[data-role="user"]'))
          .find(el => el.textContent?.includes("History message 59")),
        timeout, "latest chat message",
      );
      const viewport = latest.closest<HTMLElement>(".mantine-ScrollArea-viewport");
      if (!viewport) throw new Error("Missing transcript viewport");
      await waitFor(() => viewport.scrollTop > 0, timeout, "initial chat scroll");
      const count = viewport.querySelectorAll("[data-role]").length;
      if (count > 20) throw new Error(`Mounted ${count} messages`);
      viewport.scrollTop = 0;
      await waitFor(() => viewport.scrollTop > 0 && viewport.querySelectorAll("[data-role]").length > count,
        timeout, "earlier messages with restored scroll");
      const label = i18n.t("ai.picker.openModels", { model: "" }).trim();
      const trigger = document.querySelector<HTMLButtonElement>(`button[aria-label^="${CSS.escape(label)}"]`);
      if (!trigger) throw new Error("Missing model picker");
      trigger.click();
      const list = await waitFor(
        () => Array.from(document.querySelectorAll<HTMLElement>('[role="list"]'))
          .find(el => el.textContent?.includes("smoke-model-0")),
        timeout, "model picker list",
      );
      const mounted = list.querySelectorAll('[role="listitem"]').length;
      if (mounted > 25) throw new Error(`Mounted ${mounted} picker rows`);
      list.scrollTop = list.scrollHeight;
      await waitFor(() => list.textContent?.includes("smoke-model-299"), timeout, "last model");
      trigger.click();
      await waitFor(() => !list.isConnected, timeout, "picker close transition");
      useAIStore.setState(state);
      return `Mounted ${count} messages and ${mounted} picker rows; reached last model`;
    });

    await step("approval-approve-file-write", async () => {
      await invoke("create_collection_cmd", {
        name: "smoke-e2e",
        path: smokeRoot,
      });
      const target = `${smokeRoot.replace(/\\/g, "/")}/approved.tex`;
      const content =
        "\\documentclass{article}\n\\begin{document}\nSmoke E2E approved.\n\\end{document}\n";
      const pending = executeAgentTool("propose_file_change", {
        path: target,
        content,
        summary: "Desktop E2E smoke write",
      });
      const card = await waitFor(
        () => document.querySelector<HTMLElement>("[data-approval-id]"),
        timeout,
        "inline approval card",
      );
      const cardText = card.textContent ?? "";
      if (!/approve/i.test(cardText) && !/έγκριση/i.test(cardText)) {
        throw new Error("approval card did not show approve action");
      }
      const approveTexts = [
        i18n.t("ai.approval.approve"),
        "Approve",
        "Έγκριση",
      ];
      const clicked = await waitFor(
        () => {
          const buttons = Array.from(
            card.querySelectorAll<HTMLButtonElement>("button"),
          );
          const button = buttons.find((candidate) => {
            const text = (candidate.textContent ?? "").trim();
            return approveTexts.some((label) => label && text === label);
          });
          if (!button) return false;
          button.click();
          return true;
        },
        timeout,
        "approve button in inline approval card",
      );
      void clicked;
      const result = await pending;
      if (!result.ok) throw new Error(result.message);
      if (!(await exists(target))) throw new Error("approved file was not created");
      const written = await readTextFile(target);
      if (written !== content) throw new Error("approved file content mismatch");
      return "inline approval wrote approved.tex";
    });

    await step("approval-reject-no-write", async () => {
      const target = `${smokeRoot.replace(/\\/g, "/")}/rejected.tex`;
      const pending = executeAgentTool("propose_file_change", {
        path: target,
        content: "should not be written",
        summary: "Desktop E2E smoke rejection",
      });
      await waitFor(
        () => document.querySelector<HTMLElement>("[data-approval-id]"),
        timeout,
        "inline approval card for rejection",
      );
      const rejectTexts = [i18n.t("ai.approval.reject"), "Reject", "Απόρριψη"];
      await waitFor(
        () => {
          const card = document.querySelector<HTMLElement>("[data-approval-id]");
          if (!card) return false;
          const button = Array.from(
            card.querySelectorAll<HTMLButtonElement>("button"),
          ).find((candidate) => {
            const text = (candidate.textContent ?? "").trim();
            return rejectTexts.some((label) => label && text === label);
          });
          if (!button) return false;
          button.click();
          return true;
        },
        timeout,
        "reject button in inline approval card",
      );
      const result = await pending;
      if (!result.rejected) throw new Error("expected rejected tool result");
      if (await exists(target)) throw new Error("rejected file was created");
      return "inline reject prevented write";
    });

    mark("probe:completed");
    await postProbe({
      ok: true,
      steps,
      marks,
      timeOriginEpoch: performance.timeOrigin,
    });
  } catch (probeError) {
    error = probeError instanceof Error ? probeError.message : String(probeError);
    await postProbe({
      ok: false,
      error,
      steps,
      marks,
      timeOriginEpoch: performance.timeOrigin,
    });
  }
};
