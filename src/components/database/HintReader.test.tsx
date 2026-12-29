import { MantineProvider } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Resource } from "../../stores/databaseStore";
import type { HintSource } from "../../features/creator/hints";
import { HintReader } from "./HintReader";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("react-markdown", () => ({
  default: ({ children }: { children: string }) => <div>{children}</div>,
}));
vi.mock("remark-math", () => ({ default: () => undefined }));
vi.mock("rehype-katex", () => ({ default: () => undefined }));
vi.mock("katex/dist/katex.min.css", () => ({}));

const resource: Resource = { id: "q", kind: "file", collection: "math", path: "α.tex" };
const fingerprint = "a".repeat(64);
const changed = "b".repeat(64);
const ipc = vi.mocked(invoke);
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("reveals hints progressively in Reading and saves manual edits", async () => {
  let source: HintSource = { fingerprint, body: "Q", library: { revision: 1, fingerprint, levels: ["Idea hint", "Tool hint", "Step hint"] } };
  const saved: unknown[] = [];
  ipc.mockImplementation(async (command, args) => {
    if (command === "hint_source_cmd") return source;
    if (command === "save_exercise_hints_cmd") {
      saved.push(args);
      const values = (args as { levels: string[] }).levels;
      source = { ...source, library: { revision: 2, fingerprint, levels: values } };
      return null;
    }
    throw Error(String(command));
  });
  render(<MantineProvider env="test"><HintReader scope="db" resource={resource}/></MantineProvider>);
  expect(ipc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "hints.reading" }));
  const reveal = await screen.findByRole("button", { name: "hints.reveal" });
  expect(screen.queryByText("Idea hint")).toBeNull();
  expect(screen.queryByText("Tool hint")).toBeNull();
  fireEvent.click(reveal);
  expect(await screen.findByText("Idea hint")).toBeInTheDocument();
  expect(screen.queryByText("Tool hint")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "hints.reveal" }));
  fireEvent.click(screen.getByRole("button", { name: "hints.reveal" }));
  expect(await screen.findByText("Step hint")).toBeInTheDocument();
  fireEvent.click(screen.getByText("hints.hide"));
  expect(screen.queryByText("Step hint")).toBeNull();

  fireEvent.click(screen.getByText("hints.edit"));
  const title = screen.getByLabelText("hints.idea");
  const tool = screen.getByLabelText("hints.tool");
  const step = screen.getByLabelText("hints.step");
  expect(title).toHaveValue("Idea hint");
  fireEvent.change(title, { target: { value: "Edited idea" } });
  fireEvent.change(tool, { target: { value: "Edited tool" } });
  fireEvent.change(step, { target: { value: "" } });
  fireEvent.click(screen.getByText("hints.save"));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toEqual({ scope: "db", resourceId: "q", fingerprint, levels: ["Edited idea", "Edited tool"], expected: 1 });
  expect(await screen.findByRole("button", { name: "hints.reveal" })).toBeInTheDocument();
  expect(screen.getByText("hints.edit")).toBeInTheDocument();
});

it("hides stale library hints until reviewed and keeps explicit source language intact", async () => {
  let source: HintSource = { fingerprint: changed, body: "New question", library: { revision: 4, fingerprint, levels: ["Old idea"] } };
  const saved: unknown[] = [];
  ipc.mockImplementation(async (command, args) => {
    if (command === "hint_source_cmd") return source;
    if (command === "save_exercise_hints_cmd") {
      saved.push(args);
      source = { ...source, library: { revision: 5, fingerprint: changed, levels: ["New idea"] } };
      return null;
    }
    throw Error(String(command));
  });
  render(<MantineProvider env="test"><HintReader scope="db" resource={resource}/></MantineProvider>);
  fireEvent.click(screen.getByRole("button", { name: "hints.reading" }));
  await screen.findByText("hints.readingStale");
  expect(screen.queryByText("Old idea")).toBeNull();
  fireEvent.click(screen.getByText("hints.edit"));
  fireEvent.change(screen.getByLabelText("hints.idea"), { target: { value: "New idea" } });
  fireEvent.click(screen.getByText("hints.save"));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toEqual({ scope: "db", resourceId: "q", fingerprint: changed, levels: ["New idea"], expected: 4 });
  await waitFor(() => expect(screen.queryByText("hints.readingStale")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "hints.reveal" }));
  expect(await screen.findByText("New idea")).toBeInTheDocument();
});

it("removes saved hints and reports conflicts without discarding input", async () => {
  let source: HintSource = { fingerprint, body: "Q", library: { revision: 2, fingerprint, levels: ["Idea"] } };
  ipc.mockImplementation(async (command, args) => {
    if (command === "hint_source_cmd") return source;
    if (command === "save_exercise_hints_cmd") {
      const values = (args as { levels: string[] }).levels;
      if (values.length) throw "hint_conflict";
      source = { ...source, library: { revision: 3, fingerprint, levels: [] } };
      return null;
    }
    throw Error(String(command));
  });
  render(<MantineProvider env="test"><HintReader scope="db" resource={resource}/></MantineProvider>);
  fireEvent.click(screen.getByRole("button", { name: "hints.reading" }));
  fireEvent.click(await screen.findByText("hints.edit"));
  fireEvent.change(screen.getByLabelText("hints.idea"), { target: { value: "Keep this" } });
  fireEvent.click(screen.getByText("hints.save"));
  expect(await screen.findByText("hints.conflict")).toBeInTheDocument();
  expect(screen.getByLabelText("hints.idea")).toHaveValue("Keep this");
  fireEvent.click(screen.getByText("hints.remove"));
  await waitFor(() => expect(screen.getByText("hints.none")).toBeInTheDocument());
  expect(screen.getByText("hints.edit")).toBeInTheDocument();
});

it("retries a failed source read without erasing the hint panel", async () => {
  let fail = true;
  ipc.mockImplementation(async () => {
    if (fail) throw "missing";
    return { fingerprint, body: "Q", library: { revision: 0, fingerprint, levels: [] } } satisfies HintSource;
  });
  render(<MantineProvider env="test"><HintReader scope="db" resource={resource}/></MantineProvider>);
  fireEvent.click(screen.getByRole("button", { name: "hints.reading" }));
  await screen.findByText("hints.failed");
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "hints.retry" }));
  expect(await screen.findByText("hints.none")).toBeInTheDocument();
  expect(screen.queryByText("hints.failed")).toBeNull();
});
