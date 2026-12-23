import { useLayoutEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useResizeDrag } from "./useResizeDrag";

interface UseAppPanelResizeOptions {
  initialSidebarWidth?: number;
  initialRightPanelWidth?: number;
  initialDatabasePanelWidth?: number;
  initialDatabasePanelHeight?: number;
  initialRightPanelHeight?: number;
}

interface UseAppPanelResizeReturn {
  startResizeSidebar: (event: ReactPointerEvent<HTMLElement>) => void;
  startResizeRightPanel: (event: ReactPointerEvent<HTMLElement>) => void;
  startResizeRightPanelVertical: (event: ReactPointerEvent<HTMLElement>) => void;
  startResizeDatabase: (event: ReactPointerEvent<HTMLElement>) => void;
  startResizeDatabaseHeight: (event: ReactPointerEvent<HTMLElement>) => void;
}

interface HorizontalBounds {
  startPointer: number;
  startSize: number;
  min: number;
  max: number;
  multiplier: 1 | -1;
}

interface SidebarBounds extends HorizontalBounds {
  layout: HTMLElement | null;
  panel: HTMLElement | null;
  currentSize: number;
}

interface RightPanelBounds extends HorizontalBounds {
  layout: HTMLElement | null;
  panel: HTMLElement | null;
  currentSize: number;
}

interface DatabaseWidthBounds extends HorizontalBounds {
  layout: HTMLElement | null;
  panel: HTMLElement | null;
  currentSize: number;
}

interface VerticalBounds {
  startPointer: number;
  startSize: number;
  min: number;
  max: number;
  multiplier: 1 | -1;
}

interface DatabaseHeightBounds extends VerticalBounds {
  layout: HTMLElement | null;
  panel: HTMLElement | null;
  currentSize: number;
}

interface RightPanelVerticalBounds extends VerticalBounds {
  layout: HTMLElement | null;
  panel: HTMLElement | null;
  currentSize: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));

const setPanelSize = (property: string, value: number) => {
  document.documentElement.style.setProperty(property, `${value}px`);
};

/**
 * Drives the four top-level panel splitters without rendering App during a
 * drag. Every splitter updates only its outer panel width/height and freezes
 * heavy inner subtrees during the drag, avoiding root custom-property writes
 * and per-frame relayout across Monaco, tables, trees, and PDF canvases.
 */
export function useAppPanelResize({
  initialSidebarWidth = 300,
  initialRightPanelWidth = 600,
  initialDatabasePanelWidth = 400,
  initialDatabasePanelHeight = 300,
  initialRightPanelHeight = 420,
}: UseAppPanelResizeOptions = {}): UseAppPanelResizeReturn {
  const sidebarBoundsRef = useRef<SidebarBounds>({
    startPointer: 0,
    startSize: initialSidebarWidth,
    min: 150,
    max: 600,
    multiplier: 1,
    layout: null,
    panel: null,
    currentSize: initialSidebarWidth,
  });
  const rightPanelBoundsRef = useRef<RightPanelBounds>({
    startPointer: 0,
    startSize: initialRightPanelWidth,
    min: 300,
    max: 1200,
    multiplier: -1,
    layout: null,
    panel: null,
    currentSize: initialRightPanelWidth,
  });
  const rightPanelVerticalBoundsRef = useRef<RightPanelVerticalBounds>({
    startPointer: 0,
    startSize: initialRightPanelHeight,
    min: 150,
    max: Math.max(150, window.innerHeight * 0.8),
    multiplier: -1,
    layout: null,
    panel: null,
    currentSize: initialRightPanelHeight,
  });
  const databaseWidthBoundsRef = useRef<DatabaseWidthBounds>({
    startPointer: 0,
    startSize: initialDatabasePanelWidth,
    min: 250,
    max: 800,
    multiplier: 1,
    layout: null,
    panel: null,
    currentSize: initialDatabasePanelWidth,
  });
  const databaseHeightBoundsRef = useRef<DatabaseHeightBounds>({
    startPointer: 0,
    startSize: initialDatabasePanelHeight,
    min: 100,
    max: Math.max(100, window.innerHeight * 0.8),
    multiplier: -1,
    layout: null,
    panel: null,
    currentSize: initialDatabasePanelHeight,
  });

  useLayoutEffect(() => {
    setPanelSize("--sidebar-width", initialSidebarWidth);
    setPanelSize("--right-panel-width", initialRightPanelWidth);
    setPanelSize("--database-panel-width", initialDatabasePanelWidth);
    setPanelSize("--database-panel-height", initialDatabasePanelHeight);
    setPanelSize("--right-panel-height", initialRightPanelHeight);
  }, [
    initialSidebarWidth,
    initialRightPanelWidth,
    initialDatabasePanelWidth,
    initialDatabasePanelHeight,
    initialRightPanelHeight,
  ]);

  const sidebarDrag = useResizeDrag({
    cursor: "col-resize",
    onStart: (event) => {
      const handle = event.currentTarget;
      const panel = handle.previousElementSibling as HTMLElement | null;
      const sidebar = handle.parentElement;
      const layout = sidebar?.parentElement as HTMLElement | null;
      const splitArea = sidebar?.nextElementSibling as HTMLElement | null;
      const center =
        (splitArea?.querySelector(".app-center-panel") as HTMLElement | null) ??
        splitArea;
      if (!sidebar || !panel || !layout) return false;

      const startSize = panel.getBoundingClientRect().width;
      const centerWidth = center?.getBoundingClientRect().width ?? 300;
      sidebarBoundsRef.current = {
        startPointer: event.clientX,
        startSize,
        min: Math.min(150, startSize),
        max: Math.max(
          startSize,
          Math.min(600, Math.max(150, startSize + centerWidth - 250)),
        ),
        multiplier: 1,
        layout,
        panel,
        currentSize: startSize,
      };

      // Freeze heavy sidebar (DatabaseSidebar, GitPanel, ScrollArea) and
      // center (DatabaseView, Monaco Editor) subtrees during drag.
      layout.style.setProperty(
        "--sidebar-content-frozen-width",
        `${startSize}px`,
      );
      layout.style.setProperty(
        "--app-center-frozen-width",
        `${centerWidth}px`,
      );
      layout.setAttribute("data-sidebar-resizing", "");
      return true;
    },
    onMove: ({ clientX }) => {
      const bounds = sidebarBoundsRef.current;
      const nextSize = clamp(
        bounds.startSize +
          (clientX - bounds.startPointer) * bounds.multiplier,
        bounds.min,
        bounds.max,
      );
      bounds.currentSize = nextSize;
      bounds.panel?.style.setProperty("width", `${nextSize}px`);
    },
    onEnd: () => {
      const bounds = sidebarBoundsRef.current;
      const { layout, panel } = bounds;

      // Persist once after the drag so :root style invalidation happens once
      // instead of on every pointer-move frame.
      setPanelSize("--sidebar-width", bounds.currentSize);
      panel?.style.removeProperty("width");

      if (layout) {
        layout.removeAttribute("data-sidebar-resizing");
        layout.style.removeProperty("--sidebar-content-frozen-width");
        layout.style.removeProperty("--app-center-frozen-width");
      }

      bounds.layout = null;
      bounds.panel = null;
    },
  });

  const rightPanelDrag = useResizeDrag({
    cursor: "col-resize",
    onStart: (event) => {
      const parent = event.currentTarget.parentElement;
      const panel = event.currentTarget.nextElementSibling as HTMLElement | null;
      const center = event.currentTarget
        .previousElementSibling as HTMLElement | null;
      if (!parent || !panel) return false;

      const startSize = panel.getBoundingClientRect().width;
      const centerWidth = center?.getBoundingClientRect().width ?? 250;
      rightPanelBoundsRef.current = {
        startPointer: event.clientX,
        startSize,
        min: Math.min(300, startSize),
        max: Math.max(
          startSize,
          Math.min(1200, Math.max(300, startSize + centerWidth - 250)),
        ),
        multiplier: -1,
        layout: parent,
        panel,
        currentSize: startSize,
      };

      // Keep the expensive inspector/PDF subtree AND the center editor at their
      // current layout sizes while only the lightweight outer viewport follows
      // the pointer. Without freezing the center, Monaco/tables relayout every
      // frame as the right panel takes width from the center.
      parent.style.setProperty("--app-center-frozen-width", `${centerWidth}px`);
      parent.setAttribute("data-right-resizing", "");
      panel.style.setProperty("--right-panel-frozen-width", `${startSize}px`);
      panel.setAttribute("data-resizing", "");
      return true;
    },
    onMove: ({ clientX }) => {
      const bounds = rightPanelBoundsRef.current;
      const nextSize = clamp(
        bounds.startSize +
          (clientX - bounds.startPointer) * bounds.multiplier,
        bounds.min,
        bounds.max,
      );
      bounds.currentSize = nextSize;
      bounds.panel?.style.setProperty("width", `${nextSize}px`);
    },
    onEnd: () => {
      const bounds = rightPanelBoundsRef.current;
      const { layout, panel } = bounds;

      // Persist once after the drag. This single root write avoids global
      // per-frame invalidation and keeps the width when the panel is hidden
      // and later mounted again.
      setPanelSize("--right-panel-width", bounds.currentSize);

      if (layout) {
        layout.removeAttribute("data-right-resizing");
        layout.style.removeProperty("--app-center-frozen-width");
      }
      if (panel) {
        panel.style.removeProperty("width");
        panel.removeAttribute("data-resizing");
        panel.style.removeProperty("--right-panel-frozen-width");
      }
      bounds.layout = null;
      bounds.panel = null;
    },
  });

  const rightPanelVerticalDrag = useResizeDrag({
    cursor: "row-resize",
    onStart: (event) => {
      const layout = event.currentTarget.parentElement;
      const center = event.currentTarget
        .previousElementSibling as HTMLElement | null;
      const panel = event.currentTarget.nextElementSibling as HTMLElement | null;
      if (!layout || !center || !panel) return false;

      const rect = layout.getBoundingClientRect();
      const handleHeight = event.currentTarget.getBoundingClientRect().height;
      const centerHeight = center.clientHeight;
      const startSize = panel.getBoundingClientRect().height;
      const contentHeight =
        panel.firstElementChild?.getBoundingClientRect().height ??
        panel.clientHeight;
      rightPanelVerticalBoundsRef.current = {
        startPointer: event.clientY,
        startSize,
        min: Math.min(150, startSize),
        max: Math.max(
          startSize,
          Math.min(
            rect.height * 0.8,
            Math.max(150, rect.height - 120 - handleHeight),
          ),
        ),
        multiplier: -1,
        layout,
        panel,
        currentSize: startSize,
      };

      layout.style.setProperty(
        "--center-vertical-frozen-height",
        `${centerHeight}px`,
      );
      layout.style.setProperty(
        "--right-panel-frozen-height",
        `${contentHeight}px`,
      );
      layout.setAttribute("data-right-vertical-resizing", "");
      return true;
    },
    onMove: ({ clientY }) => {
      const bounds = rightPanelVerticalBoundsRef.current;
      const nextSize = clamp(
        bounds.startSize +
          (clientY - bounds.startPointer) * bounds.multiplier,
        bounds.min,
        bounds.max,
      );
      bounds.currentSize = nextSize;
      bounds.panel?.style.setProperty("height", `${nextSize}px`);
    },
    onEnd: () => {
      const bounds = rightPanelVerticalBoundsRef.current;
      const { layout, panel } = bounds;
      setPanelSize("--right-panel-height", bounds.currentSize);
      panel?.style.removeProperty("height");
      if (layout) {
        layout.removeAttribute("data-right-vertical-resizing");
        layout.style.removeProperty("--center-vertical-frozen-height");
        layout.style.removeProperty("--right-panel-frozen-height");
      }
      bounds.layout = null;
      bounds.panel = null;
    },
  });

  const databaseDrag = useResizeDrag({
    cursor: "col-resize",
    onStart: (event) => {
      const layout = event.currentTarget.parentElement;
      // The left layout uses row-reverse so Monaco always stays first in DOM.
      const panel = event.currentTarget.nextElementSibling as HTMLElement | null;
      const editor = event.currentTarget.previousElementSibling as HTMLElement | null;
      if (!layout || !panel) return false;

      const startSize = panel.getBoundingClientRect().width;
      const editorWidth = editor?.getBoundingClientRect().width ?? 250;
      databaseWidthBoundsRef.current = {
        startPointer: event.clientX,
        startSize,
        min: Math.min(250, startSize),
        max: Math.max(
          startSize,
          Math.min(800, Math.max(250, startSize + editorWidth - 250)),
        ),
        multiplier: 1,
        layout,
        panel,
        currentSize: startSize,
      };

      // Match the optimized right/bottom splitters: move only the lightweight
      // pane shell during drag, while the table and editor keep their starting
      // layout sizes and avoid expensive observers/reflows on every frame.
      const panelContentWidth =
        panel.firstElementChild?.getBoundingClientRect().width ??
        panel.clientWidth;
      layout.style.setProperty(
        "--database-left-content-frozen-width",
        `${panelContentWidth}px`,
      );
      layout.style.setProperty(
        "--database-left-editor-frozen-width",
        `${editorWidth}px`,
      );
      layout.setAttribute("data-resizing", "");
      return true;
    },
    onMove: ({ clientX }) => {
      const bounds = databaseWidthBoundsRef.current;
      const nextSize = clamp(
        bounds.startSize +
          (clientX - bounds.startPointer) * bounds.multiplier,
        bounds.min,
        bounds.max,
      );
      bounds.currentSize = nextSize;
      bounds.panel?.style.setProperty("width", `${nextSize}px`);
    },
    onEnd: () => {
      const bounds = databaseWidthBoundsRef.current;
      const { layout, panel } = bounds;

      setPanelSize("--database-panel-width", bounds.currentSize);
      panel?.style.removeProperty("width");

      if (layout) {
        layout.removeAttribute("data-resizing");
        layout.style.removeProperty("--database-left-content-frozen-width");
        layout.style.removeProperty("--database-left-editor-frozen-width");
      }

      bounds.layout = null;
      bounds.panel = null;
    },
  });

  const databaseHeightDrag = useResizeDrag({
    cursor: "row-resize",
    onStart: (event) => {
      const layout = event.currentTarget.parentElement;
      const editor = event.currentTarget
        .previousElementSibling as HTMLElement | null;
      const panel = event.currentTarget.nextElementSibling as HTMLElement | null;
      if (!layout || !editor || !panel) return false;

      const rect = layout.getBoundingClientRect();
      const handleHeight = event.currentTarget.getBoundingClientRect().height;
      const editorHeight = editor.clientHeight;
      const startSize = panel.getBoundingClientRect().height;
      const contentHeight =
        panel.firstElementChild?.getBoundingClientRect().height ??
        panel.clientHeight;
      databaseHeightBoundsRef.current = {
        startPointer: event.clientY,
        startSize,
        min: Math.min(100, startSize),
        max: Math.max(
          startSize,
          Math.min(
            rect.height * 0.8,
            Math.max(100, rect.height - 100 - handleHeight),
          ),
        ),
        multiplier: -1,
        layout,
        panel,
        currentSize: startSize,
      };

      // Monaco, the full database table and the graph view all observe their
      // container size. Keep both expensive subtrees at their starting
      // dimensions while only the lightweight outer split follows the drag.
      layout.style.setProperty(
        "--database-editor-frozen-height",
        `${editorHeight}px`,
      );
      layout.style.setProperty(
        "--database-content-frozen-height",
        `${contentHeight}px`,
      );
      layout.setAttribute("data-resizing", "");
      return true;
    },
    onMove: ({ clientY }) => {
      const bounds = databaseHeightBoundsRef.current;
      const nextSize = clamp(
        bounds.startSize +
          (clientY - bounds.startPointer) * bounds.multiplier,
        bounds.min,
        bounds.max,
      );
      bounds.currentSize = nextSize;
      bounds.panel?.style.setProperty("height", `${nextSize}px`);
    },
    onEnd: () => {
      const bounds = databaseHeightBoundsRef.current;
      const { layout, panel } = bounds;

      // Persist once after the drag, then release the frozen descendants for
      // one final Monaco/table/graph layout at the committed height.
      setPanelSize("--database-panel-height", bounds.currentSize);
      panel?.style.removeProperty("height");

      if (layout) {
        layout.removeAttribute("data-resizing");
        layout.style.removeProperty("--database-editor-frozen-height");
        layout.style.removeProperty("--database-content-frozen-height");
      }

      bounds.layout = null;
      bounds.panel = null;
    },
  });

  return {
    startResizeSidebar: sidebarDrag.startResizing,
    startResizeRightPanel: rightPanelDrag.startResizing,
    startResizeRightPanelVertical: rightPanelVerticalDrag.startResizing,
    startResizeDatabase: databaseDrag.startResizing,
    startResizeDatabaseHeight: databaseHeightDrag.startResizing,
  };
}
