import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AllocationDialog } from "./AllocationDialog";
import type { DocumentNode } from "./documentDraft";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "el" } }),
}));
afterEach(cleanup);

const node = (nodeId: string, patch: Partial<DocumentNode> = {}): DocumentNode => ({
  nodeId, kind: "exercise", title: nodeId, numbered: true, visible: true, children: [], ...patch,
});

it("explains missing weights in the dialog and applies equal shares from the preview", () => {
  const onApply = vi.fn();
  render(<MantineProvider env="test"><AllocationDialog kind="allocate"
    root={[node("a", { pointHundredths: 500 }), node("b")]}
    labels={new Map([["a", "Α"], ["b", "Β"]])} scale={{ total: 2000, step: 25 }}
    initialScope="" disabled={false} onClose={() => {}} onApply={onApply}/></MantineProvider>);
  const mode = screen.getByLabelText("allocation.mode");
  fireEvent.change(mode, { target: { value: "time" } });
  expect(screen.getByText("allocation.issue.missingWeights")).toBeVisible();
  expect(screen.getByText("allocation.apply").closest("button")).toBeDisabled();
  fireEvent.change(mode, { target: { value: "equal" } });
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("5");
  expect(rows[0]).toHaveTextContent("10");
  expect(rows[0]).toHaveTextContent("+5");
  expect(rows[1]).toHaveTextContent("10");
  expect(screen.getAllByRole("checkbox")[0]).toBeEnabled();
  fireEvent.click(screen.getByText("allocation.apply"));
  expect(onApply).toHaveBeenCalledWith([
    { nodeId: "a", pointHundredths: 1000, pointsLocked: false },
    { nodeId: "b", pointHundredths: 1000, pointsLocked: false },
  ]);
});

it("shows an explanation when locked values exceed the target", () => {
  render(<MantineProvider env="test"><AllocationDialog kind="allocate"
    root={[node("a", { pointHundredths: 3000, pointsLocked: true }), node("b", { pointHundredths: 500 })]}
    labels={new Map([["a", "Α"], ["b", "Β"]])} scale={{ total: 2000, step: 25 }}
    initialScope="" disabled={false} onClose={() => {}} onApply={() => {}}/></MantineProvider>);
  expect(screen.getByText("allocation.issue.lockedExceeds")).toBeVisible();
  expect(screen.getByText("allocation.apply").closest("button")).toBeDisabled();
});

it("applies a topic target only to its included questions", () => {
  const onApply = vi.fn();
  render(<MantineProvider env="test"><AllocationDialog kind="allocate"
    root={[node("topic", { kind: "section", targetHundredths: 500, children: [node("a"), node("b")] }), node("other")]}
    labels={new Map()} scale={{ total: 2000, step: 25 }}
    initialScope="topic" disabled={false} onClose={() => {}} onApply={onApply}/></MantineProvider>);
  expect(screen.getAllByRole("row")).toHaveLength(3);
  fireEvent.click(screen.getByText("allocation.apply"));
  expect(onApply).toHaveBeenCalledWith([
    { nodeId: "a", pointHundredths: 250, pointsLocked: false },
    { nodeId: "b", pointHundredths: 250, pointsLocked: false },
  ]);
});

it("allows a compatible change of increment even when all scores are locked", () => {
  const onApply = vi.fn();
  render(<MantineProvider env="test"><AllocationDialog kind="convert"
    root={[node("a", { pointHundredths: 2000, pointsLocked: true })]}
    labels={new Map()} scale={{ total: 2000, step: 25 }}
    initialScope="" disabled={false} onClose={() => {}} onApply={onApply}/></MantineProvider>);
  expect(screen.getByText("allocation.apply").closest("button")).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/^grading\.step/), { target: { value: "0,50" } });
  expect(screen.getByText("allocation.scaleOnly")).toBeVisible();
  fireEvent.click(screen.getByText("allocation.apply"));
  expect(onApply).toHaveBeenCalledWith([{ nodeId: "a", pointHundredths: 2000, pointsLocked: true }],
    { total: 2000, step: 50 });
});
