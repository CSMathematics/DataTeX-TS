import {
  useState,
  useCallback,
  memo,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
} from "react";
import { useTranslation } from "react-i18next";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import {
  Group,
  ActionIcon,
  Tooltip,
  Text,
  TextInput,
  Box,
  Select,
  Skeleton,
  ScrollArea,
  Divider,
  Button,
  Stack,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowsHorizontal,
  IconArrowsLeftRight,
  IconArrowsVertical,
  IconBookmarks,
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconDownload,
  IconLink,
  IconMaximize,
  IconMinimize,
  IconPhoto,
  IconPrinter,
  IconRotateClockwise,
  IconSearch,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { LoadingState, EmptyState } from "../ui";
import { debugLog } from "../../utils/debugLogger";
import { markPerf } from "../../services/perfMarks";
import {
  getPdfiumRendererStatus,
  type PdfiumRendererStatus,
} from "../../services/pdfiumPrewarm";
import { useSettingsStore } from "../../stores/settingsStore";
import { setAppFullscreen } from "../../i18n";
import {
  createPdfRenderQueue,
  type CancellableRender,
  type PdfiumRenderPageRequest,
} from "../../services/pdfRenderQueue";
import {
  buildTextLines,
  clearPdfPageLayoutCache,
  fetchPdfPageLayout,
  normalizeSearchText,
  pageTextMatches,
  parseAnnotationRects,
  rotatePagePoint,
  type PdfiumPageTextResponse,
} from "./pdfTextLayout";
import { createPdfSearchIndex, type SearchMatch } from "./pdfSearch";
import {
  clampScale,
  fitScale,
  isFitMode,
  observePdfViewport,
  PAGE_PADDING,
  ZOOM_SETTLE_MS,
  type FitMode,
  type ZoomMode,
} from "./pdfViewport";

// Constants for virtual scrolling
const PAGE_BUFFER = 1; // Number of pages to pre-render above/below the active page
const PAGE_GAP = 20;
const DEFAULT_PAGE_WIDTH = 595; // A4 width in points (approximate)
const DEFAULT_PAGE_HEIGHT = 842; // A4 height in points (approximate)
const PDFIUM_SUPERSAMPLING = 1.5;
const MIN_PDFIUM_DEVICE_PIXEL_RATIO = 1.5;
const MAX_PDFIUM_DEVICE_PIXEL_RATIO = 2;
const THUMBNAIL_WIDTH = 92;
const THUMBNAIL_PADDING = 8;
const THUMBNAIL_ROW_EXTRA = 46;

export interface PdfViewerAnnotation {
  id: string;
  page: number;
  annotation_kind?: string;
  color?: string | null;
  rects?: unknown;
  selected_text?: string | null;
  comment?: string | null;
}

export interface PdfViewMemory {
  zoom?: Exclude<ZoomMode, "custom"> | number;
  bookmark?: ReturnType<typeof viewportBookmark>;
}

export interface PdfViewLink {
  scroll?: (fraction: number) => void;
  zoom?: (value: NonNullable<PdfViewMemory["zoom"]>) => void;
}

interface PdfViewerContainerProps {
  pdfPath?: string | null;
  onPageCount?: (pages: number) => void;
  /** Logical document identity when each preview revision has a new path. */
  documentKey?: string;
  /** Owned by the preview, so switching documents can release the native viewer. */
  viewMemory?: PdfViewMemory;
  comparison?: { self: PdfViewLink; peer: PdfViewLink };
  pdfUrl: string | null;
  isVisible?: boolean;
  workspaceSplit?: "x" | "y";
  onWorkspaceSplit?: () => void;
  annotations?: PdfViewerAnnotation[];
  onSyncTexInverse?: (page: number, x: number, y: number) => void;
  syncTexCoords?: {
    page: number;
    x: number;
    y: number;
    requestId?: number;
  } | null;
}

interface PageRange {
  start: number;
  end: number;
  firstVisible: number;
  lastVisible: number;
}

interface PdfOutlineItem {
  id: string;
  title: string;
  page: number | null;
  depth: number;
}

type PdfSidePanel = "thumbnails" | "outline" | null;

interface PdfiumPageSize {
  width: number;
  height: number;
}

export interface PdfiumOpenDocumentResponse {
  docId: string;
  path: string;
  versionKey: string;
  numPages: number;
  pageSizes: PdfiumPageSize[];
  cacheDir: string;
  openTimeMs: number;
  cacheHit: boolean;
}

interface PdfiumRenderPageResponse {
  docId: string;
  pageNumber: number;
  imagePath: string;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  renderTimeMs: number;
  pageLoadTimeMs: number;
  rasterTimeMs: number;
  encodeTimeMs: number;
  cacheHit: boolean;
  probe?: { id: number; receivedAt: number; scale: number };
}

interface PdfiumOutlineResponse {
  docId: string;
  items: PdfOutlineItem[];
}

interface PdfViewerError {
  key: string;
  message?: string;
}

interface PdfRenderMetric {
  backend: "pdfium";
  pageNumber: number;
  totalTimeMs: number;
  nativeTimeMs?: number;
  pageLoadTimeMs?: number;
  rasterTimeMs?: number;
  encodeTimeMs?: number;
  cacheHit?: boolean;
  probe?: { id: number; receivedAt: number; scale: number };
}

const EMPTY_PAGE_RANGE: PageRange = { start: 1, end: 0, firstVisible: 1, lastVisible: 0 };

// One shared scheduler so active pages, buffer pages and thumbnails do not
// pile up in front of the native renderer lock.
// Only retain response metadata (including JPEG paths), never image buffers.
const RECENT_PDF_RENDERS = 32;
let renderSequence = 0;
const pdfRenderQueue = createPdfRenderQueue<PdfiumRenderPageResponse>((request) => {
  // Observe actual IPC calls, including native work that finishes after the
  // requesting component has unmounted. A cancelled waiting job never gets here.
  const id = import.meta.env.VITE_PERF_PROBE === "1" ? ++renderSequence : 0;
  if (id) markPerf("pdf:render-start", { id, ...request });
  const task = invoke<PdfiumRenderPageResponse>("pdfium_render_page_cmd", { request });
  if (!id) return task;

  return task.then(
    (response) => {
      const receivedAt = performance.now();
      markPerf("pdf:render-end", {
        id,
        cacheHit: response.cacheHit,
        renderTimeMs: response.renderTimeMs,
        pageLoadTimeMs: response.pageLoadTimeMs,
        rasterTimeMs: response.rasterTimeMs,
        encodeTimeMs: response.encodeTimeMs,
        width: response.width,
        height: response.height,
      });
      return { ...response, probe: { id, receivedAt, scale: request.scale } };
    },
    (error) => {
      markPerf("pdf:render-error", { id });
      throw error;
    },
  );
}, RECENT_PDF_RENDERS);
const RENDER_PRIORITY_ACTIVE = 0;
const RENDER_PRIORITY_BUFFER = 1;
const RENDER_PRIORITY_THUMBNAIL = 2;

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200];

const getPdfiumDevicePixelRatio = () => {
  const displayPixelRatio = window.devicePixelRatio || 1;
  return Math.min(
    MAX_PDFIUM_DEVICE_PIXEL_RATIO,
    Math.max(
      MIN_PDFIUM_DEVICE_PIXEL_RATIO,
      displayPixelRatio * PDFIUM_SUPERSAMPLING,
    ),
  );
};

const safeDecodeURIComponent = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const clampPage = (page: number, numPages: number) =>
  Math.max(1, Math.min(page, Math.max(1, numPages)));

const lastPageStorageKey = (pdfPath: string) =>
  `datatex-pdf-last-page:${pdfPath}`;

export const releaseDocument = (docId: string) => {
  pdfRenderQueue.clearDocument(docId);
  clearPdfPageLayoutCache(docId);
  void invoke("pdfium_close_document_cmd", { docId }).catch(() => {});
};

const getViewportPageRange = (
  scrollTop: number,
  viewportHeight: number,
  rowStride: number,
  numPages: number,
): PageRange => {
  if (numPages <= 0 || rowStride <= 0) return EMPTY_PAGE_RANGE;

  const firstVisible = clampPage(
    Math.floor(Math.max(0, scrollTop - PAGE_PADDING) / rowStride) + 1,
    numPages,
  );
  const viewportEnd = Math.max(
    0,
    scrollTop + Math.max(1, viewportHeight) - PAGE_PADDING - 1,
  );
  const lastVisible = clampPage(
    Math.floor(viewportEnd / rowStride) + 1,
    numPages,
  );

  return {
    start: Math.max(1, firstVisible - PAGE_BUFFER),
    end: Math.min(numPages, Math.max(firstVisible, lastVisible) + PAGE_BUFFER),
    firstVisible,
    lastVisible,
  };
};

const getCurrentViewportPage = (
  scrollTop: number,
  viewportHeight: number,
  scrollHeight: number,
  rowStride: number,
  numPages: number,
) => {
  if (numPages <= 1 || scrollTop <= 1) return 1;
  if (scrollTop + viewportHeight >= scrollHeight - 1) return numPages;

  // Never look farther than half a row ahead. A viewport-relative-only probe
  // skips pages when several small pages fit at low zoom.
  const probeDistance = Math.min(viewportHeight * 0.4, rowStride * 0.5);
  return clampPage(
    Math.floor(
      Math.max(0, scrollTop + probeDistance - PAGE_PADDING) / rowStride,
    ) + 1,
    numPages,
  );
};

const viewportBookmark = (
  page: number,
  { top, left, stride }: { top: number; left: number; stride: number },
  pageCount: number,
) => ({
  page: clampPage(page, pageCount),
  offset: top === 0 ? null : (top - PAGE_PADDING - (page - 1) * stride) / stride,
  left,
});

// Memoized toolbar - completely stable, only updates via props
const PdfToolbar = memo(
  ({
    currentPage,
    numPages,
    scale,
    zoomMode,
    renderMetric,
    isSearchOpen,
    isFullscreen,
    sidePanel,
    syncTexEnabled,
    canInvertSyncTex,
    splitVertical,
    onPageChange,
    onZoomIn,
    onZoomOut,
    onScaleChange,
    onFitToWidth,
    onFitToPage,
    onRotateClockwise,
    onToggleSearch,
    onToggleSidePanel,
    onToggleFullscreen,
    onToggleSyncTex,
    onToggleSplitView,
    onDownload,
    onPrint,
    onCopyPageText,
    onCopyPageLink,
    onExportPageImage,
  }: {
    currentPage: number;
    numPages: number;
    scale: number;
    zoomMode: ZoomMode;
    renderMetric: PdfRenderMetric | null;
    isSearchOpen: boolean;
    isFullscreen: boolean;
    sidePanel: PdfSidePanel;
    syncTexEnabled: boolean;
    canInvertSyncTex: boolean;
    splitVertical: boolean;
    onPageChange: (page: number) => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onScaleChange: (scale: number) => void;
    onFitToWidth: () => void;
    onFitToPage: () => void;
    onRotateClockwise: () => void;
    onToggleSearch: () => void;
    onToggleSidePanel: (panel: Exclude<PdfSidePanel, null>) => void;
    onToggleFullscreen: () => void;
    onToggleSyncTex: () => void;
    onToggleSplitView: () => void;
    onDownload: () => void;
    onPrint: () => void;
    onCopyPageText: () => void;
    onCopyPageLink: () => void;
    onExportPageImage: () => void;
  }) => {
    const { t } = useTranslation();
    // While the user types, the select shows the query; otherwise it falls back
    // to the label of the current scale. `value` alone is not enough: a scale
    // without a preset (140% after "fit to width") matched "125" through the
    // default fuzzy search and the field kept showing 100%.
    const [zoomSearch, setZoomSearch] = useState<string | null>(null);
    const zoomValue = String(Math.round(scale * 100));
    // A fitted scale is usually not a preset (83%), so the current value gets
    // its own entry; otherwise the select has no label to show for it.
    const zoomData = useMemo(
      () => [
        { value: "width", label: t("pdfViewer.toolbar.fitWidth") },
        { value: "page", label: t("pdfViewer.toolbar.fitPage") },
        { value: "actual", label: t("pdfViewer.toolbar.actualSize") },
        ...ZOOM_PRESETS.map((percent) => ({
          value: String(percent),
          label: `${percent}%`,
        })),
        ...(ZOOM_PRESETS.includes(Number(zoomValue))
          ? []
          : [{ value: zoomValue, label: `${zoomValue}%` }]),
      ],
      [t, zoomValue],
    );
    const isTypedZoom = zoomSearch !== null && zoomSearch !== zoomValue;
    const handlePageInput = useCallback(
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          const value = parseInt((e.target as HTMLInputElement).value, 10);
          if (!isNaN(value) && value >= 1 && value <= numPages) {
            onPageChange(value);
          }
        }
      },
      [numPages, onPageChange],
    );

    const toggleButton = (
      active: boolean,
      label: string,
      onClick: () => void,
      icon: React.ReactNode,
      disabled = false,
    ) => (
      <Tooltip label={label}>
        <ActionIcon
          variant={active ? "light" : "subtle"}
          color={active ? "blue" : "gray"}
          size="xs"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onClick={onClick}
        >
          {icon}
        </ActionIcon>
      </Tooltip>
    );

    return (
      <Group
        role="toolbar"
        aria-label={t("pdfViewer.toolbar.label")}
        justify="space-between"
        gap={4}
        px={6}
        py={4}
        wrap="nowrap"
        className="pdf-viewer-toolbar"
        bg="var(--mantine-color-default)"
        style={{
          borderBottom: "1px solid var(--mantine-color-default-border)",
          flexShrink: 0,
          overflowX: "auto",
        }}
      >
        {/* Zoom - the primary control group, so it has the fastest access */}
        <Group gap={4} wrap="nowrap" className="pdf-toolbar-group">
          <Tooltip label={t("pdfViewer.toolbar.zoomOut")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.zoomOut")}
              onClick={onZoomOut}
            >
              <IconZoomOut size={16} />
            </ActionIcon>
          </Tooltip>
          <Select
            size="xs"
            w={88}
            // Data values are percentages, so a 140% scale must yield "140":
            // the label only looked right because the search was fuzzy and
            // matched "125" for "140".
            searchable
            // During a fit the scale is a fraction (0.8333) that lands between
            // the presets, so the field gets the rounded percentage; the search
            // value above keeps the typed query until the scale catches up.
            {...(isTypedZoom ? { searchValue: zoomSearch as string } : {})}
            value={zoomValue}
            aria-label={t("pdfViewer.toolbar.zoomLevel")}
            onSearchChange={setZoomSearch}
            onChange={(val) => {
              setZoomSearch(null);
              if (val === "width") onFitToWidth();
              else if (val === "page") onFitToPage();
              else if (val === "actual") onScaleChange(1);
              else if (val) onScaleChange(parseInt(val, 10) / 100);
            }}
            data={zoomData}
            styles={{ input: { textAlign: "center" } }}
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
          />
          <Tooltip label={t("pdfViewer.toolbar.zoomIn")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.zoomIn")}
              onClick={onZoomIn}
            >
              <IconZoomIn size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>

        {/* Navigation */}
        <Group gap={4} wrap="nowrap" className="pdf-toolbar-group">
          {toggleButton(
            sidePanel === "thumbnails",
            t("pdfViewer.toolbar.thumbnails"),
            () => onToggleSidePanel("thumbnails"),
            <IconPhoto size={16} />,
          )}
          {toggleButton(
            sidePanel === "outline",
            t("pdfViewer.toolbar.outline"),
            () => onToggleSidePanel("outline"),
            <IconBookmarks size={16} />,
          )}
          <Tooltip label={t("pdfViewer.toolbar.previousPage")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.previousPage")}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
            >
              <IconArrowLeft size={16} />
            </ActionIcon>
          </Tooltip>
          <Group gap={4}>
            <TextInput
              size="xs"
              w={36}
              value={currentPage}
              aria-label={t("pdfViewer.toolbar.pageOf", {
                current: currentPage,
                total: numPages,
              })}
              onKeyDown={handlePageInput}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!isNaN(val)) onPageChange(val);
              }}
              styles={{ input: { textAlign: "center", padding: "0 4px" } }}
            />
            <Text size="xs" c="dimmed">
              / {numPages}
            </Text>
          </Group>
          <Tooltip label={t("pdfViewer.toolbar.nextPage")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.nextPage")}
              onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
              disabled={currentPage >= numPages}
            >
              <IconArrowRight size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>

        {/* View: fit modes, rotation, full screen */}
        <Group gap={4} wrap="nowrap" className="pdf-toolbar-group">
          <Tooltip label={t("pdfViewer.toolbar.fitWidth")}>
            <ActionIcon
              variant={zoomMode === "fit-width" ? "light" : "subtle"}
              color={zoomMode === "fit-width" ? "blue" : "gray"}
              aria-pressed={zoomMode === "fit-width"}
              size="xs"
              className="pdf-toolbar-compact-hidden"
              aria-label={t("pdfViewer.toolbar.fitWidth")}
              onClick={onFitToWidth}
              disabled={numPages === 0}
            >
              <IconArrowsHorizontal size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pdfViewer.toolbar.fitPage")}>
            <ActionIcon
              variant={zoomMode === "fit-page" ? "light" : "subtle"}
              color={zoomMode === "fit-page" ? "blue" : "gray"}
              aria-pressed={zoomMode === "fit-page"}
              size="xs"
              className="pdf-toolbar-compact-hidden"
              aria-label={t("pdfViewer.toolbar.fitPage")}
              onClick={onFitToPage}
              disabled={numPages === 0}
            >
              <IconArrowsVertical size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pdfViewer.toolbar.rotateClockwise")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              className="pdf-toolbar-compact-hidden"
              aria-label={t("pdfViewer.toolbar.rotateClockwise")}
              onClick={onRotateClockwise}
            >
              <IconRotateClockwise size={16} />
            </ActionIcon>
          </Tooltip>
          {toggleButton(
            isFullscreen,
            isFullscreen
              ? t("pdfViewer.toolbar.exitFullscreen")
              : t("pdfViewer.toolbar.fullscreen"),
            onToggleFullscreen,
            isFullscreen ? (
              <IconMinimize size={16} />
            ) : (
              <IconMaximize size={16} />
            ),
          )}
        </Group>

        {/* Actions */}
        <Group gap={4} wrap="nowrap" className="pdf-toolbar-group">
          {renderMetric && (
            <Tooltip
              label={
                renderMetric.cacheHit
                  ? t("pdfViewer.performance.tooltipCached", {
                      page: renderMetric.pageNumber,
                      milliseconds: renderMetric.totalTimeMs,
                      native: renderMetric.nativeTimeMs ?? 0,
                      pageLoad: renderMetric.pageLoadTimeMs ?? 0,
                      raster: renderMetric.rasterTimeMs ?? 0,
                      encode: renderMetric.encodeTimeMs ?? 0,
                    })
                  : t("pdfViewer.performance.tooltip", {
                      page: renderMetric.pageNumber,
                      milliseconds: renderMetric.totalTimeMs,
                      native: renderMetric.nativeTimeMs ?? 0,
                      pageLoad: renderMetric.pageLoadTimeMs ?? 0,
                      raster: renderMetric.rasterTimeMs ?? 0,
                      encode: renderMetric.encodeTimeMs ?? 0,
                    })
              }
            >
              <Text
                size="xs"
                c={renderMetric.cacheHit ? "teal" : "dimmed"}
                style={{
                  whiteSpace: "nowrap",
                  fontSize: 10,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {t(
                  renderMetric.cacheHit
                    ? "pdfViewer.performance.chipCached"
                    : "pdfViewer.performance.chip",
                  {
                    page: renderMetric.pageNumber,
                    milliseconds: renderMetric.totalTimeMs,
                  },
                )}
              </Text>
            </Tooltip>
          )}
          <Tooltip label={t("pdfViewer.toolbar.copyPageText")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.copyPageText")}
              onClick={onCopyPageText}
              disabled={numPages === 0}
            >
              <IconCopy size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pdfViewer.toolbar.copyPageLink")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.copyPageLink")}
              onClick={onCopyPageLink}
            >
              <IconLink size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pdfViewer.toolbar.exportPageImage")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              aria-label={t("pdfViewer.toolbar.exportPageImage")}
              onClick={onExportPageImage}
              disabled={numPages === 0}
            >
              <IconPhoto size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={t(
              splitVertical
                ? "pdfViewer.toolbar.splitHorizontal"
                : "pdfViewer.toolbar.splitVertical",
            )}
          >
            <ActionIcon
              variant={splitVertical ? "light" : "subtle"}
              color={splitVertical ? "blue" : "gray"}
              size="xs"
              aria-label={t(
                splitVertical
                  ? "pdfViewer.toolbar.splitHorizontal"
                  : "pdfViewer.toolbar.splitVertical",
              )}
              aria-pressed={splitVertical}
              onClick={onToggleSplitView}
            >
              {splitVertical ? (
                <IconArrowsHorizontal size={16} />
              ) : (
                <IconArrowsVertical size={16} />
              )}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("pdfViewer.toolbar.toggleSyncTex")}>
            <ActionIcon
              variant={syncTexEnabled && canInvertSyncTex ? "light" : "subtle"}
              color={syncTexEnabled && canInvertSyncTex ? "blue" : "gray"}
              size="xs"
              aria-label={t("pdfViewer.toolbar.toggleSyncTex")}
              aria-pressed={syncTexEnabled}
              onClick={onToggleSyncTex}
              disabled={!canInvertSyncTex}
            >
              <IconArrowsLeftRight size={16} />
            </ActionIcon>
          </Tooltip>
          {toggleButton(
            isSearchOpen,
            t("pdfViewer.toolbar.search"),
            onToggleSearch,
            <IconSearch size={16} />,
          )}
          <Tooltip label={t("common.download")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              className="pdf-toolbar-optional"
              aria-label={t("common.download")}
              onClick={onDownload}
            >
              <IconDownload size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t("common.print")}>
            <ActionIcon
              variant="subtle"
              color="var(--app-text-muted)"
              size="xs"
              className="pdf-toolbar-optional"
              aria-label={t("common.print")}
              onClick={onPrint}
            >
              <IconPrinter size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
    );
  },
);

PdfToolbar.displayName = "PdfToolbar";

// Main container component
export const PdfViewerContainer = memo(
  ({
    pdfPath,
    onPageCount,
    documentKey = pdfPath ?? undefined,
    viewMemory,
    comparison,
    pdfUrl,
    isVisible = true,
    workspaceSplit,
    onWorkspaceSplit,
    annotations,
    onSyncTexInverse,
    syncTexCoords,
  }: PdfViewerContainerProps) => {
    const { t } = useTranslation();
    const scrollSync = useSettingsStore(
      (state) => state.settings.pdfViewer.scrollSync,
    );
    const defaultZoomSetting = useSettingsStore(
      (state) => state.settings.pdfViewer.defaultZoom,
    );
    const syncTexHighlight = useSettingsStore(
      (state) => state.settings.pdfViewer.syncTexHighlight !== false,
    );
    const splitViewMode = useSettingsStore(
      (state) => state.settings.pdfViewer.splitViewMode ?? "horizontal",
    );
    const updatePdfViewerSetting = useSettingsStore(
      (state) => state.updatePdfViewerSetting,
    );
    const [numPages, setNumPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [zoomMode, setZoomMode] = useState<ZoomMode>("actual");
    const [scale, setScale] = useState(1.0);
    // null means the initial page and viewport have not been measured together.
    const [committedScale, setCommittedScale] = useState<number | null>(null);
    const [viewportMeasured, setViewportMeasured] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<PdfViewerError | null>(null);
    const [pageDimensions, setPageDimensions] = useState<{
      width: number;
      height: number;
    } | null>(null);
    const [visibleRange, setVisibleRange] =
      useState<PageRange>(EMPTY_PAGE_RANGE);
    const [rotation, setRotation] = useState(0);
    const [pdfiumStatus, setPdfiumStatus] =
      useState<PdfiumRendererStatus | null>(null);
    const [pdfiumDocument, setPdfiumDocument] =
      useState<PdfiumOpenDocumentResponse | null>(null);
    const [pdfiumOpenError, setPdfiumOpenError] = useState<string | null>(null);
    const [renderMetric, setRenderMetric] = useState<PdfRenderMetric | null>(
      null,
    );
    const [openRetryKey, setOpenRetryKey] = useState(0);
    const [sidePanel, setSidePanel] = useState<PdfSidePanel>(null);
    const [isSearchOpen, setSearchOpen] = useState(false);
    const [isFullscreen, setFullscreen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
    // A repeat visit to the only hit must scroll back to it, too.
    const [searchVisit, setSearchVisit] = useState<{ hit: number } | null>(null);
    const activeHit = searchVisit?.hit ?? -1;
    const pendingSearchStep = useRef<1 | -1 | null>(null);
    const [searchIndexingPage, setSearchIndexingPage] = useState<number | null>(
      null,
    );
    const [outlineItems, setOutlineItems] = useState<PdfOutlineItem[]>([]);
    const [outlineLoading, setOutlineLoading] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const currentPageRef = useRef(currentPage);
    const numPagesRef = useRef(numPages);
    const scrollFrameRef = useRef<number | null>(null);
    const syncedTop = useRef<number | null>(null);
    const rowStrideRef = useRef(DEFAULT_PAGE_HEIGHT + PAGE_GAP);
    const appliedRowStrideRef = useRef(DEFAULT_PAGE_HEIGHT + PAGE_GAP);
    const resizeFocusRef = useRef<number | null>(null);
    const lastSyncCoordsRef = useRef<string | null>(null);
    const pendingRestoreRef = useRef<{
      page: number;
      offset: number | null;
      left: number;
    } | null>(null);
    const pendingScrollLeftRef = useRef<number | null>(null);
    const lastViewportRef = useRef({ top: 0, left: 0, stride: 1 });
    const searchInputRef = useRef<HTMLInputElement>(null);
    const activeDocIdRef = useRef<string | null>(null);
    const defaultZoomRef = useRef(defaultZoomSetting);
    defaultZoomRef.current = defaultZoomSetting;

    useEffect(() => {
      markPerf("pdf:viewer-mount");
    }, []);
    const documentIdentityRef = useRef({ url: pdfUrl, generation: 1 });
    const loadedDocumentGenerationRef = useRef(0);

    if (documentIdentityRef.current.url !== pdfUrl) {
      documentIdentityRef.current = {
        url: pdfUrl,
        generation: documentIdentityRef.current.generation + 1,
      };
    }
    const documentGeneration = documentIdentityRef.current.generation;

    // The initial fit commits both values at once. Only subsequent user zoom
    // changes need to wait for a burst of input to finish.
    const layoutReady = committedScale !== null;
    const canRender = layoutReady && viewportMeasured && isVisible;
    const renderScale = committedScale ?? scale;
    const commitScale = useCallback((value: number) => {
      const next = clampScale(value);
      setScale(next);
      setCommittedScale(next);
    }, []);

    useEffect(() => {
      if (!layoutReady || scale === renderScale) return;
      const timer = window.setTimeout(() => setCommittedScale(scale), ZOOM_SETTLE_MS);
      return () => window.clearTimeout(timer);
    }, [layoutReady, scale, renderScale]);
    const [debouncedSearchQuery] = useDebouncedValue(searchQuery.trim(), 250);
    const query = canRender && isSearchOpen && searchQuery.trim() === debouncedSearchQuery &&
      loadedDocumentGenerationRef.current === documentGeneration &&
      debouncedSearchQuery.length >= 2 ? normalizeSearchText(debouncedSearchQuery) : "";
    const searchIndex = useMemo(() => pdfiumDocument
      ? createPdfSearchIndex(pdfiumDocument.docId, pdfiumDocument.numPages)
      : null, [pdfiumDocument]);
    const isQuarterTurn = rotation % 180 !== 0;
    const canUsePdfium = Boolean(pdfPath && pdfiumStatus?.available === true);
    const isPdfiumActive = Boolean(canUsePdfium && pdfiumDocument);

    // Mixed-size documents need one slot size for the virtual scroll math.
    // Use the largest page so no page is clipped; each page keeps its own
    // aspect ratio inside its slot.
    const maxPageSize = useMemo(() => {
      const sizes = pdfiumDocument?.pageSizes;
      if (sizes && sizes.length > 0) {
        let width = 0;
        let height = 0;
        for (const size of sizes) {
          const pageWidth = isQuarterTurn ? size.height : size.width;
          const pageHeight = isQuarterTurn ? size.width : size.height;
          if (pageWidth > width) width = pageWidth;
          if (pageHeight > height) height = pageHeight;
        }
        return { width, height };
      }
      const fallbackWidth = pageDimensions?.width ?? DEFAULT_PAGE_WIDTH;
      const fallbackHeight = pageDimensions?.height ?? DEFAULT_PAGE_HEIGHT;
      return {
        width: isQuarterTurn ? fallbackHeight : fallbackWidth,
        height: isQuarterTurn ? fallbackWidth : fallbackHeight,
      };
    }, [isQuarterTurn, pageDimensions, pdfiumDocument]);

    const estimatedPageHeight = maxPageSize.height * renderScale;

    const rowStride = estimatedPageHeight + PAGE_GAP;
    currentPageRef.current = currentPage;
    numPagesRef.current = numPages;
    rowStrideRef.current = rowStride;

    const applyViewport = useCallback(
      (
        container: HTMLDivElement,
        totalPages = numPagesRef.current,
        updateCurrentPage = true,
      ) => {
        const stride = rowStrideRef.current;
        if (totalPages <= 0 || stride <= 0) {
          setVisibleRange((previous) =>
            previous.end === 0 ? previous : EMPTY_PAGE_RANGE,
          );
          return;
        }

        // A kept-mounted tab may report zero offsets while display:none.
        if (!container.clientHeight || !container.clientWidth) return;
        lastViewportRef.current = {
          top: container.scrollTop,
          left: container.scrollLeft,
          stride,
        };
        const nextRange = getViewportPageRange(
          container.scrollTop,
          container.clientHeight,
          stride,
          totalPages,
        );
        setVisibleRange((previous) =>
          previous.firstVisible === nextRange.firstVisible && previous.lastVisible === nextRange.lastVisible &&
          previous.start === nextRange.start && previous.end === nextRange.end
            ? previous
            : nextRange,
        );

        if (!updateCurrentPage) return;
        const nextPage = getCurrentViewportPage(
          container.scrollTop,
          container.clientHeight,
          container.scrollHeight,
          stride,
          totalPages,
        );
        if (viewMemory) viewMemory.bookmark = viewportBookmark(nextPage, lastViewportRef.current, totalPages);
        if (nextPage !== currentPageRef.current) {
          currentPageRef.current = nextPage;
          setCurrentPage(nextPage);
        }
      },
      [viewMemory],
    );

    // The displayed snapshot belongs to the path, not to an individual open
    // request. Hold its native reference until a replacement is ready.
    const sourcePath = pdfUrl ? documentKey : null;
    useLayoutEffect(() => () => {
      if (activeDocIdRef.current) releaseDocument(activeDocIdRef.current);
      activeDocIdRef.current = null;
    }, [sourcePath]);

    useLayoutEffect(() => {
      setError(null);
      pendingSearchStep.current = null;
      if (activeDocIdRef.current) return;
      loadedDocumentGenerationRef.current = 0;
      lastSyncCoordsRef.current = null;
      pendingRestoreRef.current = null;
      pendingScrollLeftRef.current = null;
      lastViewportRef.current = { top: 0, left: 0, stride: 1 };
      resizeFocusRef.current = null;
      setSearchQuery("");
      setSearchMatches([]);
      setSearchVisit(null);
      setSearchIndexingPage(null);
      setOutlineItems([]);
      setOutlineLoading(false);
      setPdfiumOpenError(null);
      setRenderMetric(null);
      setPdfiumDocument(null);

      setNumPages(0);
      setViewportMeasured(false);
      setCommittedScale(null);
      setCurrentPage(1);
      setVisibleRange(EMPTY_PAGE_RANGE);
      setLoading(true);
      setPageDimensions(null);
      currentPageRef.current = 1;
      numPagesRef.current = 0;
      setRotation(0);
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
        containerRef.current.scrollLeft = 0;
      }
    }, [documentGeneration, pdfPath, pdfUrl]);

    useEffect(() => {
      let cancelled = false;
      void getPdfiumRendererStatus()
        .then((status) => {
          if (!cancelled) {
            markPerf("pdf:status-ready", { available: status.available });
            setPdfiumStatus(status);
          }
        })
        .catch((statusError) => {
          if (!cancelled) {
            debugLog("error", "PDFIUM_UI", "renderer-status-failed", {
              error: statusError,
            });
            setPdfiumStatus({
              available: false,
              message: String(statusError),
              libraryName: "pdfium",
              cacheDir: null,
            });
          }
        });

      return () => {
        cancelled = true;
      };
    }, []);

    useEffect(() => {
      if (!pdfUrl) {
        setPdfiumDocument(null);
        setPdfiumOpenError(null);
        setLoading(false);
        return;
      }

      if (!pdfPath) {
        setPdfiumDocument(null);
        setPdfiumOpenError("pdfViewer.errors.missingLocalPath");
        setError({ key: "pdfViewer.errors.missingLocalPath" });
        setLoading(false);
        return;
      }

      if (!pdfiumStatus) {
        setPdfiumDocument(null);
        setPdfiumOpenError(null);
        setLoading(true);
        return;
      }

      if (!pdfiumStatus.available) {
        setPdfiumDocument(null);
        setPdfiumOpenError("pdfViewer.errors.rendererUnavailable");
        setError({
          key: "pdfViewer.errors.rendererUnavailable",
          message: pdfiumStatus.message,
        });
        setLoading(false);
        return;
      }

      let cancelled = false;
      setPdfiumOpenError(null);
      if (!activeDocIdRef.current) setLoading(true);

      markPerf("pdf:open-invoke");
      void invoke<PdfiumOpenDocumentResponse>("pdfium_open_document_cmd", {
        path: pdfPath,
      })
        .then((document) => {
          if (cancelled || documentIdentityRef.current.generation !== documentGeneration) {
            releaseDocument(document.docId);
            return;
          }

          const previousDocId = activeDocIdRef.current;
          activeDocIdRef.current = document.docId;
          // A cache hit can return the same ID with an extra native reference.
          if (previousDocId) releaseDocument(previousDocId);
          markPerf("pdf:document-opened", {
            docId: document.docId,
            openTimeMs: document.openTimeMs,
            cacheHit: document.cacheHit,
            defaultZoom: defaultZoomRef.current,
            numPages: document.numPages,
            viewportHeight: containerRef.current?.clientHeight ?? 0,
            viewportWidth: containerRef.current?.clientWidth ?? 0,
          });
          setPdfiumDocument(document);
          setPdfiumOpenError(null);
          setPageDimensions(document.pageSizes[0] ?? null);

          loadedDocumentGenerationRef.current = documentGeneration;
          numPagesRef.current = document.numPages;
          let restoredPage: number | null = null;
          if (!previousDocId) {
            try {
              const stored = Number.parseInt(
                window.localStorage.getItem(lastPageStorageKey(documentKey ?? pdfPath)) ??
                  "",
                10,
              );
              if (Number.isInteger(stored) && stored > 1) {
                restoredPage = clampPage(stored, document.numPages);
              }
            } catch {
              restoredPage = null;
            }
          } else if (previousDocId !== document.docId) {
            // Snapshot at swap time, so scrolling while the file opens counts.
            const viewport = containerRef.current;
            const page = currentPageRef.current;
            const position = viewport?.clientHeight && viewport.clientWidth
              ? { top: viewport.scrollTop, left: viewport.scrollLeft, stride: rowStrideRef.current }
              : lastViewportRef.current;
            pendingRestoreRef.current = viewportBookmark(page, position, document.numPages);
            // Recompute the fit and virtual range before requesting pages.
            // In particular, the previous page may no longer exist.
            setViewportMeasured(false);
            setVisibleRange(EMPTY_PAGE_RANGE);
            setRenderMetric(null);
            setOutlineItems([]);
          }
          if (restoredPage !== null) {
            currentPageRef.current = restoredPage;
          } else {
            currentPageRef.current = clampPage(
              currentPageRef.current,
              document.numPages,
            );
          }
          setNumPages(document.numPages);
          onPageCount?.(document.numPages);
          setCurrentPage(currentPageRef.current);
          setError(null);
          setLoading(false);

          setOutlineLoading(true);
          void invoke<PdfiumOutlineResponse>("pdfium_extract_outline_cmd", {
            docId: document.docId,
          })
            .then((outline) => {
              if (
                cancelled ||
                loadedDocumentGenerationRef.current !== documentGeneration
              ) {
                return;
              }
              setOutlineItems(outline.items);
            })
            .catch((outlineError) => {
              if (cancelled) return;
              debugLog("error", "PDFIUM_UI", "outline-failed", {
                path: pdfPath,
                docId: document.docId,
                generation: documentGeneration,
                error: outlineError,
              });
              setOutlineItems([]);
            })
            .finally(() => {
              if (
                !cancelled &&
                loadedDocumentGenerationRef.current === documentGeneration
              ) {
                setOutlineLoading(false);
              }
            });
        })
        .catch((openError) => {
          if (cancelled) return;
          debugLog("error", "PDFIUM_UI", "open-failed", {
            path: pdfPath,
            generation: documentGeneration,
            error: openError,
          });
          if (activeDocIdRef.current) {
            loadedDocumentGenerationRef.current = documentGeneration;
          }
          const errorMessage = String(openError);
          markPerf("pdf:open-error", { message: errorMessage });
          setPdfiumOpenError("pdfViewer.errors.openFailed");
          setError({ key: "pdfViewer.errors.openFailed", message: errorMessage });
          setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }, [
      documentGeneration,
      documentKey,
      openRetryKey,
      onPageCount,
      pdfPath,
      pdfUrl,
      pdfiumStatus,
    ]);

    useEffect(() => {
      markPerf("pdf:visible-range", {
        start: visibleRange.start,
        end: visibleRange.end,
      });
    }, [visibleRange.start, visibleRange.end]);

    useLayoutEffect(() => {
      if (!isVisible) {
        // A detached pane can lose its DOM scroll offsets. Save the logical
        // position before the next layout refits the pages to a new slot.
        if (viewportMeasured && layoutReady && !pendingRestoreRef.current) {
          pendingRestoreRef.current = viewportBookmark(currentPage, lastViewportRef.current, numPages);
        }
        setViewportMeasured(false);
        return;
      }
      const viewport = containerRef.current;
      if (
        !viewport || !pdfiumDocument || viewportMeasured ||
        loadedDocumentGenerationRef.current !== documentGeneration
      ) return;

      const initialize = () => {
        const { clientWidth, clientHeight } = viewport;
        if (clientWidth <= PAGE_PADDING * 2 || clientHeight <= PAGE_PADDING * 2) {
          return false;
        }
        const page = pdfiumDocument.pageSizes[currentPage - 1] ?? pageDimensions;
        if (!page) return false;
        // A kept-mounted tab may have changed size while hidden. Refit before
        // mounting its first image, retaining any explicit zoom selection.
        const preference = layoutReady ? zoomMode : viewMemory?.zoom ?? defaultZoomRef.current ?? "actual";
        const mode = typeof preference === "number" ? "custom" : preference;
        if (!layoutReady) {
          const bookmark = viewMemory?.bookmark;
          pendingRestoreRef.current = bookmark
            ? { ...bookmark, page: clampPage(bookmark.page, pdfiumDocument.numPages) }
            : { page: currentPage, offset: null, left: 0 };
        }
        setZoomMode(mode);
        if (isFitMode(mode)) {
          commitScale(fitScale(mode, viewport, page, rotation));
        } else if (!layoutReady) {
          commitScale(typeof preference === "number" ? preference : 1);
        }
        setViewportMeasured(true);
        return true;
      };

      if (initialize()) return;
      // A panel can be logically visible before its first nonzero layout.
      const observer = new ResizeObserver(() => {
        if (initialize()) observer.disconnect();
      });
      observer.observe(viewport);
      return () => observer.disconnect();
    }, [commitScale, currentPage, documentGeneration, isVisible, layoutReady, numPages,
      pageDimensions, pdfiumDocument, rotation, viewportMeasured, viewMemory, zoomMode]);

    useLayoutEffect(() => {
      if (viewMemory && layoutReady && loadedDocumentGenerationRef.current === documentGeneration) {
        viewMemory.zoom = zoomMode === "custom" ? scale : zoomMode;
      }
    }, [documentGeneration, layoutReady, scale, viewMemory, zoomMode]);

    // Preserve the document position at the viewport centre when zoom or the
    // measured base page size changes the virtual row stride.
    useLayoutEffect(() => {
      const container = containerRef.current;
      const previousStride = appliedRowStrideRef.current;
      if (
        !container || !canRender || numPages === 0 ||
        loadedDocumentGenerationRef.current !== documentGeneration
      ) return;
      appliedRowStrideRef.current = rowStride;

      // The window now has spacers at the final scale. Restore the requested
      // row before mounting any page, even when its stride equals the fallback.
      const restore = pendingRestoreRef.current;
      if (restore) {
        pendingRestoreRef.current = null;
        const top = PAGE_PADDING + (restore.page - 1 + (restore.offset ?? 0)) * rowStride;
        const maxTop = PAGE_PADDING * 2 + numPages * rowStride - container.clientHeight;
        container.scrollTop = restore.page === 1 && restore.offset === null
          ? 0
          : Math.max(0, Math.min(top, maxTop));
        pendingScrollLeftRef.current = restore.left;
        applyViewport(container, numPages, false);
        return;
      }
      const resizeFocus = resizeFocusRef.current;
      resizeFocusRef.current = null;
      const atTop = resizeFocus === 0 || (resizeFocus === null && container.scrollTop === 0);
      if (previousStride > 0 && previousStride !== rowStride && !atTop) {
        const viewportFocus = resizeFocus ?? container.scrollTop + container.clientHeight / 2;
        const logicalFocus = Math.max(
          0,
          (viewportFocus - PAGE_PADDING) / previousStride,
        );
        container.scrollTop = Math.max(
          0,
          PAGE_PADDING + logicalFocus * rowStride - container.clientHeight / 2,
        );
      }
      applyViewport(container, numPages);
    }, [applyViewport, canRender, documentGeneration, numPages, rowStride]);

    // The empty virtual spacers establish height but not horizontal overflow.
    // Restore X only after the actual page slots have been committed.
    useLayoutEffect(() => {
      if (!canRender || !containerRef.current || visibleRange.end === 0 ||
          pendingScrollLeftRef.current === null) return;
      containerRef.current.scrollLeft = pendingScrollLeftRef.current;
      lastViewportRef.current.left = containerRef.current.scrollLeft;
      pendingScrollLeftRef.current = null;
    }, [canRender, visibleRange]);

    useLayoutEffect(() => {
      const container = containerRef.current;
      if (!container || !canRender || !pdfiumDocument || !pageDimensions) return;
      return observePdfViewport({
        viewport: container,
        mode: zoomMode,
        renderScale,
        rotation,
        activePage: () => pdfiumDocument.pageSizes[currentPageRef.current - 1] ?? pageDimensions,
        commit: (next, focus) => {
          resizeFocusRef.current = focus;
          commitScale(next);
        },
        updateRange: () => applyViewport(container),
      });
    }, [applyViewport, canRender, commitScale, pageDimensions, pdfiumDocument,
      renderScale, rotation, zoomMode]);

    useLayoutEffect(
      () => () => {
        if (scrollFrameRef.current !== null) {
          cancelAnimationFrame(scrollFrameRef.current);
          scrollFrameRef.current = null;
        }
      },
      [canRender],
    );

    // Scroll work is coalesced to one O(1) range calculation per frame. The
    // rendered page count remains proportional to viewport height, not N.
    const handleScroll = useCallback(
      (event: React.UIEvent<HTMLDivElement>) => {
        const container = event.currentTarget;
        if (!canRender || scrollFrameRef.current !== null) return;

        scrollFrameRef.current = requestAnimationFrame(() => {
          scrollFrameRef.current = null;
          applyViewport(container);
          if (comparison && syncedTop.current !== container.scrollTop) {
            comparison.peer.scroll?.(container.scrollTop / Math.max(1, container.scrollHeight - container.clientHeight));
          }
          syncedTop.current = null;
        });
      },
      [applyViewport, canRender, comparison],
    );

    // Handle page change from toolbar - scroll to page. When SyncTeX supplies
    // a point (in PDF points, top-left origin), also centre that point.
    const handlePageChange = useCallback(
      (page: number, point?: { x: number; y: number }) => {
        const totalPages = numPagesRef.current;
        if (totalPages <= 0) return;

        const targetPage = clampPage(page, totalPages);
        const previousPage = currentPageRef.current;
        const container = containerRef.current;
        currentPageRef.current = targetPage;
        setCurrentPage(targetPage);

        if (container) {
          const size = pdfiumDocument?.pageSizes[targetPage - 1];
          const displayPoint = point && size ? rotatePagePoint(point, size, rotation) : point;
          const pageTop =
            PAGE_PADDING + (targetPage - 1) * rowStrideRef.current;
          const virtualDocumentHeight =
            PAGE_PADDING * 2 + totalPages * rowStrideRef.current;
          const maxTop = Math.max(
            0,
            virtualDocumentHeight - container.clientHeight,
          );
          const targetTop =
            displayPoint && Number.isFinite(displayPoint.y)
              ? pageTop +
                displayPoint.y * renderScale -
                container.clientHeight * 0.35
              : pageTop;
          const resolvedTop = Math.max(0, Math.min(targetTop, maxTop));
          let resolvedLeft = container.scrollLeft;
          if (displayPoint && Number.isFinite(displayPoint.x) && container.scrollWidth > container.clientWidth) {
            const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
            const pageWidth = size ? (rotation % 180 ? size.height : size.width) * renderScale : 0;
            const inset = Math.max(0, (container.scrollWidth - pageWidth) / 2);
            resolvedLeft = Math.max(
              0,
              Math.min(
                inset + displayPoint.x * renderScale - container.clientWidth * 0.4,
                maxLeft,
              ),
            );
          }
          const targetRange = getViewportPageRange(
            resolvedTop,
            container.clientHeight,
            rowStrideRef.current,
            totalPages,
          );
          setVisibleRange(targetRange);
          container.scrollTo({
            top: resolvedTop,
            left: resolvedLeft,
            behavior:
              Math.abs(targetPage - previousPage) <= PAGE_BUFFER + 1
                ? "smooth"
                : "auto",
          });
        }
      },
      [pdfiumDocument, renderScale, rotation],
    );

    const handleToggleSidePanel = useCallback(
      (panel: Exclude<PdfSidePanel, null>) => {
        setSidePanel((current) => (current === panel ? null : panel));
      },
      [],
    );

    const handleToggleSearch = useCallback(() => {
      setSearchOpen((current) => !current);
    }, []);

    useEffect(() => {
      if (isSearchOpen && isVisible) searchInputRef.current?.focus();
      else pendingSearchStep.current = null;
    }, [isSearchOpen, isVisible]);

    // Keep onRenderComplete stable during zoom in ordinary builds.
    const probeScale = import.meta.env.VITE_PERF_PROBE === "1" && isVisible ? scale : null;
    const handleRenderMetric = useCallback((metric: PdfRenderMetric) => {
      if (metric.pageNumber !== currentPageRef.current) return;
      // The first loaded image can be a buffer page or the old debounced
      // scale. Only the visible active page at the requested zoom counts.
      if (
        metric.probe &&
        metric.probe.scale === probeScale &&
        containerRef.current?.clientWidth &&
        containerRef.current.clientHeight
      ) {
        markPerf("pdf:target-loaded", {
          id: metric.probe.id,
          pageNumber: metric.pageNumber,
          scale: probeScale,
          imageLoadMs: performance.now() - metric.probe.receivedAt,
        });
      }
      setRenderMetric(metric);
    }, [probeScale]);

    const lastMatch = searchMatches[searchMatches.length - 1];
    const searchMatchTotal = lastMatch ? lastMatch.firstHit + lastMatch.matchCount : 0;
    const activeMatch = useMemo(() => searchMatches.find((match) =>
      activeHit >= match.firstHit && activeHit < match.firstHit + match.matchCount,
    ), [activeHit, searchMatches]);
    const handleSearchStep = (direction: 1 | -1) => {
      if (!query || !searchMatchTotal) {
        if (searchQuery.trim().length >= 2 && (!query || searchIndexingPage)) {
          pendingSearchStep.current = direction;
        }
        return;
      }
      setSearchVisit((previous) => ({
        hit: previous
          ? (previous.hit + direction + searchMatchTotal) % searchMatchTotal
          : direction === 1 ? 0 : searchMatchTotal - 1,
      }));
    };

    // Zoom and rotation change how a point is displayed, not the selection.
    const navigateToHit = useRef(handlePageChange);
    navigateToHit.current = handlePageChange;
    useEffect(() => {
      if (!searchVisit || !activeMatch || !query || !pdfiumDocument) return;
      let cancelled = false;
      const { page, firstHit } = activeMatch;
      const size = pdfiumDocument.pageSizes[page - 1];
      void fetchPdfPageLayout(pdfiumDocument.docId, page).then((layout) => {
        if (cancelled) return;
        const matches = pageTextMatches(layout, size.width, size.height, query);
        const rect = matches[searchVisit.hit - firstHit]?.[0];
        navigateToHit.current(page, rect && {
          x: (rect.x + rect.width / 2) * size.width,
          y: (rect.y + rect.height / 2) * size.height,
        });
      }, () => {
        if (!cancelled) navigateToHit.current(page);
      });
      return () => { cancelled = true; };
    }, [searchVisit, activeMatch, pdfiumDocument, query]);

    useEffect(() => {
      if (
        !syncTexCoords ||
        !canRender ||
        numPages === 0 ||
        loadedDocumentGenerationRef.current !== documentGeneration
      ) {
        return;
      }
      const key =
        syncTexCoords.requestId !== undefined
          ? `request:${syncTexCoords.requestId}`
          : `${syncTexCoords.page}:${syncTexCoords.x}:${syncTexCoords.y}`;
      if (lastSyncCoordsRef.current === key) return;
      lastSyncCoordsRef.current = key;
      handlePageChange(syncTexCoords.page, {
        x: syncTexCoords.x,
        y: syncTexCoords.y,
      });
    }, [canRender, documentGeneration, handlePageChange, numPages, syncTexCoords]);

    useEffect(() => {
      setSearchMatches([]);
      setSearchVisit(null);
      if (!query || !searchIndex) {
        setSearchIndexingPage(null);
        return;
      }
      let cancelled = false;
      setSearchIndexingPage(1);
      void searchIndex(query, () => cancelled, (results, progress) => {
        setSearchMatches(results);
        setSearchIndexingPage(progress);
        if (progress === null && pendingSearchStep.current) {
          const last = results[results.length - 1];
          if (last) setSearchVisit({
            hit: pendingSearchStep.current === 1 ? 0 : last.firstHit + last.matchCount - 1,
          });
          pendingSearchStep.current = null;
        }
      });
      return () => { cancelled = true; };
    }, [documentGeneration, query, searchIndex]);

    const changeZoomBy = useCallback((step: number) => {
      setZoomMode("custom");
      setScale((current) => clampScale(current + step));
      comparison?.peer.zoom?.(clampScale(scale + step));
    }, [comparison, scale]);

    const handleZoomIn = useCallback(() => changeZoomBy(0.25), [changeZoomBy]);
    const handleZoomOut = useCallback(() => changeZoomBy(-0.25), [changeZoomBy]);

    const handleScaleChange = useCallback((newScale: number) => {
      if (!layoutReady) return;
      setZoomMode(newScale === 1 ? "actual" : "custom");
      commitScale(newScale);
      comparison?.peer.zoom?.(newScale);
    }, [commitScale, layoutReady, comparison]);

    // Fit modes measure the scroll viewport, so they keep working when the
    // pages column is wider than the container (it centres and overflows).
    const fitToViewport = useCallback((mode: FitMode, angle = rotation, relay = true) => {
      const viewport = containerRef.current;
      const size =
        pdfiumDocument?.pageSizes[currentPage - 1] ?? pageDimensions;
      if (!layoutReady || !viewport || !size || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) return;
      setZoomMode(mode);
      commitScale(fitScale(mode, viewport, size, angle));
      if (relay) comparison?.peer.zoom?.(mode);
    }, [commitScale, currentPage, layoutReady, pageDimensions, pdfiumDocument, rotation, comparison]);

    useEffect(() => {
      if (!comparison || !canRender) return;
      const { self } = comparison;
      self.scroll = fraction => {
        const node = containerRef.current;
        if (!node) return;
        node.scrollTop = fraction * (node.scrollHeight - node.clientHeight);
        syncedTop.current = node.scrollTop;
      };
      self.zoom = value => {
        if (value === "fit-width" || value === "fit-page") fitToViewport(value, rotation, false);
        else {
          setZoomMode(typeof value === "number" ? "custom" : "actual");
          commitScale(typeof value === "number" ? value : 1);
        }
      };
      return () => { delete self.scroll; delete self.zoom; };
    }, [comparison, canRender, commitScale, fitToViewport, rotation]);

    const handleRotateClockwise = useCallback(() => {
      const angle = (rotation + 90) % 360;
      setRotation(angle);
      if (isFitMode(zoomMode)) fitToViewport(zoomMode, angle);
    }, [fitToViewport, rotation, zoomMode]);

    const handleFitToWidth = useCallback(() => {
      fitToViewport("fit-width");
    }, [fitToViewport]);

    const handleFitToPage = useCallback(() => {
      fitToViewport("fit-page");
    }, [fitToViewport]);

    const handleDownload = useCallback(() => {
      // Local documents are opened through the PDFium path, so `pdfUrl` may be
      // a converted asset URL that a browser-style download cannot fetch.
      if (pdfPath) {
        void openPath(pdfPath).catch((downloadError) => {
          debugLog("error", "PDF_UI", "open-download-failed", {
            path: pdfPath,
            error: downloadError,
          });
          setError({
            key: "pdfViewer.errors.downloadFailed",
            message: String(downloadError),
          });
        });
        return;
      }
      if (pdfUrl) {
        const a = document.createElement("a");
        a.href = pdfUrl;
        a.download = "document.pdf";
        a.click();
      }
    }, [pdfPath, pdfUrl]);

    const handlePrint = useCallback(() => {
      if (pdfPath) {
        void openPath(pdfPath).catch((printError) => {
          debugLog("error", "PDF_UI", "open-print-failed", {
            path: pdfPath,
            error: printError,
          });
          setError({
            key: "pdfViewer.errors.printFailed",
            message: String(printError),
          });
        });
        return;
      }

      if (pdfUrl) {
        void openUrl(pdfUrl).catch((printError) => {
          debugLog("error", "PDF_UI", "open-url-print-failed", {
            url: pdfUrl,
            error: printError,
          });
          setError({
            key: "pdfViewer.errors.printFailed",
            message: String(printError),
          });
        });
      }
    }, [pdfPath, pdfUrl]);

    // Toolbar actions
    const handleToggleFullscreen = useCallback(() => {
      const next = !isFullscreen;
      setFullscreen(next);
      void setAppFullscreen(next);
    }, [isFullscreen]);

    const handleToggleSyncTex = useCallback(() => {
      updatePdfViewerSetting("scrollSync", !scrollSync);
    }, [scrollSync, updatePdfViewerSetting]);

    const handleToggleSplitView = useCallback(() => {
      updatePdfViewerSetting(
        "splitViewMode",
        splitViewMode === "vertical" ? "horizontal" : "vertical",
      );
    }, [splitViewMode, updatePdfViewerSetting]);

    // Remember the last viewed page for each PDF path.
    useEffect(() => {
      if (
        !documentKey || numPages <= 0 || currentPage < 1 ||
        loadedDocumentGenerationRef.current !== documentGeneration
      ) return;
      try {
        window.localStorage.setItem(
          lastPageStorageKey(documentKey),
          String(currentPage),
        );
      } catch {
        // Storage can be unavailable; remembering the page is optional.
      }
    }, [currentPage, documentGeneration, numPages, documentKey]);

    const notifyClipboard = useCallback(
      (message: string) => {
        notifications.show({ message, autoClose: 2000 });
      },
      [],
    );

    const documentTitleFallback = t("pdfViewer.toolbar.label");
    const documentTitle = useMemo(() => {
      if (!pdfPath && !pdfUrl) return "";
      const base = (pdfPath ?? pdfUrl ?? "").split(/[/\\]/).pop() ?? "";
      const decoded = base.includes("%") ? safeDecodeURIComponent(base) : base;
      return decoded || documentTitleFallback;
    }, [documentTitleFallback, pdfPath, pdfUrl]);

    const handleCopyPageText = useCallback(async () => {
      if (!pdfiumDocument || currentPage < 1) return;
      try {
        const response = await fetchPdfPageLayout(
          pdfiumDocument.docId,
          currentPage,
        );
        if (activeDocIdRef.current !== pdfiumDocument.docId) return;
        const text = response.text;
        if (!text.trim()) {
          notifyClipboard(
            t("pdfViewer.notifications.noTextOnPage", { page: currentPage }),
          );
          return;
        }
        await navigator.clipboard.writeText(text);
        notifyClipboard(
          t("pdfViewer.notifications.pageTextCopied", { page: currentPage }),
        );
      } catch (copyError) {
        if (activeDocIdRef.current !== pdfiumDocument.docId) return;
        debugLog("error", "PDF_UI", "copy-page-text-failed", {
          page: currentPage,
          error: copyError,
        });
        notifyClipboard(t("pdfViewer.notifications.copyFailed"));
      }
    }, [currentPage, notifyClipboard, pdfiumDocument, t]);

    const handleExportPageImage = useCallback(async () => {
      if (!pdfiumDocument || currentPage < 1 || numPages <= 0) return;
      try {
        const response = await invoke<PdfiumRenderPageResponse>(
          "pdfium_render_page_cmd",
          {
            request: {
              docId: pdfiumDocument.docId,
              pageNumber: currentPage,
              scale: renderScale,
              rotation,
              devicePixelRatio: getPdfiumDevicePixelRatio(),
            },
          },
        );
        const { save } = await import("@tauri-apps/plugin-dialog");
        const target = await save({
          defaultPath: `${documentTitle.replace(/\.pdf$/i, "")}-page-${currentPage}.jpg`,
          filters: [{ name: "JPEG image", extensions: ["jpg"] }],
        });
        if (!target) return;
        const { copyFile } = await import("@tauri-apps/plugin-fs");
        await copyFile(response.imagePath, target);
        notifyClipboard(
          t("pdfViewer.notifications.pageImageSaved", { page: currentPage }),
        );
      } catch (exportError) {
        debugLog("error", "PDF_UI", "export-page-image-failed", {
          page: currentPage,
          error: exportError,
        });
        notifyClipboard(t("pdfViewer.notifications.exportFailed"));
      }
    }, [
      currentPage,
      renderScale,
      documentTitle,
      notifyClipboard,
      numPages,
      pdfiumDocument,
      rotation,
      t,
    ]);

    const handleCopyPageLink = useCallback(async () => {
      // Markdown link with a page anchor: works in the notes panel, AI chat
      // and any external editor that understands `#page=N`.
      const source = pdfPath ?? pdfUrl ?? "";
      const target = pdfPath ? source : pdfUrl;
      if (!target) return;
      const markdown = `[${documentTitle}#page=${currentPage}](${target}#page=${currentPage})`;
      try {
        await navigator.clipboard.writeText(markdown);
        notifyClipboard(
          t("pdfViewer.notifications.pageLinkCopied", { page: currentPage }),
        );
      } catch (copyError) {
        debugLog("error", "PDF_UI", "copy-page-link-failed", {
          page: currentPage,
          error: copyError,
        });
        notifyClipboard(t("pdfViewer.notifications.copyFailed"));
      }
    }, [currentPage, documentTitle, notifyClipboard, pdfPath, pdfUrl, t]);

    // In the browser preview there is no Tauri window, so `isFullscreen` stays
    // a visual focus mode there.
    useEffect(() => {
      if (!isFullscreen) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setFullscreen(false);
          void setAppFullscreen(false);
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
      };
    }, [isFullscreen]);

    // Keyboard navigation works when focus is inside the PDF pane. Keys typed
    // in inputs or editors are ignored.
    const handleViewerKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
        ) {
          return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
          event.preventDefault();
          setSearchOpen(true);
          requestAnimationFrame(() => searchInputRef.current?.focus());
          return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const totalPages = numPagesRef.current;
        if (totalPages <= 0) return;
        switch (event.key) {
          case "PageDown":
            event.preventDefault();
            handlePageChange(currentPageRef.current + 1);
            break;
          case "PageUp":
            event.preventDefault();
            handlePageChange(currentPageRef.current - 1);
            break;
          case "Home":
            event.preventDefault();
            handlePageChange(1);
            break;
          case "End":
            event.preventDefault();
            handlePageChange(totalPages);
            break;
          case "+":
          case "=":
            event.preventDefault();
            handleZoomIn();
            break;
          case "-":
          case "_":
            event.preventDefault();
            handleZoomOut();
            break;
          case "0":
            event.preventDefault();
            handleScaleChange(1);
            break;
          default:
            break;
        }
      },
      [
        handlePageChange,
        handleScaleChange,
        handleZoomIn,
        handleZoomOut,
      ],
    );

    // Ctrl/Cmd + wheel zooms the PDF instead of the browser page.
    useEffect(() => {
      const node = containerRef.current;
      if (!node) return;
      const handleWheel = (event: WheelEvent) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        if (event.deltaY !== 0) changeZoomBy(event.deltaY < 0 ? 0.1 : -0.1);
      };
      node.addEventListener("wheel", handleWheel, { passive: false });
      return () => node.removeEventListener("wheel", handleWheel);
    }, [changeZoomBy, pdfUrl, error, loading]);

    const handlePageClick = useCallback(
      (e: React.MouseEvent) => {
        if (onSyncTexInverse && (e.ctrlKey || e.metaKey || (scrollSync && !window.getSelection()?.toString()))) {
          const target = e.target as HTMLElement;
          const pageElement = target.closest("[data-page-number]");
          if (pageElement) {
            const rect = pageElement.getBoundingClientRect();
            const pageNum = parseInt(
              pageElement.getAttribute("data-page-number") || "1",
              10,
            );
            const size = pdfiumDocument?.pageSizes[pageNum - 1];
            if (!size || !rect.width || !rect.height) return;
            const display = rotation % 180 ? { width: size.height, height: size.width } : size;
            const { x, y } = rotatePagePoint({
              x: (e.clientX - rect.left) / rect.width * display.width,
              y: (e.clientY - rect.top) / rect.height * display.height,
            }, display, -rotation);
            onSyncTexInverse(pageNum, x, y);
          }
        }
      },
      [pdfiumDocument, rotation, scrollSync, onSyncTexInverse],
    );

    const visiblePages = useMemo(
      () =>
        Array.from(
          { length: Math.max(0, visibleRange.end - visibleRange.start + 1) },
          (_, index) => visibleRange.start + index,
        ),
      [visibleRange.end, visibleRange.start],
    );
    const topSpacerHeight =
      PAGE_PADDING + Math.max(0, visibleRange.start - 1) * rowStride;
    const bottomSpacerHeight =
      PAGE_PADDING + Math.max(0, numPages - visibleRange.end) * rowStride;

    if (!pdfUrl) {
      return <EmptyState message={t("database.inspector.noPdf")} />;
    }

    const refreshFailed = isPdfiumActive && error?.key === "pdfViewer.errors.openFailed";
    const viewerBody = (
      <Box
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          display: "flex",
          overflow: "hidden",
        }}
      >
        {sidePanel && (
          <Box
            className="pdf-viewer-side-panel"
            style={{
              display: "flex",
              flexDirection: "column",
              width: 152,
              minWidth: 152,
              borderRight: "1px solid var(--mantine-color-default-border)",
              backgroundColor: "var(--mantine-color-body)",
            }}
          >
            <Group justify="space-between" px={8} py={6} wrap="nowrap">
              <Text size="xs" fw={600}>
                {sidePanel === "thumbnails"
                  ? t("pdfViewer.panel.pages")
                  : t("pdfViewer.panel.outline")}
              </Text>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="xs"
                aria-label={t("pdfViewer.panel.close")}
                onClick={() => setSidePanel(null)}
              >
                <IconX size={14} />
              </ActionIcon>
            </Group>
            <Divider />
            {sidePanel === "thumbnails" ? (
              pdfiumDocument && canRender ? (
                <StackPdfiumThumbnailList
                  docId={pdfiumDocument.docId}
                  currentPage={currentPage}
                  numPages={numPages}
                  pageSizes={pdfiumDocument.pageSizes}
                  rotation={rotation}
                  thumbnailWidth={THUMBNAIL_WIDTH}
                  onPageChange={handlePageChange}
                />
              ) : (
                <Box p="xs">
                  <Text size="xs" c="dimmed">
                    {t("pdfViewer.panel.loadingPages")}
                  </Text>
                </Box>
              )
            ) : (
              <ScrollArea style={{ flex: 1, minHeight: 0 }}>
                {outlineLoading ? (
                  <Box p="xs">
                    <Text size="xs" c="dimmed">
                      {t("pdfViewer.panel.loadingOutline")}
                    </Text>
                  </Box>
                ) : outlineItems.length > 0 ? (
                  <Box py={4}>
                    {outlineItems.map((item) => (
                      <button
                        key={item.id}
                        className="pdf-viewer-outline-item"
                        disabled={!item.page}
                        onClick={() => item.page && handlePageChange(item.page)}
                        style={{
                          paddingLeft: 8 + item.depth * 12,
                        }}
                      >
                        <span>{item.title}</span>
                        {item.page && <small>{item.page}</small>}
                      </button>
                    ))}
                  </Box>
                ) : (
                  <Box p="xs">
                    <Text size="xs" c="dimmed">
                      {t("pdfViewer.panel.noOutline")}
                    </Text>
                  </Box>
                )}
              </ScrollArea>
            )}
          </Box>
        )}

        {refreshFailed && (
          <Group
            role="alert"
            pos="absolute"
            top={4}
            left={4}
            right={4}
            p="xs"
            gap="xs"
            wrap="nowrap"
            bg="var(--mantine-color-body)"
            style={{ zIndex: 3 }}
          >
            <Text size="xs" c="var(--app-warning)" lineClamp={2} style={{ flex: 1 }}>
              {t(error.key, { message: error.message ?? "" })}
            </Text>
            <Button size="xs" variant="light" onClick={() => {
              setError(null);
              setOpenRetryKey((key) => key + 1);
            }}>
              {t("pdfViewer.errors.retry")}
            </Button>
          </Group>
        )}
        <Box
          ref={containerRef}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: "auto",
            overflowAnchor: "none",
            backgroundColor: "var(--mantine-color-default)",
          }}
          className="pdf-viewer-scroll"
          data-pdf-fit={canRender && isFitMode(zoomMode) ? zoomMode : undefined}
          tabIndex={0}
          onClick={handlePageClick}
          onKeyDown={handleViewerKeyDown}
          onScroll={handleScroll}
        >
          {loading && <LoadingState message={t("common.loading")} />}
          {error && !refreshFailed && (
            <Box>
              <EmptyState
                message={t(error.key, {
                  message: error.message ?? "",
                })}
                bg="transparent"
              />
              <Group justify="center" pb="sm">
                <Button
                  size="xs"
                  variant="light"
                  onClick={() => {
                    setError(null);
                    setLoading(true);
                    setOpenRetryKey((key) => key + 1);
                  }}
                >
                  {t("pdfViewer.errors.retry")}
                </Button>
              </Group>
            </Box>
          )}
          {pdfiumOpenError && !error && !isPdfiumActive && (
            <Box px="sm" py={6}>
              <Text size="xs" c="var(--app-warning)">
                {t(pdfiumOpenError, {
                  message: pdfiumStatus?.message ?? "",
                })}
              </Text>
            </Box>
          )}
          {layoutReady && numPages > 0 && (
            <Box
              className="pdf-viewer-page-window"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                minWidth: "min-content",
              }}
            >
              <Box
                aria-hidden="true"
                style={{ height: topSpacerHeight, flex: "0 0 auto" }}
              />
              {visiblePages.map((pageNum) => {
                const basePageSize = pdfiumDocument?.pageSizes[pageNum - 1];
                const pageBaseWidth = basePageSize
                  ? isQuarterTurn
                    ? basePageSize.height
                    : basePageSize.width
                  : maxPageSize.width;
                const pageBaseHeight = basePageSize
                  ? isQuarterTurn
                    ? basePageSize.width
                    : basePageSize.height
                  : maxPageSize.height;
                const pageWidth = pageBaseWidth * renderScale;
                const pageHeight = pageBaseHeight * renderScale;
                // Each slot still occupies one rowStride so the virtual scroll
                // math stays exact for mixed-size documents.
                const pageBottomGap = Math.max(PAGE_GAP, rowStride - pageHeight);
                const marker = syncTexHighlight && syncTexCoords?.page === pageNum && basePageSize
                  ? rotatePagePoint(syncTexCoords, basePageSize, rotation) : null;
                return (
                  <Box
                    key={pageNum}
                    data-page-num={pageNum}
                    data-page-number={pageNum}
                    className="pdf-viewer-page"
                    style={{
                      width: pageWidth,
                      height: pageHeight,
                      marginBottom: pageBottomGap,
                      flex: "0 0 auto",
                      position: "relative",
                      boxShadow:
                        pageNum === currentPage
                          ? "0 4px 12px rgba(0, 0, 0, 0.4)"
                          : "0 2px 6px rgba(0, 0, 0, 0.25)",
                      background: "white",
                    }}
                  >
                    {pdfiumDocument && canRender ? (
                      <PdfiumRenderedPage
                        key={`${pdfiumDocument.docId}:${rotation}:${pageNum}`}
                        docId={pdfiumDocument.docId}
                        pageNumber={pageNum}
                        scale={renderScale}
                        rotation={rotation}
                        width={pageWidth}
                        height={pageHeight}
                        isActive={pageNum === currentPage}
                        onRenderComplete={handleRenderMetric}
                      />
                    ) : (
                      <Skeleton
                        height={pageHeight}
                        width={pageWidth}
                        animate={pageNum === currentPage}
                      />
                    )}
                    {pdfiumDocument && canRender && pageNum >= visibleRange.firstVisible &&
                      pageNum <= visibleRange.lastVisible && (
                      <PdfPageOverlay
                        key={pdfiumDocument.docId}
                        docId={pdfiumDocument.docId}
                        pageNumber={pageNum}
                        pageWidth={basePageSize?.width ?? pageBaseWidth}
                        pageHeight={basePageSize?.height ?? pageBaseHeight}
                        scale={renderScale}
                        rotation={rotation}
                        searchQuery={query}
                        activeOccurrence={activeMatch?.page === pageNum ? activeHit - activeMatch.firstHit : -1}
                      />
                    )}
                    {annotations
                      ?.filter((annotation) => annotation.page === pageNum)
                      .flatMap((annotation) =>
                        parseAnnotationRects(
                          annotation.rects,
                          basePageSize?.width ?? pageBaseWidth,
                          basePageSize?.height ?? pageBaseHeight,
                          rotation,
                        ).map((rect, index) => (
                          <span
                            key={`annotation-${annotation.id}-${index}`}
                            className="pdf-viewer-annotation-highlight"
                            title={
                              annotation.comment ||
                              annotation.selected_text ||
                              annotation.annotation_kind ||
                              undefined
                            }
                            style={{
                              left: `${rect.x * 100}%`,
                              top: `${rect.y * 100}%`,
                              width: `${rect.width * 100}%`,
                              height: `${rect.height * 100}%`,
                              backgroundColor:
                                annotation.color || "#ffd43b",
                            }}
                          />
                        )),
                      )}
                    {marker && syncTexCoords && (
                        <span
                          key={`synctex-${syncTexCoords.requestId ?? 0}-${syncTexCoords.page}`}
                          className="pdf-viewer-synctex-marker"
                          style={{
                            left: marker.x * renderScale - 8,
                            top: marker.y * renderScale - 8,
                          }}
                        />
                      )}
                  </Box>
                );
              })}
              <Box
                aria-hidden="true"
                style={{ height: bottomSpacerHeight, flex: "0 0 auto" }}
              />
            </Box>
          )}
        </Box>
      </Box>
    );

    return (
      <Box
        h="100%"
        className={
          isFullscreen
            ? "pdf-viewer-container focus-pdf-viewer"
            : "pdf-viewer-container"
        }
        style={{ display: "flex", flexDirection: "column" }}
      >
        {/* Keep the toolbar mounted (it holds the focused button and the hooks
            above stay valid) but give its row to the page in full screen. */}
        <Box
          style={{
            display: "flex",
            flexDirection: "column",
            flex: "0 0 auto",
            maxHeight: isFullscreen ? 0 : "none",
            opacity: isFullscreen ? 0 : 1,
            overflow: "hidden",
            pointerEvents: isFullscreen ? "none" : undefined,
            transition: "max-height 120ms ease, opacity 120ms ease",
          }}
        >
          <PdfToolbar
            currentPage={currentPage}
            numPages={numPages}
            scale={scale}
            zoomMode={zoomMode}
            renderMetric={renderMetric?.pageNumber === currentPage ? renderMetric : null}
            isSearchOpen={isSearchOpen}
            isFullscreen={isFullscreen}
            sidePanel={sidePanel}
            syncTexEnabled={scrollSync}
            canInvertSyncTex={Boolean(onSyncTexInverse)}
            splitVertical={workspaceSplit ? workspaceSplit === "y" : splitViewMode === "vertical"}
            onToggleSplitView={onWorkspaceSplit ?? handleToggleSplitView}
            onPageChange={handlePageChange}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onScaleChange={handleScaleChange}
            onFitToWidth={handleFitToWidth}
            onFitToPage={handleFitToPage}
            onRotateClockwise={handleRotateClockwise}
            onToggleSearch={handleToggleSearch}
            onToggleSidePanel={handleToggleSidePanel}
            onToggleFullscreen={handleToggleFullscreen}
            onToggleSyncTex={handleToggleSyncTex}
            onDownload={handleDownload}
            onPrint={handlePrint}
            onCopyPageText={handleCopyPageText}
            onCopyPageLink={handleCopyPageLink}
            onExportPageImage={handleExportPageImage}
          />
        </Box>

        {isSearchOpen && (
          <Group
            gap={6}
            px={6}
            py={5}
            wrap="nowrap"
            bg="var(--mantine-color-body)"
            style={{
              borderBottom: "1px solid var(--mantine-color-default-border)",
              flexShrink: 0,
            }}
          >
            <TextInput
              ref={searchInputRef}
              data-perf-target="pdf-search"
              size="xs"
              value={searchQuery}
              onChange={(event) => {
                pendingSearchStep.current = null;
                setSearchQuery(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleSearchStep(event.shiftKey ? -1 : 1);
                if (event.key === "Escape") setSearchOpen(false);
              }}
              placeholder={t("pdfViewer.search.placeholder")}
              aria-label={t("pdfViewer.search.placeholder")}
              leftSection={<IconSearch size={14} />}
              style={{ flex: 1, minWidth: 120 }}
            />
            <Text
              size="xs"
              c="dimmed"
              style={{ whiteSpace: "nowrap" }}
              aria-live="polite"
            >
              {searchIndexingPage || (searchQuery.trim().length >= 2 && !query)
                ? t("pdfViewer.search.indexing", {
                    current: searchIndexingPage ?? 1,
                    total: numPages,
                  })
                : searchMatches.length > 0
                  ? t("pdfViewer.search.summary", {
                      current: activeHit === -1 ? "–" : activeHit + 1,
                      pages: searchMatches.length,
                      hits: searchMatchTotal,
                    })
                  : query
                    ? t("pdfViewer.search.noHits")
                    : t("pdfViewer.search.minChars")}
            </Text>
            <Tooltip label={t("pdfViewer.search.previous")}>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="xs"
                aria-label={t("pdfViewer.search.previous")}
                disabled={searchMatches.length === 0}
                onClick={() => handleSearchStep(-1)}
              >
                <IconChevronUp size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("pdfViewer.search.next")}>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="xs"
                aria-label={t("pdfViewer.search.next")}
                disabled={searchMatches.length === 0}
                onClick={() => handleSearchStep(1)}
              >
                <IconChevronDown size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("pdfViewer.search.close")}>
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                size="xs"
                aria-label={t("pdfViewer.search.close")}
                onClick={() => setSearchOpen(false)}
              >
                <IconX size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        )}

        {viewerBody}
      </Box>
    );
  },
);

interface PdfPageOverlayProps {
  docId: string;
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  scale: number;
  rotation: number;
  searchQuery: string;
  activeOccurrence: number;
}

const PdfPageOverlay = memo(function PdfPageOverlay({
  docId,
  pageNumber,
  pageWidth,
  pageHeight,
  scale,
  rotation,
  searchQuery,
  activeOccurrence,
}: PdfPageOverlayProps) {
  const [layout, setLayout] = useState<PdfiumPageTextResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    void fetchPdfPageLayout(docId, pageNumber)
      .then((response) => {
        if (!cancelled) setLayout(response);
      })
      .catch((error) => {
        debugLog("warn", "PDFIUM_UI", "page-layout-failed", {
          docId,
          pageNumber,
          error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [docId, pageNumber]);

  const highlights = useMemo(() => layout && searchQuery
    ? pageTextMatches(layout, pageWidth, pageHeight, searchQuery)
    : [], [layout, pageWidth, pageHeight, searchQuery]);
  const lines = useMemo(() => {
    if (!layout?.chars?.length) return [];
    // Measure once per layout, independent of zoom, without forcing a DOM
    // layout for each line. Fit the transparent selection to the PDF run.
    const context = typeof CanvasRenderingContext2D === "undefined"
      ? null : document.createElement("canvas").getContext("2d");
    if (context) context.font = "100px sans-serif";
    return buildTextLines(layout.chars).map((line) => {
      const natural = (context?.measureText(line.text).width ?? 0) * line.height / 100;
      return { ...line, stretch: natural > 0 ? line.width / natural : 1 };
    });
  }, [layout]);
  if (!lines.length || pageWidth <= 0 || pageHeight <= 0) return null;
  const origin = rotatePagePoint({ x: 0, y: 0 }, { width: pageWidth, height: pageHeight }, rotation);

  return (
    <div className="pdf-viewer-page-overlay" style={{
      width: pageWidth * scale,
      height: pageHeight * scale,
      transformOrigin: "top left",
      transform: `translate(${origin.x * scale}px, ${origin.y * scale}px) rotate(${rotation}deg)`,
    }}>
      {highlights.flatMap((rects, occurrence) => rects.map((rect, index) => (
        <span
          key={`highlight-${occurrence}-${index}`}
          className="pdf-viewer-search-highlight"
          data-active={occurrence === activeOccurrence || undefined}
          style={{
            left: `${rect.x * 100}%`,
            top: `${rect.y * 100}%`,
            width: `${rect.width * 100}%`,
            height: `${rect.height * 100}%`,
          }}
        />
      )))}
        <div className="pdf-viewer-text-layer">
          {lines.map((line, index) => {
            const fontSize = Math.max(1, line.height * scale);
            return (
              <span
                key={`text-${index}`}
                className="pdf-viewer-text-line"
                style={{
                  left: line.x * scale,
                  top: line.y * scale,
                  width: "max-content",
                  height: fontSize,
                  transform: `scaleX(${line.stretch})`,
                  fontSize: `${fontSize}px`,
                  lineHeight: `${fontSize}px`,
                }}
              >
                {line.text}
              </span>
            );
          })}
        </div>
    </div>
  );
});

function usePdfiumRender(
  { docId, pageNumber, rotation, scale, devicePixelRatio }: PdfiumRenderPageRequest,
  isActive: boolean,
  thumbnail: boolean,
  attempt = 0,
) {
  const [result, setResult] = useState<{
    response: PdfiumRenderPageResponse;
    startedAt: number;
    reused: boolean;
  } | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const subscription = useRef<CancellableRender<PdfiumRenderPageResponse> | null>(null);

  // Only a new image identity (or retry) ends the subscription. Keep the
  // previous full-size image visible while replacing it at a different zoom.
  useEffect(() => {
    if (thumbnail) setResult(null);
    setRenderError(null);
    return () => {
      subscription.current?.cancel();
      subscription.current = null;
    };
  }, [docId, pageNumber, rotation, scale, devicePixelRatio, thumbnail, attempt]);

  useEffect(() => {
    const priority = thumbnail ? RENDER_PRIORITY_THUMBNAIL
      : isActive ? RENDER_PRIORITY_ACTIVE : RENDER_PRIORITY_BUFFER;
    if (subscription.current) {
      subscription.current.setPriority(priority);
      return;
    }

    const start = () => {
      const request = { docId, pageNumber, rotation, scale, devicePixelRatio };
      const startedAt = performance.now();
      const job = pdfRenderQueue.enqueue(request, priority);
      subscription.current = job;
      void job.promise.then(
        (response) => {
          if (subscription.current === job) {
            setResult({ response, startedAt, reused: job.reused });
          }
        },
        (error) => {
          if (subscription.current !== job) return;
          debugLog("error", "PDFIUM_UI", thumbnail ? "thumbnail-render-failed" : "page-render-failed", {
            ...request, error,
          });
          setRenderError(String(error));
        },
      );
    };

    // Let the active page enter the queue before even its own thumbnail.
    if (isActive && !thumbnail) {
      start();
      return;
    }
    const timer = window.setTimeout(start, isActive ? 0 : thumbnail ? 80 : 40);
    return () => window.clearTimeout(timer);
  }, [docId, pageNumber, rotation, scale, devicePixelRatio, thumbnail, attempt, isActive]);

  return { result, renderError };
}

interface PdfiumRenderedPageProps {
  docId: string;
  pageNumber: number;
  scale: number;
  rotation: number;
  width: number;
  height: number;
  isActive: boolean;
  onRenderComplete: (metric: PdfRenderMetric) => void;
}

const PdfiumRenderedPage = memo(function PdfiumRenderedPage({
  docId,
  pageNumber,
  scale,
  rotation,
  width,
  height,
  isActive,
  onRenderComplete,
}: PdfiumRenderedPageProps) {
  const { t } = useTranslation();
  const [renderAttempt, setRenderAttempt] = useState(0);
  const { result, renderError } = usePdfiumRender(
    { docId, pageNumber, scale, rotation, devicePixelRatio: getPdfiumDevicePixelRatio() },
    isActive, false, renderAttempt,
  );
  const loadedMetric = useRef<PdfRenderMetric | null>(null);

  // Promoting a preloaded page doesn't fire another image load. Display its
  // existing metric without reporting a second load for the original IPC.
  useEffect(() => {
    if (isActive && loadedMetric.current) {
      onRenderComplete(loadedMetric.current);
    }
  }, [isActive, onRenderComplete]);

  if (renderError) {
    return (
      <Box
        h="100%"
        w="100%"
        bg="var(--app-surface)"
        p="sm"
        style={{ display: "grid", placeItems: "center" }}
      >
        <Stack gap="xs" align="center">
          <Text size="xs" c="var(--app-danger)" ta="center">
            {t("pdfViewer.errors.pageRenderFailed", { message: renderError })}
          </Text>
          <Button
            size="xs"
            variant="light"
            onClick={() => setRenderAttempt((attempt) => attempt + 1)}
          >
            {t("pdfViewer.errors.retry")}
          </Button>
        </Stack>
      </Box>
    );
  }

  if (!result) {
    return (
      <Skeleton
        height={height}
        width={width}
        animate={isActive}
      />
    );
  }

  const { response: renderedPage, startedAt, reused } = result;
  return (
    <img
      src={convertFileSrc(renderedPage.imagePath)}
      alt={t("pdfViewer.pageAlt", { page: pageNumber })}
      draggable={false}
      className="pdf-viewer-rust-page-image"
      data-cache-hit={reused || renderedPage.cacheHit || undefined}
      data-perf-target="pdf-page"
      onLoad={() => {
        markPerf("pdf:image-loaded");
        const metric: PdfRenderMetric = {
          backend: "pdfium",
          pageNumber,
          totalTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
          nativeTimeMs: reused ? 0 : renderedPage.renderTimeMs,
          pageLoadTimeMs: reused ? 0 : renderedPage.pageLoadTimeMs,
          rasterTimeMs: reused ? 0 : renderedPage.rasterTimeMs,
          encodeTimeMs: reused ? 0 : renderedPage.encodeTimeMs,
          cacheHit: reused || renderedPage.cacheHit,
        };
        loadedMetric.current = metric;
        onRenderComplete(reused ? metric : { ...metric, probe: renderedPage.probe });
      }}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        userSelect: "none",
      }}
    />
  );
});

interface StackPdfiumThumbnailListProps {
  docId: string;
  currentPage: number;
  numPages: number;
  pageSizes: PdfiumPageSize[];
  rotation: number;
  thumbnailWidth: number;
  onPageChange: (page: number) => void;
}

const StackPdfiumThumbnailList = memo(function StackPdfiumThumbnailList({
  docId,
  currentPage,
  numPages,
  pageSizes,
  rotation,
  thumbnailWidth,
  onPageChange,
}: StackPdfiumThumbnailListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    if (node.clientHeight > 0) setViewportHeight(node.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const nextHeight = entries[0]?.contentRect.height ?? 0;
      if (nextHeight > 0) setViewportHeight(nextHeight);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [docId, numPages]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const isQuarterTurn = rotation % 180 !== 0;
  const slotPreviewHeight = useMemo(() => {
    let maxRatio = 0;
    for (const size of pageSizes) {
      const width = isQuarterTurn ? size.height : size.width;
      const height = isQuarterTurn ? size.width : size.height;
      const ratio = height / Math.max(1, width);
      if (ratio > maxRatio) maxRatio = ratio;
    }
    if (maxRatio === 0) maxRatio = DEFAULT_PAGE_HEIGHT / DEFAULT_PAGE_WIDTH;
    return Math.max(1, Math.round(thumbnailWidth * maxRatio));
  }, [isQuarterTurn, pageSizes, thumbnailWidth]);
  const rowHeight = slotPreviewHeight + THUMBNAIL_ROW_EXTRA;
  const overscan = 3;
  const firstVisible = Math.max(
    1,
    Math.floor(Math.max(0, scrollTop - THUMBNAIL_PADDING) / rowHeight) + 1,
  );
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2;
  const start = Math.max(1, firstVisible - overscan);
  const end = Math.min(numPages, Math.max(start, firstVisible + visibleCount - 1));
  const topSpacer = THUMBNAIL_PADDING + (start - 1) * rowHeight;
  const bottomSpacer =
    THUMBNAIL_PADDING + Math.max(0, numPages - end) * rowHeight;

  return (
    <div
      ref={scrollRef}
      onScroll={(event) => {
        const nextTop = event.currentTarget.scrollTop;
        if (frameRef.current !== null) return;
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          setScrollTop(nextTop);
        });
      }}
      style={{ flex: 1, minHeight: 0, overflowY: "auto" }}
    >
      <div style={{ height: topSpacer }} />
      {Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => {
        const pageNum = start + index;
        const pageSize = pageSizes[pageNum - 1];
        const displayWidth = isQuarterTurn
          ? (pageSize?.height ?? DEFAULT_PAGE_HEIGHT)
          : (pageSize?.width ?? DEFAULT_PAGE_WIDTH);
        const displayHeight = isQuarterTurn
          ? (pageSize?.width ?? DEFAULT_PAGE_WIDTH)
          : (pageSize?.height ?? DEFAULT_PAGE_HEIGHT);
        const previewHeight = Math.max(
          1,
          Math.round(thumbnailWidth * (displayHeight / displayWidth)),
        );

        return (
          <div
            key={pageNum}
            style={{
              height: rowHeight,
              padding: `0 ${THUMBNAIL_PADDING}px`,
              overflow: "hidden",
            }}
          >
            <button
              className="pdf-viewer-thumbnail"
              data-active={pageNum === currentPage || undefined}
              aria-current={pageNum === currentPage ? "page" : undefined}
              onClick={() => onPageChange(pageNum)}
              style={{ margin: 0 }}
            >
              <Box
                className="pdf-viewer-thumbnail-preview"
                style={{
                  width: thumbnailWidth,
                  height: previewHeight,
                }}
              >
                {pageSize ? (
                  <PdfiumThumbnailPreview
                    docId={docId}
                    pageNumber={pageNum}
                    pageSize={pageSize}
                    rotation={rotation}
                    thumbnailWidth={thumbnailWidth}
                    isActive={pageNum === currentPage}
                  />
                ) : (
                  <Text size="xs" c="dimmed">
                    {pageNum}
                  </Text>
                )}
              </Box>
              <Text size="xs" c={pageNum === currentPage ? "blue" : "dimmed"}>
                {pageNum}
              </Text>
            </button>
          </div>
        );
      })}
      <div style={{ height: bottomSpacer }} />
    </div>
  );
});

interface PdfiumThumbnailPreviewProps {
  docId: string;
  pageNumber: number;
  pageSize: PdfiumPageSize;
  rotation: number;
  thumbnailWidth: number;
  isActive: boolean;
}

export const PdfiumThumbnailPreview = memo(function PdfiumThumbnailPreview({
  docId,
  pageNumber,
  pageSize,
  rotation,
  thumbnailWidth,
  isActive,
}: PdfiumThumbnailPreviewProps) {
  const { t } = useTranslation();
  const isQuarterTurn = rotation % 180 !== 0;
  const displayWidth = isQuarterTurn ? pageSize.height : pageSize.width;
  const scale = thumbnailWidth / Math.max(1, displayWidth);
  const { result, renderError } = usePdfiumRender(
    { docId, pageNumber, scale, rotation, devicePixelRatio: 1 },
    isActive, true,
  );

  if (renderError) {
    return (
      <Text size="xs" c="var(--app-danger)" ta="center">
        {pageNumber}
      </Text>
    );
  }

  if (!result) {
    return <Skeleton height="100%" width="100%" animate={isActive} />;
  }

  return (
    <img
      src={convertFileSrc(result.response.imagePath)}
      alt={t("pdfViewer.thumbnailAlt", { page: pageNumber })}
      draggable={false}
      className="pdf-viewer-rust-thumbnail-image"
    />
  );
});

PdfViewerContainer.displayName = "PdfViewerContainer";
