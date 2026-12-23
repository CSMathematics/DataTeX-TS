import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { afterEach, expect, it, vi } from "vitest";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import { InsertBasketPanel } from "./InsertBasketPanel";

// Measures React work and I/O counts, not PDFium or native IPC latency.
vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: vi.fn(async () => "x".repeat(1024)),
  stat: vi.fn(async () => ({ isFile: true, size: 1024, mtime: new Date(1) })),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));
vi.mock("../../hooks/usePdfState", () => ({ localPdfUrl: (path: string) => path }));
vi.mock("../../services/monacoLoader", () => ({
  loadLocalMonaco: async () => ({ reactMonaco: { default: () => <div data-testid="ready"/> } }),
}));
vi.mock("../../services/latexMonaco", () => ({ configureLatexMonaco: vi.fn() }));
vi.mock("./PdfViewerContainer", () => ({
  PdfViewerContainer: () => <div data-testid="ready"/>,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../stores/databaseStore", () => ({ useDatabaseStore: () => undefined }));
vi.mock("../../stores/settingsStore", () => ({ useSettingsStore: () => "vs" }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([10, 50, 200])("keeps source reads bounded with %i items", async (count) => {
  const items = Array.from({ length: count }, (_, i) => ({
    id: String(i), title: `Exercise ${i}`, path: `/test/${i}.tex`,
  }));
  useInsertBasketStore.setState({ items });
  const start = performance.now();
  const { container } = render(<MantineProvider><InsertBasketPanel onClose={() => {}} /></MantineProvider>);
  await screen.findByTestId("ready");
  const first = performance.now();
  fireEvent.click(screen.getByText("Exercise 1"));
  await screen.findByTestId("ready");
  const select = performance.now();
  fireEvent.scroll(container.querySelector("[data-basket-list]") ?? container, { target: { scrollTop: 160 } });
  const end = performance.now();
  const reads = vi.mocked(readTextFile).mock.calls.length;
  console.info("basket", count, { first: first-start, select: select-first, scrollDispatch: end-select, reads });
  expect(reads).toBe(0);
});
