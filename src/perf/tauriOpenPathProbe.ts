/**
 * Dev-only in-app probe for `pnpm run perf:tauri`.
 *
 * The frontend is built with `VITE_PERF_PROBE=1`, which is the only thing that
 * loads this module (see src/main.tsx). It drives the real UI with DOM events
 * (no OS-level input, no synthetic Tauri IPC), records marks with
 * `performance.now()`, and POSTs them to the harness HTTP endpoint started by
 * scripts/perf-tauri-open-path.mjs. It writes no files and touches no data
 * beyond the throwaway database copy the runner provides.
 */
import { installMonacoInstrumentation } from "./monacoInstrumentation";
import { setPerfSink } from "../services/perfMarks";

const ENDPOINT = "http://127.0.0.1:17831";
const DEFAULT_STEP_TIMEOUT = 15000;

type ProbeConfig = {
  run?: number;
  label?: string;
  pauseMs?: number;
  collection?: string;
  file?: string;
  requirePdf?: boolean;
  pdfResize?: boolean;
  pdfScroll?: boolean;
  pdfSearch?: boolean;
  recompilePath?: string;
  /** Also click a second .tex row and measure it (harness `--second-open`). */
  secondOpen?: boolean;
  secondFile?: string | null;
  stepTimeoutMs?: number;
  /** Disable the sidebar panel's width transition (App.css) for this run. */
  killPanelAnim?: boolean;
  /** Switch section and come back to the database panel, measuring the return. */
  secondPanel?: boolean;
  /** Close the sidebar and reopen it on the database panel, measuring that. */
  thirdPanel?: boolean;
  /** Frame-gap samples while opening/closing sidebar, database and right panels. */
  panelTransitions?: boolean;
  /** Frame-gap samples and editor reflow while dragging panel splitters. */
  panelResizeDrag?: boolean;
};

type ProbeMark = {
  name: string;
  at: number;
  data?: Record<string, unknown>;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const nextFrame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(resolve));

/** Two frames: the first commits, the second has it painted. */
const afterPaint = async () => {
  await nextFrame();
  await nextFrame();
};

/** Dispatches the events a real pointer click produces, then clicks. */
const clickElement = (element: Element) => {
  const init: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    button: 0,
  };
  element.dispatchEvent(new MouseEvent("pointerdown", init));
  element.dispatchEvent(new MouseEvent("mousedown", init));
  element.dispatchEvent(new MouseEvent("mouseup", init));
  (element as HTMLElement).click();
};

const waitFor = async <T>(
  find: () => T | null,
  timeoutMs: number,
  what: string,
): Promise<T> => {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = find();
    if (value) return value;
    if (performance.now() > deadline) {
      throw new Error(`timeout waiting for ${what}`);
    }
    await sleep(20);
  }
};

const fetchConfig = async (): Promise<ProbeConfig> => {
  const response = await fetch(`${ENDPOINT}/config`, { cache: "no-store" });
  if (!response.ok) throw new Error(`config HTTP ${response.status}`);
  return (await response.json()) as ProbeConfig;
};

const postProbe = async (payload: unknown) => {
  try {
    await fetch(`${ENDPOINT}/probe`, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify(payload),
    });
  } catch {
    // The runner also sees the process exit; nothing else to do here.
  }
};

const findCollectionSelect = () =>
  document.querySelector<HTMLInputElement>("#datatex-collection-select") ??
  document.querySelector<HTMLInputElement>(
    '[data-perf-target="collection-select"]',
  ) ??
  document.querySelector<HTMLInputElement>(".mantine-MultiSelect-input") ??
  document.querySelector<HTMLInputElement>('input[role="combobox"]');

const findRows = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-perf-row]"));

const findCollectionOption = (collection?: string) => {
  const options = Array.from(
    document.querySelectorAll<HTMLElement>('[role="option"]'),
  );
  if (!collection) return options[0] ?? null;
  return (
    options.find((option) =>
      (option.textContent ?? "").includes(collection),
    ) ?? null
  );
};

export const runTauriOpenPathProbe = async (): Promise<void> => {
  const marks: ProbeMark[] = [];
  // Every emission, repeats included: `editor:file-selected` fires again for the
  // second file, while `marks` keeps the first occurrence of each name only.
  const events: ProbeMark[] = [];
  const seen = new Set<string>();
  const markAt = (name: string, at: number, data?: Record<string, unknown>) => {
    // First occurrence wins so stage math never picks a later re-render.
    if (seen.has(name)) return;
    seen.add(name);
    marks.push({ name, at, data });
  };
  const mark = (name: string, data?: Record<string, unknown>) =>
    markAt(name, performance.now(), data);

  setPerfSink((name, data) => {
    const at = performance.now();
    events.push({ name, at, data });
    markAt(name, at, data);
  });
  installMonacoInstrumentation();

  const waitMark = async (name: string, timeoutMs: number) => {
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      const found = marks.find((entry) => entry.name === name);
      if (found) return found;
      if (performance.now() > deadline) {
        throw new Error(`timeout waiting for mark ${name}`);
      }
      await sleep(16);
    }
  };

  const waitEvent = async (
    predicate: (entry: ProbeMark) => boolean,
    timeoutMs: number,
    what: string,
  ) => {
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      const found = events.find(predicate);
      if (found) return found;
      if (performance.now() > deadline) {
        throw new Error(`timeout waiting for ${what}`);
      }
      await sleep(16);
    }
  };

  /**
   * open2: click a second .tex row and measure until its first line is painted.
   * The app already announces every active-file change with
   * `editor:file-selected`, so the model swap needs no extra instrumentation;
   * the paint itself is read from the Monaco DOM.
   */
  const runSecondOpen = async (cfg: ProbeConfig, stepTimeout: number) => {
    const firstClick = marks.find((entry) => entry.name === "db:row-click");
    const firstId =
      typeof firstClick?.data?.path === "string" ? firstClick.data.path : null;
    const basename = (value: string) =>
      (value.split(/[/\\]/).pop() ?? "").toLowerCase();
    const candidates = findRows().filter((row) => {
      const path = row.getAttribute("data-perf-row") ?? "";
      return /\.tex$/i.test(path) && path !== firstId;
    });
    if (candidates.length === 0) {
      mark("open2:unavailable");
      return;
    }
    const wanted = (cfg.secondFile ?? "").toLowerCase();
    if (wanted) {
      candidates.sort(
        (a, b) =>
          Number(basename(b.getAttribute("data-perf-row") ?? "") === wanted) -
          Number(basename(a.getAttribute("data-perf-row") ?? "") === wanted),
      );
    }

    const viewText = () =>
      document.querySelector(".monaco-editor .view-lines")?.textContent ?? "";
    const firstPaintedLine = () =>
      document
        .querySelector(".monaco-editor .view-lines .view-line")
        ?.textContent ?? "";

    // A 0-byte row never paints a line; try the next candidate instead of
    // reporting a timeout as if it were the cost of opening a file.
    const attempts = Math.min(3, candidates.length);
    // A non-empty file paints its first line in ~150-300 ms; an empty one never
    // does. Wait 2.5 s, not the whole step timeout, before trying the next row.
    const paintTimeout = Math.min(stepTimeout, 2500);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const path = candidates[attempt].getAttribute("data-perf-row") ?? "";
      // The rows list was captured once; re-resolve in case React replaced it.
      const row =
        findRows().find(
          (candidate) => candidate.getAttribute("data-perf-row") === path,
        ) ?? candidates[attempt];
      if (attempt > 0) mark("open2:retry", { path, attempt });
      const before = viewText();
      const beforeLine = firstPaintedLine();
      const clickedAt = performance.now();
      clickElement(row);

      const switched = await waitEvent(
        (entry) =>
          entry.name === "editor:file-selected" &&
          entry.at >= clickedAt &&
          entry.data?.id !== firstId,
        stepTimeout,
        `second file selection (${path})`,
      ).catch(() => null);
      if (!switched) continue;

      const deadline = performance.now() + paintTimeout;
      let painted = false;
      for (;;) {
        const text = viewText();
        const line = firstPaintedLine();
        if (line && line !== beforeLine && text !== before) {
          painted = true;
          break;
        }
        if (performance.now() > deadline) break;
        await sleep(16);
      }
      if (!painted) {
        mark("open2:attempt-miss", { path, attempt });
        continue;
      }

      await afterPaint();
      markAt("open2:row-click", clickedAt, { path });
      markAt("open2:file-selected", switched.at, { id: switched.data?.id });
      mark("open2:first-line", { path });
      return;
    }
    mark("open2:failed", { candidates: candidates.length });
  };

  /**
   * A return visit to the database panel: the collection is loaded and its rows
   * exist, so this is the cost a user pays every time they switch to Structure
   * (or any other section) and back. "Ready" means the collection selector is
   * on screen with a real box, not merely present in the DOM.
   */
  const runSecondPanel = async (stepTimeout: number) => {
    const databaseNav = document.querySelector<HTMLElement>(
      '[data-perf-target="database-nav"]',
    );
    const otherNav = document.querySelector<HTMLElement>(
      '[data-perf-target="outline-nav"]',
    );
    if (!databaseNav || !otherNav) {
      mark("db2:unavailable");
      return;
    }

    clickElement(otherNav);
    await afterPaint();
    await sleep(150);
    if (document.querySelector<HTMLInputElement>("#datatex-collection-select")) {
      // The panel is still on screen, so this run cannot measure a return.
      const rect = document
        .querySelector<HTMLInputElement>("#datatex-collection-select")
        ?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        mark("db2:still-open");
        return;
      }
    }

    const clickedAt = performance.now();
    clickElement(databaseNav);
    markAt("db2:nav-click", clickedAt);

    const visibleSelect = () => {
      const element = findCollectionSelect();
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? element : null;
    };
    const select = await waitFor(
      visibleSelect,
      stepTimeout,
      "second panel collection selector",
    ).catch(() => null);
    if (!select) {
      mark("db2:no-panel");
      return;
    }
    await afterPaint();
    mark("db2:panel-ready");

    const rows = await waitFor(
      () => (findRows().length > 0 ? findRows() : null),
      stepTimeout,
      "second panel rows",
    ).catch(() => null);
    if (!rows) {
      mark("db2:no-rows");
      return;
    }
    await afterPaint();
    mark("db2:rows-painted", { rows: rows.length });
  };

  /**
   * Measure main-thread frame gaps while a panel open/close CSS transition
   * runs. The sampler starts before the synthetic click, includes the commit
   * frame and the transition frames, and records transitionend time when the
   * panel width/height transition completes.
   */
  const runPanelTransitions = async (stepTimeout: number) => {
    if (config?.killPanelAnim) {
      const style = document.createElement("style");
      style.textContent =
        ".sidebar-content-panel,.right-panel,.database-left-panel,.database-bottom-panel{transition:none !important}";
      document.head.appendChild(style);
    }
    const measureToggle = async (
      button: HTMLElement,
      panelSelector: string,
      cycles: number,
    ) => {
      const samples: Array<Record<string, number>> = [];
      for (let cycle = 0; cycle < cycles; cycle += 1) {
        const panel = document.querySelector<HTMLElement>(panelSelector);
        if (!panel) throw new Error(`missing transition panel ${panelSelector}`);
        const beforeOpen = panel.getAttribute("data-open");
        const transitions = new Map<string, number>();
        const onEnd = (event: Event) => {
          const transitionEvent = event as TransitionEvent;
          if (transitionEvent.target !== panel) return;
          if (transitionEvent.propertyName !== "width" && transitionEvent.propertyName !== "height") return;
          transitions.set(transitionEvent.propertyName, performance.now() - clickedAt);
        };
        let clickedAt = 0;
        panel.addEventListener("transitionend", onEnd);
        const frameTimes: number[] = [];
        let resolveDone: () => void = () => {};
        const done = new Promise<void>((resolve) => { resolveDone = resolve; });
        clickedAt = performance.now();
        const started = clickedAt;
        clickElement(button);
        const tick = (now: number) => {
          frameTimes.push(now);
          if (now - started >= 560) {
            resolveDone();
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        await Promise.race([
          done,
          sleep(stepTimeout).then(() => { throw new Error("panel transition sample timeout"); }),
        ]);
        panel.removeEventListener("transitionend", onEnd);
        const gaps = frameTimes.map((at, index) =>
          index === 0 ? at - started : at - frameTimes[index - 1],
        );
        const sorted = [...gaps].sort((a, b) => a - b);
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
        samples.push({
          cycle: cycle + 1,
          opened: beforeOpen === "true" ? 0 : 1,
          frames: gaps.length,
          firstFrameMs: Math.round((gaps[0] ?? 0) * 10) / 10,
          medianGapMs: Math.round((sorted[Math.floor(sorted.length / 2)] ?? 0) * 10) / 10,
          p95GapMs: Math.round(p95 * 10) / 10,
          maxGapMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
          over25Ms: gaps.filter((gap) => gap > 25).length,
          transitionMs: Math.round((Math.max(0, ...transitions.values())) * 10) / 10,
        });
        await sleep(700);
      }
      return samples;
    };

    const sidebarButton = document.querySelector<HTMLElement>(
      '[data-perf-target="left-sidebar-toggle"]',
    );
    const databaseButton = document.querySelector<HTMLElement>(
      '[data-perf-target="database-panel-toggle"]',
    );
    const inspectorButton = document.querySelector<HTMLElement>(
      '[data-perf-target="inspector-toggle"]',
    );
    if (!sidebarButton || !databaseButton || !inspectorButton) {
      mark("panel:transitions-unavailable");
      return;
    }

    const result: Record<string, unknown> = {};
    // Start every panel in a known state, then toggle several times.
    result.sidebar = await measureToggle(sidebarButton, ".sidebar-content-panel", 4);
    result.database = await measureToggle(databaseButton, ".database-bottom-panel", 4);
    result.right = await measureToggle(inspectorButton, ".right-panel", 4);
    mark("panel:transitions", result);
  };

  const runPanelResizeDrag = async (stepTimeout: number) => {
    const readEditor = () => {
      const rect = document.querySelector(".monaco-editor")?.getBoundingClientRect();
      return rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null;
    };
    const dragHandle = async (
      handle: HTMLElement,
      axis: "x" | "y",
      stepDelta: number,
      target: HTMLElement | null,
    ) => {
      const rect = handle.getBoundingClientRect();
      const origin = axis === "x"
        ? rect.left + rect.width / 2
        : rect.top + rect.height / 2;
      const sizeOf = (element: HTMLElement | null) => {
        if (!element) return 0;
        const bounds = element.getBoundingClientRect();
        return Math.round(axis === "x" ? bounds.width : bounds.height);
      };
      const panelStart = sizeOf(target);
      const pointerId = 11;
      const dispatch = (type: string, delta: number) => handle.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId,
          pointerType: "mouse",
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: axis === "x" ? origin + delta : origin,
          clientY: axis === "y" ? origin + delta : origin,
        }),
      );
      const editorStart = readEditor();
      const frameTimes: number[] = [];
      const editorDuring: Array<{ width: number; height: number }> = [];
      let resolveDone: () => void = () => {};
      const done = new Promise<void>((resolve) => { resolveDone = resolve; });
      const started = performance.now();
      let running = true;
      const tick = (now: number) => {
        frameTimes.push(now);
        if (!running) {
          resolveDone();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      dispatch("pointerdown", 0);
      for (let step = 1; step <= 18; step += 1) {
        dispatch("pointermove", step * stepDelta);
        await nextFrame();
        if (step % 3 === 0) {
          const sample = readEditor();
          if (sample) editorDuring.push(sample);
        }
      }
      dispatch("pointerup", 18 * stepDelta);
      await sleep(120);
      running = false;
      await Promise.race([
        done,
        sleep(stepTimeout).then(() => { throw new Error("resize drag sample timeout"); }),
      ]);
      const editorEnd = readEditor();
      const gaps = frameTimes.map((at, index) =>
        index === 0 ? at - started : at - frameTimes[index - 1],
      );
      const sorted = [...gaps].sort((a, b) => a - b);
      const widthDeltaDuring = editorStart && editorDuring.length
        ? Math.max(...editorDuring.map((s) => Math.abs(s.width - editorStart.width)))
        : 0;
      const heightDeltaDuring = editorStart && editorDuring.length
        ? Math.max(...editorDuring.map((s) => Math.abs(s.height - editorStart.height)))
        : 0;
      return {
        frames: gaps.length,
        medianGapMs: Math.round((sorted[Math.floor(sorted.length / 2)] ?? 0) * 10) / 10,
        p95GapMs: Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0) * 10) / 10,
        maxGapMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
        over25Ms: gaps.filter((gap) => gap > 25).length,
        panelStart,
        panelDuring: sizeOf(target),
        panelEnd: sizeOf(target),
        editorWidthDelta: widthDeltaDuring,
        editorHeightDelta: heightDeltaDuring,
        editorEndDelta: editorStart && editorEnd
          ? Math.max(
              Math.abs(editorEnd.width - editorStart.width),
              Math.abs(editorEnd.height - editorStart.height),
            )
          : 0,
      };
    };

    const result: Record<string, unknown> = {};
    const sidebarPanel = document.querySelector<HTMLElement>(".sidebar-content-panel");
    const sidebarHandle = sidebarPanel?.nextElementSibling;
    if (sidebarHandle instanceof HTMLElement) {
      result.sidebar = await dragHandle(
        sidebarHandle,
        "x",
        6,
        sidebarPanel,
      );
      await sleep(200);
    }

    const databaseToggle = document.querySelector<HTMLElement>(
      '[data-perf-target="database-panel-toggle"]',
    );
    const panelSize = (selector: string) => {
      const panel = document.querySelector<HTMLElement>(selector);
      if (!panel) return 0;
      const bounds = panel.getBoundingClientRect();
      return Math.max(bounds.width, bounds.height);
    };
    const databaseWasOpen = panelSize(".database-bottom-panel, .database-left-panel") > 1;
    if (databaseToggle && !databaseWasOpen) {
      clickElement(databaseToggle);
      await sleep(700);
    }
    {
      const databasePanel = document.querySelector<HTMLElement>(
        ".database-bottom-panel, .database-left-panel",
      );
      const databaseHandle = databasePanel?.previousElementSibling;
      if (databaseHandle instanceof HTMLElement) {
        const left = databasePanel?.classList.contains("database-left-panel");
        result.database = await dragHandle(
          databaseHandle,
          left ? "x" : "y",
          left ? -6 : -6,
          databasePanel ?? null,
        );
        await sleep(200);
      }
      if (databaseToggle && !databaseWasOpen) {
        clickElement(databaseToggle);
        await sleep(700);
      }
    }

    const sidebarToggle = document.querySelector<HTMLElement>(
      '[data-perf-target="left-sidebar-toggle"]',
    );
    const sidebarWasOpen = panelSize(".sidebar-content-panel") > 1;
    if (sidebarToggle && sidebarWasOpen) {
      clickElement(sidebarToggle);
      await sleep(700);
    }
    const rightPanel = document.querySelector<HTMLElement>(".right-panel");
    const rightHandle = rightPanel?.previousElementSibling;
    if (rightHandle instanceof HTMLElement && rightHandle.classList.contains("resize-handle")) {
      result.right = await dragHandle(rightHandle, "x", -6, rightPanel);
    }
    if (sidebarToggle && sidebarWasOpen) {
      clickElement(sidebarToggle);
      await sleep(700);
    }
    mark("panel:drag", result);
  };

  /**
   * Closing the sidebar and opening it again: the rail button toggles, so a
   * click on the active section closes the panel and the next one reopens it.
   * This is the path a panel kept alive outside `isOpen` is supposed to win.
   */
  const runTogglePanel = async (stepTimeout: number) => {
    const navSelector = '[data-perf-target="database-nav"]';
    const nav = document.querySelector<HTMLElement>(navSelector);
    if (!nav) {
      mark("db3:unavailable");
      return;
    }
    const visibleSelect = () => {
      const element = findCollectionSelect();
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? element : null;
    };

    clickElement(nav);
    await afterPaint();
    await sleep(150);
    if (visibleSelect()) {
      mark("db3:still-open");
      return;
    }
    mark("db3:closed");

    const reopen = document.querySelector<HTMLElement>(navSelector);
    if (!reopen) {
      mark("db3:unavailable");
      return;
    }
    const clickedAt = performance.now();
    clickElement(reopen);
    markAt("db3:nav-click", clickedAt);

    const select = await waitFor(
      visibleSelect,
      stepTimeout,
      "reopened collection selector",
    ).catch(() => null);
    if (!select) {
      mark("db3:no-panel");
      return;
    }
    await afterPaint();
    mark("db3:panel-ready");

    const rows = await waitFor(
      () => (findRows().length > 0 ? findRows() : null),
      stepTimeout,
      "reopened rows",
    ).catch(() => null);
    if (!rows) {
      mark("db3:no-rows");
      return;
    }
    await afterPaint();
    mark("db3:rows-painted", { rows: rows.length });
  };

  // Paint timing is observed before anything else so buffered entries work.
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") {
          mark("app:first-contentful-paint", { startTime: entry.startTime });
        }
      }
    }).observe({ type: "paint", buffered: true });
  } catch {
    // WebKit builds without the paint entry type; the runner falls back.
  }

  const pdfObserver = new MutationObserver(() => {
    const image = document.querySelector<HTMLImageElement>(
      'img[data-perf-target="pdf-page"]',
    );
    if (!image) return;
    mark("pdf:image");
    if (image.complete) {
      mark("pdf:image-loaded");
    } else {
      image.addEventListener("load", () => mark("pdf:image-loaded"), {
        once: true,
      });
    }
    pdfObserver.disconnect();
  });
  pdfObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  const config = await fetchConfig().catch(() => null);
  if (!config) {
    await postProbe({
      ok: false,
      error: "probe-config-unavailable",
      timeOriginEpoch: performance.timeOrigin,
      marks,
    });
    return;
  }

  const timeout = config.stepTimeoutMs ?? DEFAULT_STEP_TIMEOUT;
  const pauseMs = config.pauseMs ?? 3500;
  let error: string | null = null;
  let pdfStart = -1;
  let pdfEvents: ProbeMark[] = [];
  let pdfResizeEvents: ProbeMark[] | undefined;
  let pdfScrollEvents: ProbeMark[] | undefined;
  let pdfRefreshEvents: ProbeMark[] | undefined;
  const firstOpenPdfEvents = () =>
    events.slice(pdfStart).filter((entry) => entry.name.startsWith("pdf:"));

  const waitForPdfIdle = (since: number) => waitFor(() => {
    const renders = firstOpenPdfEvents().filter((entry) => entry.name.startsWith("pdf:render-"));
    const last = renders[renders.length - 1];
    return last && last.name !== "pdf:render-start" &&
      performance.now() - Math.max(since, last.at) >= 200 ? true : null;
  }, timeout, "PDF render queue to settle");

  const dragPdfSplitter = async (target: ProbeMark) => {
    const opening = pdfEvents.filter((entry) => entry.name === "pdf:render-start");
    if (new Set(opening.map((entry) => entry.data?.pageNumber)).size !== opening.length ||
        opening.some((entry) => entry.data?.scale !== target.data?.scale)) {
      throw new Error("Duplicate or intermediate-scale PDF requests before splitter drag");
    }
    const viewport = document.querySelector<HTMLElement>('.right-panel .pdf-viewer-scroll[data-pdf-fit="fit-width"]');
    const handle = viewport?.closest(".right-panel")?.previousElementSibling;
    const page = viewport?.querySelector<HTMLElement>(`[data-page-number="${target.data?.pageNumber}"]`);
    if (!viewport || !page || !handle?.matches(".resize-handle--vertical")) {
      throw new Error("PDF resize requires a visible fit-width PDF in a right-hand split");
    }
    const start = events.length;
    const initialWidth = viewport.offsetWidth;
    const initialPageWidth = page.getBoundingClientRect().width;
    const startX = handle.getBoundingClientRect().left;
    const pointer = (type: string, delta: number) => handle.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, isPrimary: true, pointerId: 7,
      pointerType: "mouse", button: 0, clientX: startX + delta,
    }));
    pointer("pointerdown", 0);
    for (const delta of [30, 60, 90, 120]) {
      pointer("pointermove", delta);
      await afterPaint();
    }
    // Pause longer than the debounce with the pointer still held.
    await sleep(180);
    const previewWidth = page.getBoundingClientRect().width;
    const duringDrag = events.slice(start).filter((e) => e.name === "pdf:render-start").length;
    const released = performance.now();
    pointer("pointerup", 120);
    if (duringDrag || previewWidth >= initialPageWidth || Math.abs(previewWidth - (viewport.offsetWidth - 40)) > 1) {
      throw new Error(`Unexpected PDF preview: ${initialPageWidth} → ${previewWidth} in ${viewport.offsetWidth}px, ${duringDrag} requests`);
    }
    const loaded = await waitEvent(
      (entry) => entry.name === "pdf:target-loaded" && entry.at >= released,
      timeout, "resized PDF image",
    );
    await waitForPdfIdle(loaded.at);
    pdfResizeEvents = events.slice(start).filter((entry) => entry.name.startsWith("pdf:"));
    const requests = pdfResizeEvents.filter((entry) => entry.name === "pdf:render-start");
    const completed = pdfResizeEvents.filter((entry) => entry.name === "pdf:render-end");
    if (!requests.length || requests.length !== completed.length ||
        new Set(requests.map((entry) => entry.data?.pageNumber)).size !== requests.length ||
        requests.some((entry) => entry.data?.scale !== loaded.data?.scale) ||
        Math.abs(page.getBoundingClientRect().width - previewWidth) > 1) {
      throw new Error("PDF resize did not settle at the preview size with one request per page");
    }
    mark("pdf:resize-complete", {
      initialWidth, finalWidth: viewport.offsetWidth, previewWidth, duringDrag,
      requests: requests.length, rasters: completed.filter((entry) => !entry.data?.cacheHit).length,
      releaseToLoadMs: loaded.at - released,
    });
  };

  try {
    await waitFor(
      () => document.querySelector('[data-perf-target="database-nav"]'),
      timeout,
      "database nav button",
    );
    mark("app:shell-ready");
    await afterPaint();
    mark("app:shell-painted");

    await sleep(pauseMs);

    // The PDF lives in the right panel (ResourceInspector's preview tab), which
    // starts closed and is not persisted. A user who wants the PDF opens it
    // once per session, before working in the database; measure that too, and
    // keep the panel open so the file open paints editor and PDF together.
    const inspectorToggle = await waitFor(
      () => document.querySelector<HTMLElement>('[data-perf-target="inspector-toggle"]'),
      timeout,
      "inspector toggle",
    ).catch(() => null);
    if (inspectorToggle) {
      mark("pdf:panel-click");
      clickElement(inspectorToggle);
      await waitFor(
        () => document.querySelector('[data-perf-target="inspector-panel"]'),
        timeout,
        "inspector panel",
      ).catch(() => null);
    }

    const nav = await waitFor(
      () => document.querySelector<HTMLElement>('[data-perf-target="database-nav"]'),
      timeout,
      "database nav button",
    );
    // The panel animates its width for 300 ms (App.css). That animation keeps
    // the main thread busy right after the click, so effect flushes and the
    // probe's own polls land late. Disabling it for half the runs separates the
    // animation's cost from the mount's.
    if (config.killPanelAnim) {
      const style = document.createElement("style");
      style.textContent = ".sidebar-content-panel{transition:none !important}";
      document.head.appendChild(style);
    }
    mark("db:nav-click");
    clickElement(nav);

    // The rail button toggles the sidebar, so retry if it closed it instead.
    let select: HTMLInputElement | null = null;
    for (let attempt = 0; attempt < 3 && !select; attempt += 1) {
      select = await waitFor(
        findCollectionSelect,
        attempt === 0 ? timeout : 1500,
        "collection selector",
      ).catch(() => null);
      if (!select) clickElement(nav);
    }
    if (!select) throw new Error("collection selector never appeared");
    mark("db:panel-ready");
    await afterPaint();

    clickElement(select);
    mark("db:dropdown-open");
    const option = await waitFor(
      () => findCollectionOption(config.collection),
      timeout,
      `collection option ${config.collection ?? ""}`,
    );
    mark("db:collection-click", {
      collection: config.collection ?? option.textContent ?? undefined,
    });
    clickElement(option);

    await waitFor(
      () => (findRows().length > 0 ? findRows() : null),
      timeout,
      "resource rows",
    );
    await afterPaint();
    const rows = findRows();
    mark("db:rows-painted", { rows: rows.length });

    const wanted = (config.file ?? "").toLowerCase();
    const basename = (value: string) =>
      (value.split(/[/\\]/).pop() ?? "").toLowerCase();
    const rowPath = (row: Element) => row.getAttribute("data-perf-row") ?? "";
    // Exact basename first: `endsWith` would happily pick newfile_1.tex for
    // file_1.tex, and a 0-byte file never paints a line.
    const preferred =
      (wanted ? rows.find((row) => basename(rowPath(row)) === wanted) : undefined) ??
      (wanted ? rows.find((row) => basename(rowPath(row)).includes(wanted)) : undefined) ??
      rows.find((row) => /\.tex$/i.test(rowPath(row))) ??
      rows[0];
    const path = preferred.getAttribute("data-perf-row") ?? "";
    // Independent of the app-side instrumentation: the first painted line is
    // the first non-empty editor text after the click, plus two frames. This
    // is the one metric both a cold editor and a persistent host can be
    // compared on, because neither build's mount path is assumed.
    const editorText = () =>
      document.querySelector(".monaco-editor .view-lines")?.textContent ?? "";
    const textBeforeOpen = editorText();
    pdfStart = events.length;
    mark("db:row-click", { path });
    clickElement(preferred);
    const domFirstLine = (async () => {
      const deadline = performance.now() + 5000;
      for (;;) {
        const text = editorText();
        if (text && text !== textBeforeOpen) {
          await afterPaint();
          mark("editor:first-line-dom");
          return;
        }
        if (performance.now() > deadline) return;
        await sleep(16);
      }
    })();

    await waitMark("editor:create:end", timeout).catch(() => null);
    await waitMark("editor:first-line-painted", 20000).catch(() => null);
    await domFirstLine;

    // Safety net only: if the inspector never mounted (toggle missing), open it
    // now. Once it is open, the PDF appears without any further click.
    if (!marks.some((entry) => entry.name === "pdf:inspector-mounted")) {
      const toggle = document.querySelector<HTMLElement>(
        '[data-perf-target="inspector-toggle"]',
      );
      if (toggle) {
        mark("pdf:panel-click", { fallback: true });
        clickElement(toggle);
      }
    }

    // Keep repeated requests for this open only. Allow the initial zoom
    // debounce and buffer timers to fire, and drain work already sent to Rust.
    const target = await waitFor(
      () => firstOpenPdfEvents().find((entry) => entry.name === "pdf:target-loaded") ?? null,
      timeout,
      "active PDF image at target zoom",
    ).catch((reason) => {
      if (config.requirePdf) throw reason;
      return null;
    });
    if (target) await waitForPdfIdle(target.at);
    pdfEvents = firstOpenPdfEvents();
    if (config.pdfResize && target) await dragPdfSplitter(target);

    if (config.pdfSearch) {
      const viewport = document.querySelector<HTMLElement>(".right-panel .pdf-viewer-scroll");
      if (!viewport || pdfEvents.find((e) => e.name === "pdf:document-opened")?.data?.numPages !== 100) {
        throw new Error("Expected the 100-page search fixture");
      }
      viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }));
      const input = await waitFor(() => document.querySelector<HTMLInputElement>('[data-perf-target="pdf-search"]'),
        timeout, "PDF search input");
      const steps = [];
      for (const [query, pages, hits] of [["quartz", 10, 20], ["granite", 90, 90]] as const) {
        const from = events.length;
        const typed = performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, query);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const end = await waitEvent((e) => e.name === "pdf:search-end" && e.at >= typed, timeout, "PDF search results");
        const trace = events.slice(from);
        const start = trace.find((e) => e.name === "pdf:search-start");
        if (!start || end.data?.pages !== pages || end.data?.hits !== hits) {
          throw new Error(`Incorrect PDF search results: ${JSON.stringify(end.data)}`);
        }
        await afterPaint();
        const layouts = trace.filter((e) => e.name === "pdf:layout");
        const batches = trace.filter((e) => e.name === "pdf:text-batch").length;
        if (layouts.length || batches !== (query === "quartz" ? 13 : 0)) {
          throw new Error(`Unexpected PDF search work: ${layouts.length} layouts, ${batches} batches`);
        }
        if (query === "quartz") {
          const highlights = viewport.querySelectorAll(".pdf-viewer-search-highlight");
          if (highlights.length !== 2) throw new Error("Expected two highlights on page one");
          for (const [index, shiftKey] of [[0, false], [1, false], [0, true]] as const) {
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey, bubbles: true }));
            await waitFor(() => highlights[index].hasAttribute("data-active") || null, timeout, "active hit");
          }
          const line = Array.from(viewport.querySelectorAll(".pdf-viewer-text-line"))
            .find((node) => node.textContent?.includes("quartz"));
          if (!line) throw new Error("Missing selectable PDF text");
          const range = document.createRange();
          range.selectNodeContents(line);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          if (!selection?.toString().includes("quartz")) throw new Error("Cannot select PDF text");
          selection.removeAllRanges();
        }
        steps.push({ pages, hits, indexMs: end.at - start.at, inputMs: end.at - typed,
          layouts: layouts.length, chars: layouts.reduce((n, e) => n + Number(e.data?.chars), 0),
          batches });
      }
      mark("pdf:search-complete", { steps });
    }

    if (config.pdfScroll) {
      const viewport = document.querySelector<HTMLElement>(".right-panel .pdf-viewer-scroll");
      const slot = viewport?.querySelector<HTMLElement>(".pdf-viewer-page");
      if (!viewport || !slot || !path.endsWith("/refresh-fixture.tex")) {
        throw new Error("Scroll probe requires the six-page fixture");
      }
      const stride = slot.offsetHeight + parseFloat(getComputedStyle(slot).marginBottom);
      const start = events.length;
      const steps: number[][] = [];
      for (const page of [2, 3, 4, 5, 6, 5, 4, 3, 2, 1]) {
        const from = events.length;
        const started = performance.now();
        viewport.scrollTop = page === 1 ? 0 : (page - 1) * stride + 40;
        await afterPaint();
        await waitForPdfIdle(started);
        const image = viewport.querySelector<HTMLImageElement>(`[data-page-number="${page}"] img`);
        const centre = viewport.getBoundingClientRect().top + viewport.clientHeight / 2;
        const bounds = image?.getBoundingClientRect();
        if (!image?.complete || !image.naturalWidth || !bounds || bounds.top > centre || bounds.bottom < centre) {
          throw new Error(`Missing visible image for page ${page}`);
        }
        steps.push(events.slice(from).filter((e) => e.name === "pdf:render-start")
          .map((e) => Number(e.data?.pageNumber)));
      }
      pdfScrollEvents = events.slice(start).filter((e) => e.name.startsWith("pdf:"));
      const starts = new Map(pdfScrollEvents.filter((e) => e.name === "pdf:render-start")
        .map((e) => [e.data?.id, e.at]));
      const completed = pdfScrollEvents.filter((e) => e.name === "pdf:render-end");
      if (completed.length !== starts.size || completed.some((e) => !starts.has(e.data?.id)) ||
          pdfScrollEvents.some((e) => e.name.endsWith("-error"))) {
        throw new Error("Incomplete PDF scroll trace");
      }
      const initialPages = (pdfResizeEvents ?? pdfEvents)
        .filter((e) => e.name === "pdf:render-start")
        .map((e) => Number(e.data?.pageNumber));
      const requested = [...initialPages, ...steps.flat()];
      if (requested.length !== 6 || new Set(requested).size !== 6 || steps.slice(5).some((step) => step.length)) {
        throw new Error(`Repeated PDF scroll requests: ${JSON.stringify(steps)}`);
      }
      mark("pdf:scroll-complete", {
        steps, requests: completed.length,
        rasters: completed.filter((e) => !e.data?.cacheHit).length,
        hits: completed.filter((e) => e.data?.cacheHit).length,
        ipcRoundTripMs: completed.reduce((sum, e) => sum + (e.at - starts.get(e.data?.id)!), 0),
        nativeMs: completed.reduce((sum, e) => sum + Number(e.data?.renderTimeMs), 0),
      });
    }

    if (config.recompilePath) {
      const viewport = document.querySelector<HTMLElement>(".right-panel .pdf-viewer-scroll");
      const compile = document.querySelector<HTMLButtonElement>('[data-perf-target="compile-document"]');
      const selected = events.filter((entry) => entry.name === "editor:file-selected").pop();
      if (!viewport || !compile || compile.disabled || path !== config.recompilePath ||
          selected?.data?.id !== path || !path.endsWith("/refresh-fixture.tex")) {
        throw new Error("Cannot verify active disposable TeX fixture");
      }
      const zoomAt = performance.now();
      viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
      const zoomed = await waitEvent((e) => e.name === "pdf:target-loaded" && e.at >= zoomAt,
        timeout, "custom zoom before recompile");
      await waitForPdfIdle(zoomed.at);
      const slot = viewport.querySelector<HTMLElement>(".pdf-viewer-page")!;
      viewport.scrollTop = 2 * (slot.offsetHeight + parseFloat(getComputedStyle(slot).marginBottom)) + 117;
      viewport.scrollLeft = 46;
      await afterPaint();
      await waitForPdfIdle(performance.now());
      const { scrollTop, scrollLeft } = viewport;
      const start = events.length;
      const clicked = performance.now();
      clickElement(compile);
      const opened = await waitEvent((e) => e.name === "pdf:document-opened" && e.at >= clicked,
        timeout, "recompiled PDF");
      const loaded = await waitEvent((e) => e.name === "pdf:target-loaded" && e.at >= opened.at,
        timeout, "recompiled active image");
      // Include a watcher debounce and a fallback polling interval.
      await sleep(1250);
      pdfRefreshEvents = events.slice(start).filter((e) => e.name.startsWith("pdf:"));
      const opens = pdfRefreshEvents.filter((e) => e.name === "pdf:open-invoke").length;
      const renders = pdfRefreshEvents.filter((e) => e.name === "pdf:render-start");
      const completed = pdfRefreshEvents.filter((e) => e.name === "pdf:render-end");
      const initialDoc = pdfEvents.find((e) => e.name === "pdf:document-opened")?.data?.docId;
      if (opens !== 1 || opened.data?.docId === initialDoc ||
          loaded.data?.pageNumber !== 3 || loaded.data.scale !== zoomed.data?.scale ||
          renders[0]?.data?.pageNumber !== 3 || renders.length !== completed.length ||
          renders.some((e) => e.data?.docId !== opened.data?.docId || e.data?.scale !== zoomed.data?.scale) ||
          new Set(renders.map((e) => e.data?.pageNumber)).size !== renders.length ||
          scrollLeft <= 0 || viewport.scrollLeft !== scrollLeft || viewport.scrollTop !== scrollTop ||
          pdfRefreshEvents.some((e) => e.name.endsWith("-error"))) {
        throw new Error(`PDF refresh failed: ${opens} opens, page ${loaded.data?.pageNumber}, scroll ${scrollLeft},${scrollTop} → ${viewport.scrollLeft},${viewport.scrollTop}`);
      }
      mark("pdf:refresh-complete", {
        opens, requests: renders.length, scrollTop, scrollLeft, page: loaded.data.pageNumber, scale: loaded.data.scale,
        compileToLoadMs: loaded.at - clicked, readyToLoadMs: loaded.at - opened.at,
      });
    }

    // open2 goes last so the first open's editor/PDF stages stay untouched.
    if (config.secondOpen) {
      await runSecondOpen(config, timeout);
    }

    if (config.secondPanel) {
      await runSecondPanel(timeout);
    }

    if (config.thirdPanel) {
      await runTogglePanel(timeout);
    }

    if (config.panelTransitions) {
      await runPanelTransitions(timeout);
    }

    if (config.panelResizeDrag) {
      await runPanelResizeDrag(timeout);
    }
  } catch (caught) {
    if (pdfStart >= 0 && !pdfEvents.length) pdfEvents = firstOpenPdfEvents();
    error = caught instanceof Error ? caught.message : String(caught);
    mark("probe:error", { message: error });
  }

  // The window is created hidden and shown from main.tsx; the timestamp is
  // captured there because the probe cannot observe a native window.
  const windowShownAt = (
    window as unknown as { __datatexWindowShownAt?: number }
  ).__datatexWindowShownAt;
  if (typeof windowShownAt === "number") {
    markAt("app:window-shown", windowShownAt);
  }

  mark("probe:done");

  await postProbe({
    ok: error === null,
    error,
    run: config.run,
    label: config.label,
    config,
    timeOriginEpoch: performance.timeOrigin,
    finishedAtEpoch: Date.now(),
    marks,
    pdfEvents,
    pdfResizeEvents,
    pdfScrollEvents,
    pdfRefreshEvents,
    diagnostics: {
      // The persistent host moves the editor's DOM node; these two fields say
      // whether the editor is really on screen and has rendered a line.
      editorPresent: Boolean(document.querySelector(".monaco-editor")),
      editorViewLines: document.querySelectorAll(".monaco-editor .view-line").length,
      editorText: (
        document.querySelector(".monaco-editor .view-lines")?.textContent ?? ""
      ).slice(0, 120),
      editorRect: (() => {
        const rect = document
          .querySelector(".monaco-editor")
          ?.getBoundingClientRect();
        return rect
          ? {
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              top: Math.round(rect.top),
              left: Math.round(rect.left),
            }
          : null;
      })(),
      pdfPanelText: (
        document.querySelector('[data-perf-target="inspector-panel"]')
          ?.textContent ?? ""
      ).slice(0, 300),
      pdfViewerPresent: Boolean(
        document.querySelector(".pdf-viewer-container"),
      ),
      pdfPageBoxes: document.querySelectorAll(".pdf-viewer-page").length,
    },
    meta: {
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      screen: {
        width: window.screen.width,
        height: window.screen.height,
      },
      visibilityState: document.visibilityState,
    },
  });

  await sleep(80);
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  } catch {
    // The runner terminates the process after receiving the payload.
  }
};
