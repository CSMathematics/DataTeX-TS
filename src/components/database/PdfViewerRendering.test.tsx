import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localPdfUrl, usePdfState } from "../../hooks/usePdfState";
import type { PdfiumRenderPageRequest } from "../../services/pdfRenderQueue";
import { setPerfSink } from "../../services/perfMarks";
import { PdfViewerContainer } from "./PdfViewerContainer";
import { PdfPreview } from "./PdfPreview";
import { WorkspacePane } from "../workspace/WorkspacePane";

// Keep the viewer, debounce, virtual scrolling and queue real. Only Tauri
// and the dimensions that jsdom cannot measure are simulated.
const pdfPath = "/test/report.pdf";
const fitWidth = (840 - 40) / 612;
const fitPage = (700 - 40) / 792;
const requests: PdfiumRenderPageRequest[] = [];
const stat = vi.fn();
const beforeOpen = vi.fn<() => Promise<void>>();
const beforeRender = vi.fn<(request: PdfiumRenderPageRequest) => Promise<void>>();
const textBatch = vi.fn<(doc: string, pages: number[]) => Promise<(string | null)[]>>();
const pageText = vi.fn<(doc: string, page: number) => string>();
const closed: string[] = [];
let opens: number;
let pages: number;
let pageSizes: { width: number; height: number }[] | undefined;
let width: number;
let height: number;
let notifyResize: (() => void) | undefined;
let defaultZoom: "fit-width" | "fit-page" | "actual" | number;

vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: (select: (store: unknown) => unknown) =>
    select({ settings: { pdfViewer: { defaultZoom } } }),
}));

vi.mock("@tauri-apps/plugin-fs", () => ({ stat: () => stat() }));
vi.mock("../../utils/debugLogger", () => ({ debugLog: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
  invoke: async (command: string, args: {
    request: PdfiumRenderPageRequest; docId: string; pageNumber: number; pageNumbers: number[];
  }) => {
    switch (command) {
      case "list_bibliography_pdf_annotations_for_path_cmd":
        return [];
      case "pdfium_renderer_status_cmd":
        return { available: true };
      case "pdfium_open_document_cmd": {
        const docId = `doc-${++opens}`;
        await beforeOpen();
        return {
          docId,
          numPages: pages,
          pageSizes: pageSizes ?? Array(pages).fill({ width: 612, height: 792 }),
        };
      }
      case "pdfium_render_page_cmd": {
        const request = args.request;
        requests.push(request);
        await beforeRender(request);
        return {
          ...request,
          imagePath: `${request.docId}-${request.pageNumber}-${request.scale}.jpg`,
          cacheHit: false,
          renderTimeMs: 8,
          pageLoadTimeMs: 1,
          rasterTimeMs: 5,
          encodeTimeMs: 2,
        };
      }
      case "pdfium_extract_outline_cmd":
        return { items: [] };
      case "pdfium_extract_page_text_cmd": {
        const text = pageText(args.docId, args.pageNumber);
        const chars = [...text].map((letter, i) => ({
          text: letter, x: i * 6, y: 240, width: 6, height: 10,
        }));
        return { text, chars, docId: args.docId, pageNumber: args.pageNumber };
      }
      case "pdfium_extract_text_batch_cmd":
        return textBatch(args.docId, args.pageNumbers);
      case "pdfium_close_document_cmd":
        closed.push(args.docId);
        return;
      default:
        throw new Error(`Unexpected IPC: ${command}`);
    }
  },
}));

const viewer = (visible = true, path = pdfPath) => (
  <MantineProvider env="test">
    <PdfViewerContainer
      pdfPath={path}
      pdfUrl={localPdfUrl(path)}
      isVisible={visible}
    />
  </MantineProvider>
);

function EditorPreview({ revision }: { revision: number }) {
  const { pdfPath, pdfUrl } = usePdfState({
    activeTab: { id: "/test/report.tex" },
    isTexFile: true,
    pdfRefreshTrigger: revision,
    setCompileError: vi.fn(),
  });
  return pdfUrl ? <PdfViewerContainer pdfPath={pdfPath} pdfUrl={pdfUrl} /> : null;
}

const preview = (revision: number) => (
  <MantineProvider env="test"><EditorPreview revision={revision} /></MantineProvider>
);

// Flush React between the initial open, buffer timer, zoom debounce and
// subsequent buffer timer. A single time jump would batch different commits.
const advance = async (ms: number) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
};
const settle = async () => {
  await advance(0);
  for (let step = 0; step < 5; step++) await advance(50);
};
const scales = (page: number) =>
  requests.filter((request) => request.pageNumber === page).map((request) => request.scale);

describe("PDF viewer rendering", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    requests.length = 0;
    closed.length = 0;
    beforeOpen.mockReset().mockResolvedValue(undefined);
    beforeRender.mockReset().mockResolvedValue(undefined);
    pageText.mockReset().mockReturnValue("");
    textBatch.mockReset().mockImplementation(async (_doc, numbers) => numbers.map(() => ""));
    opens = 0;
    pages = 1;
    pageSizes = undefined;
    width = 840;
    height = 700;
    notifyResize = undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(node: Element) {
        if (node.matches(".pdf-viewer-scroll")) {
          notifyResize = () => this.callback([{
            target: node,
            contentRect: { width, height },
          } as ResizeObserverEntry], this);
        }
      }
      unobserve() {}
      disconnect() {}
    });
    defaultZoom = "fit-width";
    stat.mockReset().mockResolvedValue({ isFile: true, size: 1024 });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => pages * 1055 + 20);
  });

  afterEach(() => {
    cleanup();
    document.body.removeAttribute("data-resizing");
    setPerfSink(null);
    localStorage.removeItem(`datatex-pdf-last-page:${pdfPath}`);
    localStorage.removeItem("datatex-pdf-last-page:/test/other.pdf");
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("requests actual size only once, without a zoom transition", async () => {
    defaultZoom = "actual";
    render(viewer());
    await settle();
    width = 660;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([1]);
  });

  it("times the loaded active image at the requested zoom, not a preliminary or buffer image", async () => {
    pages = 4;
    vi.stubEnv("VITE_PERF_PROBE", "1");
    const sink = vi.fn();
    setPerfSink(sink);
    const { container } = render(viewer());
    const image = (page: number) =>
      container.querySelector<HTMLImageElement>(`[data-page-number="${page}"] img`)!;
    const targets = () => sink.mock.calls.filter(([name]) => name === "pdf:target-loaded");
    await advance(0);
    if (image(1) && scales(1)[0] !== fitWidth) fireEvent.load(image(1));
    await settle();
    fireEvent.load(image(2));
    expect(targets()).toHaveLength(0);
    fireEvent.load(image(1));
    expect(targets()).toEqual([["pdf:target-loaded", expect.objectContaining({
      pageNumber: 1, scale: fitWidth, imageLoadMs: expect.any(Number),
    })]]);
    const completed = sink.mock.calls.filter(([name]) => name === "pdf:render-end");
    expect(completed).toHaveLength(requests.length);
    expect(completed.map(([, data]) => data.id)).toContain(targets()[0][1].id);
    expect(scales(3)).toEqual([]);
    expect(scales(4)).toEqual([]);
  });

  it.each(["fit-width", "fit-page"] as const)("opens directly at %s", async (mode) => {
    defaultZoom = mode;
    const { container } = render(viewer());
    await advance(0);
    const target = mode === "fit-width" ? fitWidth : fitPage;
    expect(scales(1)).toEqual([target]);
    await settle();
    expect(scales(1)).toEqual([target]);
    expect(container.querySelector(".pdf-viewer-scroll")!.scrollTop).toBe(0);
  });

  it("preloads the adjacent page only at the target scale", async () => {
    pages = 4;
    render(viewer());
    await settle();
    expect(scales(2)).toEqual([fitWidth]);
  });

  it("does not mistake the scrollbar appearing after layout for a panel resize", async () => {
    pages = 3;
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
    render(viewer());
    await advance(0);
    width -= 10;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth]);
    expect(scales(2)).toEqual([fitWidth]);
  });

  it("waits for a visible viewport and then fits its real width", async () => {
    // Hidden tabs can still report a nonzero layout during a transition.
    const view = render(viewer(false));
    await settle();
    const hiddenCount = requests.length;
    view.rerender(viewer());
    await settle();
    expect({ hiddenCount, scales: scales(1) }).toEqual({ hiddenCount: 0, scales: [fitWidth] });
  });

  it("waits for layout even if the tab becomes visible before it has a width", async () => {
    width = 0;
    render(viewer());
    await settle();
    expect(requests).toHaveLength(0);
    width = 840;
    expect(notifyResize).toBeDefined();
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth]);
  });

  it("starts at the saved page, without requesting page one first", async () => {
    pages = 10;
    pageSizes = Array(pages).fill({ width: 612, height: 792 });
    pageSizes[6] = { width: 792, height: 612 };
    localStorage.setItem(`datatex-pdf-last-page:${pdfPath}`, "7");
    render(viewer());
    await settle();
    expect(requests[0]).toMatchObject({ pageNumber: 7, scale: (840 - 40) / 792 });
    expect(requests.map((request) => request.pageNumber).sort()).toEqual([6, 7, 8]);
  });

  it("coalesces repeated manual zooms after the initial fit", async () => {
    const { container } = render(viewer());
    await advance(0);
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { key: "+" });
    await advance(50);
    fireEvent.keyDown(viewport, { key: "+" });
    await advance(75);
    expect(scales(1)).toEqual([fitWidth]);
    await settle();
    expect(scales(1)).toEqual([fitWidth, fitWidth + 0.5]);
  });

  it("does not apply an outstanding zoom to the next document", async () => {
    const view = render(viewer());
    await advance(0);
    fireEvent.keyDown(view.container.querySelector(".pdf-viewer-scroll")!, { key: "+" });
    await advance(50);
    defaultZoom = 1.5;
    view.rerender(viewer(true, "/test/other.pdf"));
    await settle();
    expect(scales(1)).toEqual([fitWidth, 1.5]);
  });

  it("previews fit-width changes using CSS and renders just the settled width", async () => {
    const { container } = render(viewer());
    await settle();
    const window = container.querySelector<HTMLElement>(".pdf-viewer-page-window")!;
    const image = window.querySelector("img");
    expect(image).toBeTruthy();
    for (width of [750, 690, 620]) {
      act(() => notifyResize!());
      await advance(35);
      expect(window.style.transform).toContain("scale(");
      expect(window.querySelector("img")).toBe(image);
      expect(scales(1)).toEqual([fitWidth]);
    }
    await settle();
    expect(window.style.transform).toBe("");
    expect(window.querySelector("img")).toBe(image);
    expect(scales(1)).toEqual([fitWidth, 580 / 612]);
  });

  it("waits for splitter release even if the pointer stops for longer than the debounce", async () => {
    render(viewer());
    await settle();
    document.body.setAttribute("data-resizing", "col-resize");
    for (width of [700, 950]) {
      act(() => notifyResize!());
      await settle();
      expect(scales(1)).toEqual([fitWidth]);
    }
    document.body.removeAttribute("data-resizing");
    await settle();
    expect(scales(1)).toEqual([fitWidth, 910 / 612]);
  });

  it("defers preloading newly exposed rows until a height drag ends at unchanged zoom", async () => {
    defaultZoom = "fit-page";
    pages = 6;
    width = 440;
    render(viewer());
    await settle();
    expect(scales(4)).toEqual([]);
    document.body.setAttribute("data-resizing", "row-resize");
    height = 1200;
    act(() => notifyResize!());
    await settle();
    expect(scales(4)).toEqual([]);
    document.body.removeAttribute("data-resizing");
    await settle();
    expect(scales(4)).toEqual([400 / 612]);
  });

  it("remeasures a resumed tab before dispatch and cancels its interrupted fit", async () => {
    const view = render(viewer());
    await settle();
    width = 710;
    act(() => notifyResize!());
    view.rerender(viewer(false));
    await settle();
    width = 0;
    view.rerender(viewer());
    await settle();
    expect(scales(1)).toEqual([fitWidth]);
    width = 660;
    act(() => notifyResize!());
    await settle();
    view.rerender(viewer(false));
    width = 920;
    view.rerender(viewer());
    await settle();
    expect(scales(1)).toEqual([fitWidth, 620 / 612, 880 / 612]);
    expect(view.container.querySelector(".pdf-viewer-scroll")!.scrollTop).toBe(0);
    expect(opens).toBe(1);
  });

  it("replaces only the solution revision and preserves two independent viewports", async () => {
    pages = 9;
    defaultZoom = 1.25;
    const pair = (solution: string) => (
      <MantineProvider env="test">
        <PdfPreview pdfPath={pdfPath} pdfUrl={localPdfUrl(pdfPath)} loading={false} />
        <PdfPreview documentKey="/test/other.pdf" pdfPath={solution}
          pdfUrl={localPdfUrl(solution)} loading={false} />
      </MantineProvider>
    );
    const view = render(pair("/tmp/one/solution.pdf"));
    await settle();
    const [question, answer] = view.container.querySelectorAll<HTMLElement>(".pdf-viewer-scroll");
    fireEvent.scroll(question, { target: { scrollTop: 1400 } });
    fireEvent.keyDown(answer, { key: "+" });
    await settle();
    fireEvent.scroll(answer, { target: { scrollTop: 3890, scrollLeft: 52 } });
    await settle();
    view.rerender(pair("/tmp/two/solution.pdf"));
    await settle();
    expect(opens).toBe(3);
    expect(closed).toEqual(["doc-2"]);
    expect(question.scrollTop).toBe(1400);
    expect(answer.scrollTop).toBeCloseTo(3890);
    expect(answer.scrollLeft).toBe(52);
    expect(question.querySelector('[data-page-number="2"] img')).toHaveAttribute(
      "src", expect.stringContaining("1.25.jpg"),
    );
    expect(answer.querySelector('[data-page-number="4"] img')).toHaveAttribute(
      "src", expect.stringContaining("1.5.jpg"),
    );
  });

  it("restores each solution's manual zoom when switching back to its PDF", async () => {
    defaultZoom = 1;
    const views = { first: {}, second: {} };
    const solution = (id: keyof typeof views) => (
      <MantineProvider env="test">
        <PdfPreview key={id} documentKey={id} viewMemory={views[id]} loading={false}
          pdfPath={`/${id}.pdf`} pdfUrl={localPdfUrl(`/${id}.pdf`)} />
      </MantineProvider>
    );
    const view = render(solution("first"));
    await settle();
    fireEvent.keyDown(view.container.querySelector(".pdf-viewer-scroll")!, { key: "+" });
    await settle();
    view.rerender(solution("second"));
    await settle();
    expect(scales(1).slice(-1)).toEqual([1]);
    view.rerender(solution("first"));
    await settle();
    expect(scales(1).slice(-1)).toEqual([1.25]);
  });

  it("restores the basket scroll offset on remount and links only the two compared views", async () => {
    pages = 9;
    defaultZoom = 1;
    const memory = {};
    const a = {}, b = {};
    const pair = (sync: boolean) => <MantineProvider env="test">
      <PdfViewerContainer documentKey="left" pdfPath="/left.pdf" pdfUrl={localPdfUrl("/left.pdf")}
        viewMemory={memory} comparison={sync ? { self: a, peer: b } : undefined}/>
      <PdfViewerContainer documentKey="right" pdfPath="/right.pdf" pdfUrl={localPdfUrl("/right.pdf")}
        comparison={sync ? { self: b, peer: a } : undefined}/>
    </MantineProvider>;
    const view = render(pair(true));
    await settle();
    const [left, right] = view.container.querySelectorAll<HTMLElement>(".pdf-viewer-scroll");
    fireEvent.keyDown(left, { key: "+" });
    await settle();
    expect(requests.filter(r => r.docId === "doc-2").some(r => r.scale === 1.25)).toBe(true);
    fireEvent.scroll(left, { target: { scrollTop: 1400 } });
    await settle();
    expect(right.scrollTop).toBeCloseTo(1400);
    view.rerender(pair(false));
    await settle();
    fireEvent.scroll(left, { target: { scrollTop: 1700 } });
    await settle();
    expect(right.scrollTop).toBeCloseTo(1400);
    view.unmount();
    const next = render(pair(false));
    await settle();
    expect(next.container.querySelector(".pdf-viewer-scroll")!.scrollTop).toBeCloseTo(1700);
  });

  it("keeps the active page and zoom across slot changes and closing the inspector", async () => {
    pages = 9;
    defaultZoom = 1.25;
    const slots = render(<><div data-testid="inspector" /><div data-testid="workspace" /></>);
    const inspector = slots.getByTestId("inspector");
    const workspace = slots.getByTestId("workspace");
    const pane = (target: HTMLElement | null) => (
      <MantineProvider env="test">
        <WorkspacePane target={target}>
          <PdfPreview
            pdfPath={pdfPath}
            pdfUrl={localPdfUrl(pdfPath)}
            loading={false}
            isVisible={Boolean(target)}
          />
        </WorkspacePane>
      </MantineProvider>
    );
    const view = render(pane(null));
    await settle();
    expect(opens).toBe(0);
    view.rerender(pane(inspector));
    await settle();
    const viewport = inspector.querySelector<HTMLElement>(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { key: "+" });
    await settle();
    fireEvent.scroll(viewport, { target: { scrollTop: 3890, scrollLeft: 52 } });
    await settle();
    view.rerender(pane(workspace));
    expect(workspace).toContainElement(viewport);
    view.rerender(pane(null));
    expect(viewport.isConnected).toBe(false);
    // A detached webview may no longer report the previous scroll offsets.
    viewport.scrollTop = viewport.scrollLeft = 0;
    view.rerender(pane(inspector));
    await settle();
    expect(inspector).toContainElement(viewport);
    expect(view.getByRole("textbox", { name: "Page 4 of 9" })).toBeTruthy();
    expect(viewport.scrollTop).toBeCloseTo(3890);
    expect(viewport.scrollLeft).toBe(52);
    expect(inspector.querySelector('[data-page-number="4"] img')).toHaveAttribute(
      "src", expect.stringContaining("1.5.jpg"),
    );
    expect(opens).toBe(1);
    expect(closed).toEqual([]);
    view.unmount();
    await settle();
    expect(closed).toEqual(["doc-1"]);
  });

  it("routes the PDF split button to the active workspace rather than the global preference", async () => {
    const toggle = vi.fn();
    const view = render(
      <MantineProvider env="test">
        <PdfPreview pdfPath={pdfPath} pdfUrl={localPdfUrl(pdfPath)} loading={false}
          workspaceSplit="y" onWorkspaceSplit={toggle} />
      </MantineProvider>,
    );
    await settle();
    fireEvent.click(view.getByRole("button", { name: "Show PDF beside the editor" }));
    expect(toggle).toHaveBeenCalledOnce();
  });

  it("keeps a custom zoom when a hidden tab returns at a different width", async () => {
    const view = render(viewer());
    await settle();
    fireEvent.keyDown(view.container.querySelector(".pdf-viewer-scroll")!, { key: "+" });
    await settle();
    view.rerender(viewer(false));
    width = 660;
    view.rerender(viewer());
    await settle();
    expect(scales(1)).toEqual([fitWidth, fitWidth + 0.25]);
    const image = view.container.querySelector<HTMLImageElement>(".pdf-viewer-page img");
    expect(image?.src).toContain(`${fitWidth + 0.25}.jpg`);
  });

  it("refits the main image after opening thumbnails and entering full screen", async () => {
    const { getByRole, container } = render(viewer());
    await settle();
    fireEvent.click(getByRole("button", { name: "Thumbnails" }));
    width -= 152;
    act(() => notifyResize!());
    await settle();
    expect(container.querySelector(".pdf-viewer-rust-thumbnail-image")).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Full screen" }));
    width = 1200;
    height = 900;
    act(() => notifyResize!());
    await settle();
    expect(scales(1).filter((scale) => scale >= 0.25)).toEqual([fitWidth, 648 / 612, 1160 / 612]);
    expect(container.querySelector(".pdf-viewer-scroll")!.scrollTop).toBe(0);
  });

  it("preserves the reading position at the centre when both axes resize", async () => {
    pages = 12;
    const { container } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    const rowHeight = () => {
      const page = container.querySelector<HTMLElement>(".pdf-viewer-page")!;
      return parseFloat(page.style.height) + parseFloat(page.style.marginBottom);
    };
    const position = () => (viewport.scrollTop + height / 2 - 20) / rowHeight();
    fireEvent.scroll(viewport, { target: { scrollTop: 4330 } });
    await settle();
    const before = position();
    width = 620;
    height = 530;
    act(() => notifyResize!());
    await settle();
    expect(position()).toBeCloseTo(before, 3);
  });

  it("fits height changes only in fit-page mode and follows the limiting axis", async () => {
    const { getByRole } = render(viewer());
    await settle();
    height = 520;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth]);
    fireEvent.click(getByRole("button", { name: "Fit to page" }));
    await settle();
    height = 900;
    act(() => notifyResize!());
    await settle();
    width = 500;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth, 480 / 792, 860 / 792, 460 / 612]);
  });

  it("cancels a pending fit on manual zoom and restores fitting on demand", async () => {
    const { container, getByRole } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    width = 660;
    act(() => notifyResize!());
    await advance(40);
    fireEvent.wheel(viewport, { ctrlKey: true, deltaY: -120 });
    await settle();
    width = 900;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth, fitWidth + 0.1]);
    fireEvent.click(getByRole("button", { name: "Fit to width" }));
    await settle();
    width = 640;
    act(() => notifyResize!());
    await settle();
    expect(scales(1)).toEqual([fitWidth, fitWidth + 0.1, 860 / 612, 600 / 612]);
  });

  it("fits the rotated page without first rendering it at the old width", async () => {
    const { getByRole } = render(viewer());
    await settle();
    fireEvent.click(getByRole("button", { name: "Rotate clockwise" }));
    await settle();
    expect(scales(1)).toEqual([fitWidth, 800 / 792]);
    expect(requests[1].rotation).toBe(90);
  });

  it("keeps the minimum zoom at 25% across keyboard, buttons and wheel", async () => {
    defaultZoom = 0.3;
    const { container, getByRole } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { key: "-" });
    await settle();
    fireEvent.click(getByRole("button", { name: "Zoom out" }));
    fireEvent.wheel(viewport, { ctrlKey: true, deltaY: 120 });
    await settle();
    expect(scales(1)).toEqual([0.3, 0.25]);
  });

  it("requests only the new buffer page after scrolling to a preloaded page", async () => {
    pages = 4;
    const { container, getByText } = render(viewer());
    await settle();
    const image = container.querySelector('[data-page-number="2"] img')!;
    fireEvent.load(image);
    requests.length = 0;
    fireEvent.scroll(container.querySelector(".pdf-viewer-scroll")!, { target: { scrollTop: 1075 } });
    await settle();
    expect(requests.map((request) => request.pageNumber)).toEqual([3]);
    expect(container.querySelector('[data-page-number="2"] img')).toBe(image);
    expect(getByText(/^p2 \d+ ms$/)).toBeTruthy();
  });

  it("shares the running buffer render when the page becomes active", async () => {
    pages = 6;
    let finish!: () => void;
    beforeRender.mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { container } = render(viewer());
    await settle();
    expect(scales(2)).toEqual([fitWidth]);
    fireEvent.scroll(container.querySelector(".pdf-viewer-scroll")!, { target: { scrollTop: 1100 } });
    await settle();
    finish();
    await settle();
    expect(requests.map((request) => request.pageNumber)).toEqual([1, 2, 3]);
    expect(container.querySelector('[data-page-number="2"] img')).toBeTruthy();
  });

  it("reuses recently unmounted pages when scrolling back without growing the DOM", async () => {
    pages = 500;
    const { container } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    for (const page of [2, 3, 4, 5, 4, 3, 2, 1]) {
      fireEvent.scroll(viewport, { target: { scrollTop: (page - 1) * (792 * fitWidth + 20) + 40 } });
      await settle();
      expect(viewport.querySelectorAll(".pdf-viewer-page").length).toBeLessThanOrEqual(3);
      expect(viewport.querySelector(`[data-page-number="${page}"] img`)).toBeTruthy();
    }
    expect(requests.map((request) => request.pageNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("drops obsolete work during rapid jumps and renders the final active page first", async () => {
    pages = 500;
    let finish!: () => void;
    beforeRender.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { container } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    for (const page of [5, 143, 23, 80]) {
      fireEvent.scroll(viewport, { target: { scrollTop: (page - 1) * (792 * fitWidth + 20) + 40 } });
      await advance(60);
    }
    finish();
    await settle();
    expect(requests.map((request) => request.pageNumber)).toEqual([1, 80, 79, 81]);
  });

  it("promotes a waiting page ahead of an earlier buffer without dispatching it twice", async () => {
    pages = 6;
    localStorage.setItem(`datatex-pdf-last-page:${pdfPath}`, "3");
    let finish!: () => void;
    beforeRender.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { container } = render(viewer());
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    // Both 3 and 4 are visible, keeping page 2 in the buffer while 4 is active.
    fireEvent.scroll(viewport, { target: { scrollTop: 3050 } });
    await settle();
    finish();
    await settle();
    expect(requests.map((request) => request.pageNumber)).toEqual([3, 4, 2, 5]);
  });

  it("retries a failed render even when the image identity is unchanged", async () => {
    beforeRender.mockRejectedValueOnce(new Error("Temporary render failure"));
    const { container, getByRole } = render(viewer());
    await settle();
    fireEvent.click(getByRole("button", { name: "Try again" }));
    await settle();
    expect(scales(1)).toEqual([fitWidth, fitWidth]);
    expect(container.querySelector('[data-page-number="1"] img')).toBeTruthy();
  });

  it("does not re-request thumbnails when only the active page changes", async () => {
    pages = 6;
    const { container, getByRole } = render(viewer());
    await settle();
    fireEvent.click(getByRole("button", { name: "Thumbnails" }));
    await settle();
    const viewport = container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.scroll(viewport, { target: { scrollTop: 1100 } });
    await settle();
    const thumbnails = requests.filter((request) => request.devicePixelRatio === 1);
    expect(thumbnails.map((request) => request.pageNumber).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("searches only plain text offscreen and visits every occurrence in both directions", async () => {
    pages = 20;
    pageText.mockImplementation((_doc, page) => page === 1 ? "test test" : "test");
    textBatch.mockImplementation(async (_doc, numbers) => numbers.map((n) => n === 17 ? "test" : "other"));
    const view = render(viewer());
    await settle();
    expect(pageText.mock.calls).toEqual([["doc-1", 1]]);
    const viewport = view.container.querySelector<HTMLElement>(".pdf-viewer-scroll")!;
    const scroll = vi.fn();
    viewport.scrollTo = scroll;
    fireEvent.keyDown(viewport, { ctrlKey: true, key: "f" });
    const input = view.getByRole("textbox", { name: "Search in PDF" });
    fireEvent.change(input, { target: { value: "test" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await advance(300);
    expect(textBatch.mock.calls).toHaveLength(3);
    expect(textBatch.mock.calls.flatMap(([, numbers]) => numbers)).toEqual(
      Array.from({ length: 19 }, (_, i) => i + 2),
    );
    expect(pageText).toHaveBeenCalledTimes(1);
    expect(view.getByText("1 / 3 · Pages: 2")).toBeTruthy();
    const highlights = viewport.querySelectorAll(".pdf-viewer-search-highlight");
    expect(highlights[0].hasAttribute("data-active")).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    await advance(0);
    expect(highlights[1].hasAttribute("data-active")).toBe(true);
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    await advance(0);
    expect(highlights[0].hasAttribute("data-active")).toBe(true);
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    await advance(0);
    expect(view.getByText("3 / 3 · Pages: 2")).toBeTruthy();
    expect(pageText).toHaveBeenLastCalledWith("doc-1", 17);
    expect(scroll.mock.lastCall?.[0].top).toBeGreaterThan(16000);
    fireEvent.change(input, { target: { value: "other" } });
    await advance(300);
    expect(textBatch).toHaveBeenCalledTimes(3);
    expect(view.getByText("– / 18 · Pages: 18")).toBeTruthy();
  });

  it("stops a superseded search after its current batch and ignores late hits", async () => {
    pages = 30;
    let finish!: (texts: string[]) => void;
    textBatch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const view = render(viewer());
    await settle();
    const viewport = view.container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { ctrlKey: true, key: "f" });
    const input = view.getByRole("textbox", { name: "Search in PDF" });
    fireEvent.change(input, { target: { value: "old" } });
    await advance(300);
    fireEvent.change(input, { target: { value: "new" } });
    finish(Array(7).fill("old"));
    await advance(20);
    expect(textBatch).toHaveBeenCalledTimes(1);
    expect(view.getByRole("button", { name: "Next match" }).hasAttribute("disabled")).toBe(true);
    view.rerender(viewer(false));
    await advance(300);
    expect(textBatch).toHaveBeenCalledTimes(1);
    view.rerender(viewer());
    await settle();
    expect(textBatch).toHaveBeenCalledTimes(5);
    expect(view.getByText("No matches found.")).toBeTruthy();
  });

  it("can return to a single result and retries only unreadable pages on a new query", async () => {
    pages = 4;
    pageText.mockReturnValue("single");
    textBatch.mockResolvedValueOnce(["", null, "other"]).mockResolvedValueOnce(["other"]);
    const view = render(viewer());
    await settle();
    const viewport = view.container.querySelector<HTMLElement>(".pdf-viewer-scroll")!;
    const scroll = vi.fn();
    viewport.scrollTo = scroll;
    fireEvent.keyDown(viewport, { ctrlKey: true, key: "f" });
    const input = view.getByRole("textbox", { name: "Search in PDF" });
    fireEvent.change(input, { target: { value: "single" } });
    await advance(300);
    for (let i = 0; i < 2; i++) {
      fireEvent.keyDown(input, { key: "Enter" });
      await advance(0);
    }
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(view.getByText("1 / 1 · Pages: 1")).toBeTruthy();
    fireEvent.change(input, { target: { value: "other" } });
    await advance(300);
    expect(textBatch.mock.calls).toEqual([["doc-1", [2, 3, 4]], ["doc-1", [3]]]);
    expect(view.getByText("– / 2 · Pages: 2")).toBeTruthy();
  });

  it("re-indexes a recompiled PDF without following a pending Enter from the old version", async () => {
    pages = 3;
    let finish!: (texts: string[]) => void;
    textBatch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(["new target", "new target"]);
    const view = render(preview(1));
    await settle();
    const viewport = view.container.querySelector<HTMLElement>(".pdf-viewer-scroll")!;
    const scroll = vi.fn();
    viewport.scrollTo = scroll;
    fireEvent.keyDown(viewport, { ctrlKey: true, key: "f" });
    const input = view.getByRole("textbox", { name: "Search in PDF" });
    fireEvent.change(input, { target: { value: "target" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await advance(300);
    view.rerender(preview(2));
    await settle();
    finish(["old target", ""]);
    await advance(0);
    expect(textBatch.mock.calls.map(([id]) => id)).toEqual(["doc-1", "doc-2"]);
    expect(view.getByText("– / 2 · Pages: 2")).toBeTruthy();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("rotates selectable lines, the SyncTeX marker, navigation and inverse click together", async () => {
    pages = 3;
    pageText.mockReturnValue("hello");
    const inverse = vi.fn();
    const coords = { page: 1, x: 350, y: 100, requestId: 1 };
    const synced = (show: boolean) => (
      <MantineProvider env="test">
        <PdfViewerContainer pdfPath={pdfPath} pdfUrl={localPdfUrl(pdfPath)}
          onSyncTexInverse={inverse} syncTexCoords={show ? coords : null} />
      </MantineProvider>
    );
    const view = render(synced(false));
    await settle();
    fireEvent.click(view.getByRole("button", { name: "Rotate clockwise" }));
    await settle();
    const viewport = view.container.querySelector<HTMLElement>(".pdf-viewer-scroll")!;
    const scroll = vi.fn();
    viewport.scrollTo = scroll;
    view.rerender(synced(true));
    await settle();
    const page = viewport.querySelector<HTMLElement>('[data-page-number="1"]')!;
    const marker = page.querySelector<HTMLElement>(".pdf-viewer-synctex-marker")!;
    expect(parseFloat(marker.style.left)).toBeCloseTo((792 - coords.y) * 800 / 792 - 8);
    expect(parseFloat(marker.style.top)).toBeCloseTo(coords.x * 800 / 792 - 8);
    expect(scroll.mock.calls[0][0].top).toBeCloseTo(20 + coords.x * 800 / 792 - 700 * 0.35);
    expect(page.querySelector<HTMLElement>(".pdf-viewer-page-overlay")!.style.transform).toContain("rotate(90deg)");
    expect(page.querySelector(".pdf-viewer-text-line")?.textContent).toBe("hello");
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue(new DOMRect(30, 50, 396, 306));
    fireEvent.click(page.querySelector(".pdf-viewer-text-line")!, {
      ctrlKey: true, clientX: 30 + (792 - coords.y) / 2, clientY: 50 + coords.x / 2,
    });
    expect(inverse).toHaveBeenCalledWith(1, coords.x, coords.y);
    expect(pageText.mock.calls.filter(([, pageNumber]) => pageNumber === 1)).toHaveLength(1);
  });

  it("opens the new document version after a same-path compilation", async () => {
    const view = render(preview(0));
    await settle();
    expect(opens).toBe(1);
    stat.mockResolvedValue({ isFile: true, size: 2048 });
    view.rerender(preview(1));
    await settle();
    expect(stat).toHaveBeenCalledTimes(2);
    expect(opens).toBe(2);
    expect(requests.some((request) => request.docId === "doc-2")).toBe(true);
  });

  it("waits out a truncated output and ignores a late stat from an older revision", async () => {
    const view = render(preview(0));
    await settle();
    let finish!: () => void;
    stat.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ isFile: true, size: 1024 });
    }));
    view.rerender(preview(1));
    await advance(0);
    stat.mockResolvedValueOnce({ isFile: true, size: 0 });
    view.rerender(preview(2));
    await advance(0);
    finish();
    await advance(30);
    expect(opens).toBe(1);
    expect(closed).toEqual([]);
    await settle();
    expect(opens).toBe(2);
    expect(requests.map((request) => request.docId)).toEqual(["doc-1", "doc-2"]);
  });

  it("keeps the active page and rotation without replaying an old SyncTeX jump", async () => {
    pages = 8;
    const syncTexCoords = { page: 2, x: 10, y: 30, requestId: 7 };
    const synced = (revision: number) => (
      <MantineProvider env="test">
        <PdfViewerContainer pdfPath={pdfPath} pdfUrl={localPdfUrl(pdfPath, revision)}
          syncTexCoords={syncTexCoords} />
      </MantineProvider>
    );
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true, value: scrollTo,
    });
    try {
      const view = render(synced(0));
      await settle();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      fireEvent.click(view.getByRole("button", { name: "Rotate clockwise" }));
      await settle();
      const viewport = view.container.querySelector(".pdf-viewer-scroll")!;
      fireEvent.scroll(viewport, { target: { scrollTop: 2600 } });
      await settle();
      view.rerender(synced(1));
      await settle();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(viewport.scrollTop).toBeCloseTo(2600);
      expect(requests.find((request) => request.docId === "doc-2")).toMatchObject({
        pageNumber: 5, rotation: 90, scale: 800 / 792,
      });
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
    }
  });

  it("retains the live PDF until its replacement opens and keeps page, zoom and both scroll axes", async () => {
    pages = 10;
    const view = render(preview(0));
    await settle();
    const viewport = view.container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { key: "+" });
    await settle();
    fireEvent.scroll(viewport, { target: { scrollTop: 5217, scrollLeft: 81 } });
    await settle();
    const current = () => view.getByRole("textbox", { name: "Page 5 of 10" });
    expect(current()).toBeTruthy();
    const image = viewport.querySelector('[data-page-number="5"] img');
    expect(image).toBeTruthy();
    let finish!: () => void;
    beforeOpen.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    view.rerender(preview(1));
    await settle();
    expect(opens).toBe(2);
    expect(closed).toEqual([]);
    expect(viewport.querySelector('[data-page-number="5"] img')).toBe(image);
    finish();
    await settle();
    expect(current()).toBeTruthy();
    expect(viewport.scrollTop).toBe(5217);
    expect(viewport.scrollLeft).toBe(81);
    const next = requests.filter((request) => request.docId === "doc-2");
    expect(next[0]).toMatchObject({ pageNumber: 5, scale: fitWidth + 0.25 });
    expect(next.map((request) => request.pageNumber).sort()).toEqual([4, 5, 6]);
    expect(closed).toEqual(["doc-1"]);
    view.unmount();
    expect(closed).toEqual(["doc-1", "doc-2"]);
  });

  it("clamps to the new last page and fits its changed paper size before dispatch", async () => {
    pages = 9;
    localStorage.setItem(`datatex-pdf-last-page:${pdfPath}`, "7");
    const view = render(preview(0));
    await settle();
    pages = 3;
    pageSizes = Array(pages).fill({ width: 720, height: 920 });
    view.rerender(preview(1));
    await settle();
    expect(view.getByRole("textbox", { name: "Page 3 of 3" })).toBeTruthy();
    const next = requests.filter((request) => request.docId === "doc-2");
    expect(next[0]).toMatchObject({ pageNumber: 3, scale: 800 / 720 });
    expect(next.map((request) => request.pageNumber).sort()).toEqual([2, 3]);
    expect(localStorage.getItem(`datatex-pdf-last-page:${pdfPath}`)).toBe("3");
  });

  it("restores a hidden preview after compilation even when its DOM scroll offsets read zero", async () => {
    pages = 9;
    defaultZoom = 1.5;
    const tab = (revision: number, isVisible: boolean) => (
      <MantineProvider env="test">
        <PdfViewerContainer pdfPath={pdfPath} pdfUrl={localPdfUrl(pdfPath, revision)} isVisible={isVisible} />
      </MantineProvider>
    );
    const view = render(tab(0, true));
    await settle();
    const viewport = view.container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.scroll(viewport, { target: { scrollTop: 3890, scrollLeft: 52 } });
    await settle();
    view.rerender(tab(0, false));
    width = height = 0;
    fireEvent.scroll(viewport, { target: { scrollTop: 0, scrollLeft: 0 } });
    await settle();
    view.rerender(tab(1, false));
    await settle();
    expect(requests.some((request) => request.docId === "doc-2")).toBe(false);
    width = 840;
    height = 700;
    view.rerender(tab(1, true));
    await settle();
    expect(viewport.scrollTop).toBeCloseTo(3890);
    expect(viewport.scrollLeft).toBe(52);
    expect(requests.find((request) => request.docId === "doc-2")).toMatchObject({
      pageNumber: 4, scale: 1.5,
    });
  });

  it("discards a late open without closing the active document twice", async () => {
    const view = render(preview(0));
    await settle();
    let finish!: () => void;
    beforeOpen.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    view.rerender(preview(1));
    await settle();
    view.rerender(preview(2));
    await settle();
    expect(opens).toBe(3);
    finish();
    await settle();
    expect(requests.map((request) => request.docId)).toEqual(["doc-1", "doc-3"]);
    expect(closed).toEqual(["doc-1", "doc-2"]);
  });

  it("keeps the previous PDF usable after a failed open and accepts the next build", async () => {
    const view = render(preview(0));
    await settle();
    beforeOpen.mockRejectedValueOnce(new Error("Incomplete PDF"));
    view.rerender(preview(1));
    await settle();
    expect(opens).toBe(2);
    expect(closed).toEqual([]);
    const viewport = view.container.querySelector(".pdf-viewer-scroll")!;
    fireEvent.keyDown(viewport, { key: "+" });
    await settle();
    expect(view.getByRole("alert").textContent).toContain("Incomplete PDF");
    expect(requests[requests.length - 1]).toMatchObject({ docId: "doc-1", scale: fitWidth + 0.25 });
    view.rerender(preview(2));
    await settle();
    expect(view.queryByRole("alert")).toBeNull();
    expect(requests[requests.length - 1]).toMatchObject({ docId: "doc-3", scale: fitWidth + 0.25 });
    expect(closed).toEqual(["doc-1"]);
  });
});
