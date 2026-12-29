import React, {
  useState,
  useMemo,
  useCallback,
  useRef,
  useEffect,
  useDeferredValue,
} from "react";
import { preloadLocalMonaco } from "../../services/monacoLoader";
import { useTranslation } from "react-i18next";
import { notifications } from "@mantine/notifications";
import {
  Table,
  ScrollArea,
  Group,
  Text,
  TextInput,
  Badge,
  Paper,
  Tooltip,
  ActionIcon,
  Box,
  Menu,
  Modal,
  Stack,
  Select,
  Checkbox,
  Button,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faSearch,
  faSort,
  faSortUp,
  faSortDown,
  faStar,
  faTrash,
  faExternalLinkAlt,
  faFolderOpen,
  faPlus,
  faFile,
  faFileAlt,
  faProjectDiagram,
  faTable,
  faColumns,
  faExchangeAlt,
  faFileImport,
  faFileCirclePlus,
  faFilter,
  faDatabase,
  faBookOpen,
  faThLarge,
  faCartPlus,
  faCheck,
  faEraser,
  faEye,
  faLayerGroup,
  faMinus,
  faPenToSquare,
  faBasketShopping,
  faUndo,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { EmptyState } from "../ui";
import { creatorEnabled, readerEnabled } from "../../features/creator/availability";
import { ExerciseMenu, rowMenu } from "../../features/creator/ExerciseMenu";
import type { OpenCreator } from "../../features/creator/DraftHost";
import type { BasketReport } from "../../services/quickInsert";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { solutionColumns, solutionInfo, type OpenSolution } from "./solutionLinks";
import { useSettingsStore } from "../../stores/settingsStore";
import {
  useInsertBasketStore,
  type InsertBasketItem,
} from "../../stores/insertBasketStore";
import { useFavoriteResourceStore } from "../../stores/favoriteResourceStore";
import { NewDocumentFromBasketModal } from "./NewDocumentFromBasketModal";
import { BasketSetsModal } from "./BasketSetsModal";
import styles from "./Basket.module.css";
import { markPerf } from "../../services/perfMarks";
import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import { useTagStore } from "../../stores/tagStore";
import { TagFilterBar } from "../tags/TagFilterBar";
import { BulkTagMenu } from "../tags/BulkTagMenu";
import { TagCellEditor } from "../tags/TagCellEditor";
import { filterResourcesByTags, hasActiveTagFilter } from "./tagFiltering";
import { invoke } from "@tauri-apps/api/core";
import {
  KIND_OPTIONS,
  getColumnsWithDiscoveredMeta,
  loadColumnPreferences,
  saveColumnPreferences,
  ColumnDef,
} from "../../config/columnConfig";

const ExerciseFeed = React.lazy(() => import("./ExerciseFeed"));
const BasketWorkspace = React.lazy(() => import("./InsertBasketPanel").then(module => ({ default: module.BasketWorkspace })));
const VisualGraphView = React.lazy(() =>
  import("./VisualGraphView").then((module) => ({
    default: module.VisualGraphView,
  })),
);

interface DatabaseViewProps {
  onOpenSolution?: OpenSolution;
  onOpenFile?: (path: string) => void;
  onOpenTemplateModal?: () => void;
  canInsert?: boolean;
  /** Title of the document that receives the basket. Shown in the bottom bar. */
  insertTargetTitle?: string;
  /** Reads and inserts every basket item with a single editor undo step. */
  onAddToDocument?: (items: InsertBasketItem[]) => Promise<BasketReport | void>;
  onOpenCreator?: OpenCreator;
  /** Opens the right panel on the basket list and preview. */
  onPreviewBasket?: () => void;
  /** Opens the Bibliography workspace filtered by the given tag name. */
  onOpenBibliography?: (tagName: string) => void;
}

type SortDirection = "asc" | "desc" | null;

interface SortState {
  column: string | null;
  direction: SortDirection;
}

export const DatabaseView = React.memo(
  ({
    onOpenFile,
    onOpenSolution,
    onOpenTemplateModal,
    canInsert,
    insertTargetTitle,
    onAddToDocument,
    onOpenCreator,
    onPreviewBasket,
    onOpenBibliography,
  }: DatabaseViewProps) => {
    const { t } = useTranslation();
    // Kind labels come from i18n, so the select follows the app language.
    const kindOptions = useMemo(
      () =>
        KIND_OPTIONS.map((option) => ({
          value: option.value,
          label: t(`database.table.kinds.${option.value}`, {
            defaultValue: option.label,
          }),
        })),
      [t],
    );
    // Granular selectors - prevents re-renders when unrelated state changes
    const allLoadedResources = useDatabaseStore(
      (state) => state.allLoadedResources,
    );
    const loadedCollections = useDatabaseStore(
      (state) => state.loadedCollections,
    );
    const selectResource = useDatabaseStore((state) => state.selectResource);
    const activeResourceId = useDatabaseStore(
      (state) => state.activeResourceId,
    );
    const deleteResource = useDatabaseStore((state) => state.deleteResource);
    const moveResource = useDatabaseStore((state) => state.moveResource);
    const favoriteIds = useFavoriteResourceStore((state) => state.ids);
    const toggleFavorite = useFavoriteResourceStore((state) => state.toggle);
    const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
    const [favoritesOnly, setFavoritesOnly] = useState(false);
    const fullCollections = useDatabaseStore((state) => state.collections); // Get all collections for move list

    // Files picked for insertion, in the order the user added them.
    const basketItems = useInsertBasketStore((state) => state.items);
    const addBasketItems = useInsertBasketStore((state) => state.addMany);
    const replaceBasket = useInsertBasketStore((state) => state.replace);
    const canUndo = useInsertBasketStore((state) => !!state.previous);
    const undo = useInsertBasketStore((state) => state.undo);
    const storageError = useInsertBasketStore((state) => state.storageError);
    const [setsOpen, setSetsOpen] = useState(false);
    const scope = useInsertBasketStore(state => state.scope);
    const [workspace, setWorkspace] = useState<{ id?: string }>();
    const returnFocus = useRef<HTMLElement | null>(null);
    const openWorkspace = (id?: string) => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setWorkspace({ id });
    };
    useEffect(() => {
      if (!workspace && returnFocus.current) {
        returnFocus.current.focus({ preventScroll: true });
        returnFocus.current = null;
      }
    }, [workspace]);
    const toggleBasketItem = useInsertBasketStore((state) => state.toggle);
    const clearBasket = useInsertBasketStore((state) => state.clear);
    const [isAddingToDocument, setIsAddingToDocument] = useState(false);
    const [report, setReport] = useState<BasketReport>();
    const [insertError, setInsertError] = useState("");
    const [newDocumentOpen, setNewDocumentOpen] = useState(false);

    // Lookup data for ID-to-name conversion in hierarchy columns
    const fields = useTypedMetadataStore((state) => state.fields);
    const chapters = useTypedMetadataStore((state) => state.chapters);
    const sections = useTypedMetadataStore((state) => state.sections);
    const subsections = useTypedMetadataStore((state) => state.subsections);
    const fileTypes = useTypedMetadataStore((state) => state.fileTypes);
    const exerciseTypes = useTypedMetadataStore((state) => state.exerciseTypes);
    const documentTypes = useTypedMetadataStore((state) => state.documentTypes);
    const tableTypes = useTypedMetadataStore((state) => state.tableTypes);
    const figureTypes = useTypedMetadataStore((state) => state.figureTypes);
    const tagCatalog = useTagStore((state) => state.tags);
    const resourceTags = useTagStore((state) => state.resourceTags);
    const loadTags = useTagStore((state) => state.loadTags);
    const loadResourceTags = useTagStore((state) => state.loadResourceTags);
    const tagFilter = useTagStore((state) => state.tableTagFilter);
    const setTagFilter = useTagStore((state) => state.setTableTagFilter);

    // Lookup maps for quick ID-to-name conversion
    const lookupMaps = useMemo(
      () => ({
        fieldId: new Map(fields.map((f) => [f.id, f.name])),
        chapters: new Map(chapters.map((c) => [c.id, c.name])),
        sections: new Map(sections.map((s) => [s.id, s.name])),
        subsections: new Map(subsections.map((s) => [s.id, s.name])),
        fileTypeId: new Map(fileTypes.map((t) => [t.id, t.name])),
        exerciseTypes: new Map(exerciseTypes.map((t) => [t.id, t.name])),
        documentTypeId: new Map(documentTypes.map((t) => [t.id, t.name])),
        tableTypeId: new Map(tableTypes.map((t) => [t.id, t.name])),
        figureTypeId: new Map(figureTypes.map((t) => [t.id, t.name])),
      }),
      [
        fields,
        chapters,
        sections,
        subsections,
        fileTypes,
        exerciseTypes,
        documentTypes,
        tableTypes,
        figureTypes,
      ],
    );

    // Helper function to convert ID(s) to name(s) for display and filtering
    const getDisplayValue = useCallback(
      (colKey: string, rawValue: any): string => {
        if (colKey === "solvedProoved" && typeof rawValue === "boolean") {
          return t(rawValue ? "solution.solved" : "solution.unsolved");
        }
        if (colKey === "solutionState" && rawValue) return t(`solution.${rawValue}`);
        if (rawValue === 0) return "0";
        if (!rawValue) return "";

        const lookupMap = lookupMaps[colKey as keyof typeof lookupMaps];
        if (!lookupMap) {
          // No lookup map for this column, return as-is
          if (Array.isArray(rawValue)) {
            return rawValue.join(", ");
          }
          return String(rawValue);
        }

        // Handle array values (chapters, sections, subsections, exerciseTypes)
        if (Array.isArray(rawValue)) {
          return rawValue.map((id) => lookupMap.get(id) || id).join(", ");
        }

        // Handle single value (fieldId, fileTypeId, etc.)
        return lookupMap.get(rawValue) || rawValue;
      },
      [lookupMaps, t],
    );

    const [globalSearch, setGlobalSearch] = useState("");
    const [columnFilters, setColumnFilters] = useState<Record<string, string>>(
      {},
    );
    const deferredGlobalSearch = useDeferredValue(
      globalSearch.trim().toLowerCase(),
    );
    const deferredColumnFilters = useDeferredValue(columnFilters);
    const [sort, setSort] = useState<SortState>({
      column: null,
      direction: null,
    });
    const [viewMode, setViewMode] = useState<"table" | "graph" | "cards" | "reading">(() =>
      useSettingsStore.getState().settings.database.defaultView === "graph"
        ? "graph"
        : "table",
    );
    const [showColumnFilters, setShowColumnFilters] = useState(false);
    const scrollViewportRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
    const [focusRowId, setFocusRowId] = useState<string | null>(null);
    // First non-empty table render is the one the perf harness times.
    const rowsRenderMarked = useRef(false);

    // Multi-selection state
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    // Last clicked ID for shift-selection range
    const [lastClickedId, setLastClickedId] = useState<string | null>(null);

    // New: Kind filter and column visibility state with persistence
    const [kindFilter, setKindFilter] = useState<string>(() => {
      const saved = loadColumnPreferences().kindFilter;
      // Drop a saved kind that no longer exists in the table (for example an
      // old "document" value), so the table cannot start empty.
      return KIND_OPTIONS.some((option) => option.value === saved)
        ? saved
        : "all";
    });
    const [visibleColumns, setVisibleColumns] = useState<string[]>(() => {
      const saved = loadColumnPreferences().visibleColumns;
      return saved.length > 0
        ? saved
        : ["title", "collection", "kind", "fieldId", "chapters", "difficulty", "solutionState", "solutionCount"];
    });

    // Save preferences when they change
    useEffect(() => {
      saveColumnPreferences(visibleColumns, kindFilter);
    }, [visibleColumns, kindFilter]);

    // Ensure lookup data is loaded when collections are available
    useEffect(() => {
      const loadData = async () => {
        if (loadedCollections.length > 0) {
          // Load lookup data for the first loaded collection (current limitation: hierarchies are per-collection)
          // In the future, we might want to merge lookup data from multiple collections
          await useTypedMetadataStore
            .getState()
            .loadAllLookupData(loadedCollections[0]);
        }
      };

      loadData();
    }, [loadedCollections]);

    useEffect(() => {
      void loadTags();
      void loadResourceTags();
    }, [loadedCollections, loadTags, loadResourceTags]);

    useEffect(() => {
      // Scroll to active resource when switching to table view or changing selection
      if (
        viewMode === "table" && !workspace &&
        activeResourceId &&
        rowRefs.current[activeResourceId]
      ) {
        rowRefs.current[activeResourceId]?.scrollIntoView?.({
          behavior: "smooth",
          block: "center",
        });
      }
    }, [viewMode, activeResourceId]);

    // Filter resources by kind first, then by .tex extension
    const filteredByKind = useMemo(() => {
      let result = allLoadedResources.filter(
        (r) =>
          r.path.toLowerCase().endsWith(".tex") ||
          r.path.toLowerCase().endsWith(".bib") ||
          r.path.toLowerCase().endsWith(".sty") ||
          r.path.toLowerCase().endsWith(".cls") ||
          r.path.toLowerCase().endsWith(".dtx") ||
          r.path.toLowerCase().endsWith(".ins"),
      );
      if (kindFilter && kindFilter !== "all") {
        result = result.filter((r) => r.kind === kindFilter);
      }
      return result.map((row) => {
        const computed = solutionColumns(row);
        return Object.keys(computed).length ? { ...row, metadata: { ...row.metadata, ...computed } } : row;
      });
    }, [allLoadedResources, kindFilter]);

    // Count tagged resources hidden by the table's extension/kind filter so
    // the tag filter bar can explain the difference from Tag Studio counts.
    const hiddenTaggedCount = useMemo(() => {
      if (!hasActiveTagFilter(tagFilter)) return 0;
      const matched = filterResourcesByTags(
        allLoadedResources,
        resourceTags,
        tagFilter,
      );
      const visibleIds = new Set(filteredByKind.map((resource) => resource.id));
      return matched.filter((resource) => !visibleIds.has(resource.id)).length;
    }, [tagFilter, allLoadedResources, resourceTags, filteredByKind]);

    const activeSingleFilterTag = useMemo(() => {
      const values = [
        ...tagFilter.allOf,
        ...tagFilter.anyOf,
        ...tagFilter.noneOf,
      ];
      if (values.length !== 1) return undefined;
      const value = values[0];
      const normalized = value.trim().toLowerCase();
      return (
        tagCatalog.find((tag) => tag.id === value) ??
        tagCatalog.find((tag) => tag.nameKey === normalized)
      );
    }, [tagFilter, tagCatalog]);

    // Scan all resources to find all unique metadata keys
    const discoveredMetaKeys = useMemo(() => {
      const metaKeys = new Set<string>();
      filteredByKind.forEach((r) => {
        if (r.metadata) {
          Object.keys(r.metadata).forEach((k) => metaKeys.add(k));
        }
      });
      return metaKeys;
    }, [filteredByKind]);

    // Get columns based on kindFilter with discovered metadata merged in.
    // Column labels live in i18n (`database.columns.<key>`); keys without a
    // translation, such as metadata discovered at runtime, keep the label
    // from the column config.
    const availableColumns: ColumnDef[] = useMemo(() => {
      const activeKind = kindFilter === "all" ? "file" : kindFilter;
      return getColumnsWithDiscoveredMeta(activeKind, discoveredMetaKeys).map(
        (col) => ({
          ...col,
          label: t(`database.columns.${col.key}`, {
            defaultValue: col.label,
          }),
        }),
      );
    }, [kindFilter, discoveredMetaKeys, t]);

    // Final visible columns filtered by user preferences. If the saved list
    // only names columns of another kind, fall back to the standard columns so
    // the table never renders with no columns.
    const columns = useMemo(() => {
      const selected = availableColumns.filter((col) =>
        visibleColumns.includes(col.key),
      );
      if (selected.length > 0) return selected;
      const standardColumns = availableColumns.filter((col) =>
        ["title", "collection", "kind"].includes(col.key),
      );
      return standardColumns.length > 0
        ? standardColumns
        : availableColumns.slice(0, 3);
    }, [availableColumns, visibleColumns]);

    const toggleColumnVisibility = useCallback((key: string) => {
      setVisibleColumns((prev) => {
        if (prev.includes(key)) {
          return prev.filter((k) => k !== key);
        }
        return [...prev, key];
      });
    }, []);

    const handleColumnFilterChange = (col: string, value: string) => {
      setColumnFilters((prev) => ({
        ...prev,
        [col]: value,
      }));
    };

    const handleSort = (col: string) => {
      setSort((prev) => {
        if (prev.column !== col) return { column: col, direction: "asc" };
        if (prev.direction === "asc") return { column: col, direction: "desc" };
        return { column: null, direction: null };
      });
    };

    // Build the expensive metadata text only when resources change, rather
    // than JSON-stringifying every row after each keypress.
    const globalSearchText = useMemo(
      () =>
        new Map(
          filteredByKind.map((resource) => [
            resource,
            [
              resource.title || "",
              resource.id,
              resource.collection,
              resource.path,
              JSON.stringify(resource.metadata ?? {}),
              getDisplayValue("solutionState", resource.metadata?.solutionState),
              resource.solutionLinks?.map((link) => `${link.title} ${link.method ?? ""}`).join(" "),
              (resourceTags[resource.id] || [])
                .map((tag) => tag.name)
                .join(" "),
            ]
              .join("\0")
              .toLowerCase(),
          ]),
        ),
      [filteredByKind, resourceTags, getDisplayValue],
    );

    const filteredData = useMemo(() => {
      let result = filteredByKind;

      // Helper to get raw value from row
      const getRawValue = (row: (typeof result)[0], col: string): any => {
        if (col === "title")
          return row.title || row.path.split(/[/\\]/).pop() || row.id;
        if (col === "collection") return row.collection;
        if (col === "kind") return row.kind;
        return row.metadata?.[col];
      };

      // 0. Tag filter (AND / OR / NOT) runs before column filters.
      result = filterResourcesByTags(result, resourceTags, tagFilter);

      if (favoritesOnly) {
        result = result.filter((resource) => favoriteSet.has(resource.id));
      }

      // 1. Global Search
      if (deferredGlobalSearch) {
        result = result.filter((resource) =>
          globalSearchText.get(resource)?.includes(deferredGlobalSearch),
        );
      }

      // 2. Column Filters - use getDisplayValue for ID-to-name conversion
      Object.entries(deferredColumnFilters).forEach(([col, filterValue]) => {
        if (!filterValue) return;
        const filterLower = filterValue.toLowerCase();
        result = result.filter((row) => {
          const rawVal = getRawValue(row, col);
          const displayVal = getDisplayValue(col, rawVal);
          return displayVal.toLowerCase().includes(filterLower);
        });
      });

      // 3. Sorting - use getDisplayValue for proper name-based sorting
      if (sort.column && sort.direction) {
        result = [...result].sort((a, b) => {
          const rawA = getRawValue(a, sort.column!);
          const rawB = getRawValue(b, sort.column!);
          if (typeof rawA === "number" && typeof rawB === "number") {
            return sort.direction === "asc" ? rawA - rawB : rawB - rawA;
          }

          const valA = getDisplayValue(sort.column!, rawA).toLowerCase();
          const valB = getDisplayValue(sort.column!, rawB).toLowerCase();

          if (valA < valB) return sort.direction === "asc" ? -1 : 1;
          if (valA > valB) return sort.direction === "asc" ? 1 : -1;
          return 0;
        });
      }

      return result;
    }, [
      filteredByKind,
      deferredGlobalSearch,
      deferredColumnFilters,
      sort,
      globalSearchText,
      getDisplayValue,
      tagFilter,
      resourceTags,
      favoritesOnly,
      favoriteSet,
    ]);

    // Runs after the rows are in the DOM, before the browser paints them.
    React.useLayoutEffect(() => {
      if (filteredData.length > 0) {
        markPerf("db:table:layout", { rows: filteredData.length });
      }
    }, [filteredData.length]);

    // --- Insert basket ---------------------------------------------------
    const basketIds = useMemo(
      () => new Set(basketItems.map((item) => item.id)),
      [basketItems],
    );
    const basketOrder = useMemo(
      () => new Map(basketItems.map((item, index) => [item.id, index + 1])),
      [basketItems],
    );
    const toBasketItem = useCallback(
      (row: (typeof filteredData)[number]): InsertBasketItem => ({
        id: row.id,
        path: row.path,
        title: row.title,
        kind: row.kind,
        collection: row.collection,
      }),
      [],
    );
    const selectedTex = useMemo(() => creatorEnabled && selectedIds.size && viewMode === "table"
      ? filteredData.filter(row => selectedIds.has(row.id) && /\.tex$/i.test(row.path)).map(toBasketItem)
      : [], [filteredData, selectedIds, toBasketItem, viewMode]);
    // Only .tex files can be inserted. The rest stay visible but unselectable.
    const selectableVisibleIds = useMemo(
      () =>
        filteredData
          .filter((row) => row.path.toLowerCase().endsWith(".tex"))
          .map((row) => row.id),
      [filteredData],
    );
    const allVisibleSelected =
      selectableVisibleIds.length > 0 &&
      selectableVisibleIds.every((id) => basketIds.has(id));
    const someVisibleSelected = selectableVisibleIds.some((id) =>
      basketIds.has(id),
    );
    const hidden = basketItems.length - selectableVisibleIds.filter(id => basketIds.has(id)).length;
    const quickPreview = (id: string) => {
      selectResource(id);
      openWorkspace(id);
    };
    const handleToggleSelectAll = useCallback(() => {
      if (selectableVisibleIds.length === 0) return;
      if (allVisibleSelected) {
        const visible = new Set(selectableVisibleIds);
        replaceBasket(basketItems.filter(item => !visible.has(item.id)));
        return;
      }
      addBasketItems(
        filteredData
          .filter((row) => row.path.toLowerCase().endsWith(".tex"))
          .map(toBasketItem),
      );
    }, [
      selectableVisibleIds,
      allVisibleSelected,
      basketItems,
      replaceBasket,
      addBasketItems,
      filteredData,
      toBasketItem,
    ]);
    const handleToggleBasketRow = useCallback(
      (row: (typeof filteredData)[number]) => {
        toggleBasketItem(toBasketItem(row));
      },
      [toggleBasketItem, toBasketItem],
    );
    const showActions = readerEnabled || creatorEnabled;
    const exerciseMenu = (row: Resource, openHints?: () => void) => showActions && /\.tex$/i.test(row.path) &&
      <ExerciseMenu key={`${scope}:${row.id}:${row.path}`} title={row.title || row.path.split(/[/\\]/).pop() || row.id}
        scope={scope} resource={row} resources={allLoadedResources} basket={basketItems} replaceBasket={replaceBasket}
        tabIndex={viewMode === "table" && tabStopRowId !== row.id ? -1 : 0}
        disabled={isAddingToDocument} add={item => addBasketItems([toBasketItem(item)])} openSolution={onOpenSolution} openHints={openHints}
        openCreator={creatorEnabled && onOpenCreator ? () => onOpenCreator("workspace", [toBasketItem(row)]) : undefined}/>;
    const runInsertion = async (action: () => Promise<BasketReport | void>) => {
      if (isAddingToDocument) return;
      setIsAddingToDocument(true);
      try {
        const result = await action();
        setReport(result || undefined);
      } catch (error) {
        setReport(undefined);
        setInsertError((error instanceof Error ? error.message : String(error)) || t("database.basket.insertionReport"));
      } finally {
        setIsAddingToDocument(false);
      }
    };
    const dismissReport = () => {
      if (isAddingToDocument) return;
      setReport(undefined);
      setInsertError("");
    };

    const openRow = useCallback(
      (row: Resource) => {
        const { path } = row;
        markPerf("db:open-dispatch", { path });
        const answer = solutionInfo(row).answer;
        if (answer && onOpenSolution) onOpenSolution(answer.sourcePath, answer.id);
        else onOpenFile?.(path);
      },
      [onOpenFile, onOpenSolution],
    );

    // Roving tabindex: only one row is a tab stop. Arrow keys move between rows.
    const tabStopRowId =
      (focusRowId && filteredData.some((row) => row.id === focusRowId)
        ? focusRowId
        : null) ??
      filteredData.find((row) => row.id === activeResourceId)?.id ??
      filteredData[0]?.id;

    const moveRowFocus = useCallback(
      (id: string, key: string) => {
        const index = filteredData.findIndex((row) => row.id === id);
        if (index === -1) return;
        let target = index;
        if (key === "ArrowDown")
          target = Math.min(index + 1, filteredData.length - 1);
        else if (key === "ArrowUp") target = Math.max(index - 1, 0);
        else if (key === "Home") target = 0;
        else if (key === "End") target = filteredData.length - 1;
        const nextId = filteredData[target]?.id;
        if (!nextId) return;
        setFocusRowId(nextId);
        const element = rowRefs.current[nextId];
        element?.focus();
        element?.scrollIntoView({ block: "nearest" });
      },
      [filteredData],
    );

    const handleRowClick = useCallback(
      (row: Resource, event: React.MouseEvent) => {
        const { id } = row;
        // Multi-selection logic
        if (event.ctrlKey || event.metaKey) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
              next.delete(id);
            } else {
              next.add(id);
            }
            return next;
          });
          setLastClickedId(id);
          // Also set active resource for preview if it's the only one or just clicked
          selectResource(id);
        } else if (event.shiftKey && lastClickedId) {
          // Find range
          const allIds = filteredData.map((r) => r.id);
          const start = allIds.indexOf(lastClickedId);
          const end = allIds.indexOf(id);

          if (start !== -1 && end !== -1) {
            const range = allIds.slice(
              Math.min(start, end),
              Math.max(start, end) + 1,
            );
            setSelectedIds(new Set(range));
          }
          selectResource(id);
        } else {
          // Single select
          setSelectedIds(new Set([id]));
          setLastClickedId(id);
          selectResource(id);
          markPerf("db:selected", { id });
        }

        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) openRow(row);
      },
      [selectResource, openRow, filteredData, lastClickedId],
    );

    const activeResource = useMemo(
      () => allLoadedResources.find((r) => r.id === activeResourceId),
      [allLoadedResources, activeResourceId],
    );

    const handleRevealInFileExplorer = async () => {
      if (activeResource?.path) {
        // Reveal parent directory using system commands.
        try {
          // Remove filename to get parent directory
          const parentDir = activeResource.path.replace(/[/\\][^/\\]*$/, "");

          try {
            await invoke("reveal_path_cmd", { path: parentDir });
          } catch (e) {
            console.error("Failed to open explorer", e);
          }
        } catch (e) {
          console.error("Failed to calculate parent dir", e);
        }
      }
    };

    const handleDelete = useCallback(async () => {
      if (activeResourceId) {
        if (
          confirm(t("database.table.removeConfirm"))
        ) {
          await deleteResource(activeResourceId);
        }
      }
    }, [activeResourceId, deleteResource, t]);

    const handleMoveToCollection = useCallback(
      async (collectionName: string) => {
        if (!activeResource) return;
        try {
          await moveResource(activeResource.id, collectionName);
          notifications.show({
            title: t("documentActions.moveSuccess"),
            message: t("documentActions.moveSuccessMessage", {
              collection: collectionName,
            }),
            color: "green",
          });
        } catch (error) {
          notifications.show({
            title: t("documentActions.moveFailed"),
            message: error instanceof Error ? error.message : String(error),
            color: "orange",
          });
        }
      },
      [activeResource, moveResource, t],
    );

    const handleOpenInEditor = useCallback(() => {
      if (activeResource) openRow(activeResource);
    }, [activeResource, openRow]);

    const createFileWithContent = async (content: string) => {
      const collection = loadedCollections[0];
      try {
        const selectedPath = await import("@tauri-apps/plugin-dialog").then(
          ({ save }) =>
            save({
              defaultPath: "Untitled.tex",
              filters: [
                {
                  name: t("database.dialogs.texDocument"),
                  extensions: ["tex"],
                },
              ],
            }),
        );

        if (selectedPath) {
          await useDatabaseStore
            .getState()
            .createResource(selectedPath, collection, content);
        }
      } catch (err) {
        console.error("Failed to create file", err);
      }
    };

    const handleCreateFile = async (type: "empty" | "template") => {
      if (loadedCollections.length === 0) {
        alert(t("database.table.selectCollectionFirst"));
        return;
      }

      if (type === "empty") {
        await createFileWithContent("");
      } else if (type === "template") {
        if (onOpenTemplateModal) {
          onOpenTemplateModal();
        }
      }
    };

    const handleAddExistingFile = async () => {
      if (loadedCollections.length === 0) {
        alert(t("database.table.selectCollectionFirst"));
        return;
      }
      const collection = loadedCollections[0];

      try {
        const selectedPath = await import("@tauri-apps/plugin-dialog").then(
          ({ open }) =>
            open({
              multiple: false,
              filters: [
                {
                  name: t("database.dialogs.texBibImages"),
                  extensions: [
                    "tex",
                    "bib",
                    "sty",
                    "cls",
                    "dtx",
                    "ins",
                    "png",
                    "jpg",
                    "pdf",
                  ],
                },
              ],
            }),
        );

        if (selectedPath) {
          const pathStr = Array.isArray(selectedPath)
            ? selectedPath[0]
            : selectedPath;
          if (pathStr) {
            await useDatabaseStore.getState().importFile(pathStr, collection);
          }
        }
      } catch (err) {
        console.error("Failed to import file", err);
      }
    };

    // Attribution for the table body (plan section 6): where does the time
    // between the collection click and "rows painted" go? Inert outside probe
    // builds, because `markPerf` has no sink then.
    if (
      import.meta.env.VITE_PERF_PROBE === "1" &&
      filteredData.length > 0 &&
      !rowsRenderMarked.current
    ) {
      rowsRenderMarked.current = true;
      markPerf("db:table:render", {
        rows: filteredData.length,
        columns: columns.length,
      });
    }

    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          flexDirection: "column",
          borderRight: "0px solid var(--app-border)",
        }}
      >
        {loadedCollections.length === 0 ? <Box style={{ flex: 1 }}>
          <EmptyState icon={faDatabase} message={t("database.selectCollectionToView")} />
        </Box> : <>
        {/* Toolbar */}
        <Paper
          p="xs"
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
            zIndex: 10,
          }}
        >
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <Text fw={700} size="sm">
                {loadedCollections.length === 1
                  ? loadedCollections[0]
                  : t("database.table.collectionsCount", {
                      count: loadedCollections.length,
                    })}
              </Text>
              <Badge
                size="xs"
                variant="light"
                title={t("database.table.filesCountTitle", {
                  shown: filteredData.length,
                  total: filteredByKind.length,
                })}
              >
                {t("database.table.filesCount", {
                  shown: filteredData.length,
                  total: filteredByKind.length,
                })}
              </Badge>
            </Group>

            <Group gap="xs" wrap="wrap">
              {/* Search and kind filter. They only change the table, so they
                  are hidden in graph view. */}
              {viewMode !== "graph" && (
                <>
                  <TextInput
                    size="xs"
                    w={180}
                    placeholder={t("database.searchPlaceholder")}
                    aria-label={t("database.searchPlaceholder")}
                    leftSection={
                      <FontAwesomeIcon
                        icon={faSearch}
                        style={{ width: 12, height: 12 }}
                      />
                    }
                    value={globalSearch}
                    onChange={(e) => setGlobalSearch(e.currentTarget.value)}
                  />
                  <Select
                    size="xs"
                    w={150}
                    placeholder={t("database.table.kindFilter")}
                    aria-label={t("database.table.kindFilter")}
                    data={kindOptions}
                    value={kindFilter}
                    onChange={(val) => setKindFilter(val || "all")}
                    clearable={false}
                  />
                  <Tooltip label={t("database.table.toggleFilters")}>
                    <ActionIcon
                      variant={showColumnFilters ? "filled" : "default"}
                      size="md"
                      aria-label={t("database.table.toggleFilters")}
                      aria-pressed={showColumnFilters}
                      onClick={() => {
                        if (viewMode !== "table") { setViewMode("table"); setShowColumnFilters(true); }
                        else setShowColumnFilters(prev => !prev);
                      }}
                    >
                      <FontAwesomeIcon icon={faFilter} style={{ width: 14 }} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("database.favorites.filter")}>
                    <ActionIcon
                      variant={favoritesOnly ? "filled" : "default"}
                      size="md"
                      aria-label={t("database.favorites.filter")}
                      aria-pressed={favoritesOnly}
                      onClick={() => setFavoritesOnly((prev) => !prev)}
                    >
                      <FontAwesomeIcon icon={faStar} style={{ width: 13, height: 13 }} />
                    </ActionIcon>
                  </Tooltip>
                </>
              )}

              <TagFilterBar
                tags={tagCatalog.filter((tag) => !tag.isGroup)}
                filter={tagFilter}
                onChange={setTagFilter}
              />

              {viewMode === "table" && selectedIds.size > 0 && (
                <BulkTagMenu selectedIds={Array.from(selectedIds)} />
              )}
              {onOpenCreator && selectedTex.length > 0 && (
                <Button size="compact-xs" variant="light" disabled={!scope}
                  onClick={() => onOpenCreator("workspace", selectedTex)}>
                  Document Creator · {t("creator.fromSelection", { count: selectedTex.length })}
                </Button>
              )}

              {/* Column Visibility */}
              <Menu shadow="md" width={200} closeOnItemClick={false}>
                <Menu.Target>
                  <Tooltip label={t("database.table.columns")}>
                    <ActionIcon
                      variant="default"
                      size="md"
                      aria-label={t("database.table.columns")}
                    >
                      <FontAwesomeIcon icon={faColumns} style={{ width: 14 }} />
                    </ActionIcon>
                  </Tooltip>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{t("database.table.visibleColumns")}</Menu.Label>
                  {availableColumns.map((col) => (
                    <Menu.Item
                      key={col.key}
                      onClick={() => toggleColumnVisibility(col.key)}
                    >
                      <Group gap="xs">
                        <Checkbox
                          checked={visibleColumns.includes(col.key)}
                          size="xs"
                          readOnly
                        />
                        <Text size="xs">{col.label}</Text>
                      </Group>
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>

              {/* View Toggle */}
              <ActionIcon.Group>
                <ActionIcon
                  variant={viewMode === "table" ? "filled" : "default"}
                  onClick={() => setViewMode("table")}
                  title={t("database.table.tableView")}
                  aria-label={t("database.table.tableView")}
                  aria-pressed={viewMode === "table"}
                >
                  <FontAwesomeIcon icon={faTable} />
                </ActionIcon>
                {readerEnabled && (["cards", "reading"] as const).map(mode => (
                  <ActionIcon key={mode} variant={viewMode === mode ? "filled" : "default"}
                    onClick={() => setViewMode(mode)} title={t(`database.basket.${mode}`)}
                    aria-label={t(`database.basket.${mode}`)} aria-pressed={viewMode === mode}>
                    <FontAwesomeIcon icon={mode === "cards" ? faThLarge : faBookOpen} />
                  </ActionIcon>
                ))}
                <ActionIcon
                  variant={viewMode === "graph" ? "filled" : "default"}
                  onClick={() => setViewMode("graph")}
                  title={t("database.table.graphView")}
                  aria-label={t("database.table.graphView")}
                  aria-pressed={viewMode === "graph"}
                >
                  <FontAwesomeIcon icon={faProjectDiagram} />
                </ActionIcon>
              </ActionIcon.Group>
              {readerEnabled && viewMode !== "graph" && (
                <Tooltip label={t("database.basket.quick")}>
                  <ActionIcon
                    variant="default"
                    size="md"
                    disabled={!tabStopRowId}
                    aria-label={t("database.basket.quick")}
                    onClick={() => tabStopRowId && quickPreview(
                      filteredData.find(row => row.id === activeResourceId)?.id ?? tabStopRowId)}
                  >
                    <FontAwesomeIcon icon={faEye} style={{ width: 14 }} />
                  </ActionIcon>
                </Tooltip>
              )}

              {/* Action Toolbar - Only visible when a resource is selected */}
              {(
                <Group
                  gap="2px"
                  style={{
                    padding: "4px 8px",
                    borderRadius: "4px",
                  }}
                >
                  <Menu shadow="sm" width={200}>
                    <Tooltip label={t("common.create")}>
                      <Menu.Target>
                        <ActionIcon
                          size={26}
                          variant="default"
                          aria-label={t("common.create")}
                        >
                          <FontAwesomeIcon
                            icon={faPlus}
                            style={{ height: 14 }}
                          />
                        </ActionIcon>
                      </Menu.Target>
                    </Tooltip>
                    <Menu.Dropdown>
                      <Menu.Label>{t("common.create")}</Menu.Label>
                      <Menu.Item
                        onClick={() => handleCreateFile("empty")}
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFile}
                            style={{ height: 14 }}
                          />
                        }
                      >
                        {t("database.actions.emptyFile")}
                      </Menu.Item>
                      <Menu.Item
                        onClick={() => handleCreateFile("template")}
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFileAlt}
                            style={{ height: 14 }}
                          />
                        }
                      >
                        {t("database.actions.fromTemplate")}
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>

                  <Tooltip label={t("database.actions.addExistingFile")}>
                    <ActionIcon
                      size={26}
                      variant="default"
                      onClick={handleAddExistingFile}
                      aria-label={t("database.actions.addExistingFile")}
                    >
                      <FontAwesomeIcon
                        icon={faFileCirclePlus}
                        style={{ height: 14 }}
                      />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("database.actions.openInEditor")}>
                                          <ActionIcon
                        variant="default"
                        size={26}
                        onClick={handleOpenInEditor}
                        color="var(--app-border-strong)"
                        aria-label={t("database.actions.openInEditor")}
                      >
                        <FontAwesomeIcon
                          icon={faExternalLinkAlt}
                          style={{ height: 14 }}
                        />
                      </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("database.actions.revealInExplorer")}>
                    <ActionIcon
                      variant="default"
                      size={26}
                      onClick={handleRevealInFileExplorer}
                      color="var(--app-border-strong)"
                      aria-label={t("database.actions.revealInExplorer")}
                    >
                      <FontAwesomeIcon
                        icon={faFolderOpen}
                        style={{ height: 14 }}
                      />
                    </ActionIcon>
                  </Tooltip>

                  <Menu shadow="sm" width={200}>
                    <Tooltip label={t("database.actions.moveToCollection")}>
                      <Menu.Target>
                        <ActionIcon
                          variant="default"
                          size={26}
                          color="var(--app-border-strong)"
                          aria-label={t("database.actions.moveToCollection")}
                        >
                          <FontAwesomeIcon
                            icon={faExchangeAlt}
                            style={{ height: 14 }}
                          />
                        </ActionIcon>
                      </Menu.Target>
                    </Tooltip>
                    <Menu.Dropdown>
                      <Menu.Label>{t("database.actions.moveTo")}</Menu.Label>
                      {activeResource &&
                        fullCollections
                          .filter((c) => c.name !== activeResource.collection)
                          .map((c) => (
                            <Menu.Item
                              key={c.name}
                              onClick={() =>
                                handleMoveToCollection(c.name)
                              }
                            >
                              {c.name}
                            </Menu.Item>
                          ))}
                    </Menu.Dropdown>
                  </Menu>
                </Group>
              )}
                  <Tooltip label={t("database.actions.removeFromDatabase")}>
                                          <ActionIcon
                        variant="subtle"
                        size={26}
                        onClick={handleDelete}
                        color="var(--app-danger)"
                        aria-label={t("database.actions.removeFromDatabase")}
                      >
                        <FontAwesomeIcon icon={faTrash} style={{ height: 14 }} />
                      </ActionIcon>
                  </Tooltip>

            </Group>
          </Group>
        </Paper>

        {/* Content Area */}
        <Box
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
          }}
        >
          {((viewMode !== "graph" && hiddenTaggedCount > 0) ||
            Boolean(activeSingleFilterTag && activeSingleFilterTag.bibEntries > 0)) && (
            <Box
              p="xs"
              style={{
                borderBottom: "1px solid var(--mantine-color-default-border)",
              }}
            >
              <Group gap="sm" wrap="wrap">
                {viewMode !== "graph" && hiddenTaggedCount > 0 && (
                    <Group gap={6} wrap="wrap">
                      <Text size="xs" c="dimmed">
                        {t("tags.filter.hiddenByTable", {
                          count: hiddenTaggedCount,
                          defaultValue:
                            "{{count}} tagged resources are hidden by the table's file/type filter",
                        })}
                      </Text>
                      {kindFilter !== "all" && (
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          onClick={() => setKindFilter("all")}
                        >
                          {t("tags.filter.showAllTypes", {
                            defaultValue: "Show all types",
                          })}
                        </Button>
                      )}
                    </Group>
                  )}
                  {activeSingleFilterTag &&
                    activeSingleFilterTag.bibEntries > 0 && (
                      <Group gap={6} wrap="wrap">
                        <Text size="xs" c="dimmed">
                          {t("tags.studio.resourcePanel.bibNote", {
                            count: activeSingleFilterTag.bibEntries,
                            defaultValue:
                              "Also used by {{count}} bibliography entries",
                          })}
                        </Text>
                        {onOpenBibliography && (
                          <Button
                            size="compact-xs"
                            variant="subtle"
                            onClick={() =>
                              onOpenBibliography(activeSingleFilterTag.name)
                            }
                          >
                            {t("tags.studio.resourcePanel.openBibliography", {
                              defaultValue: "Open Bibliography",
                            })}
                          </Button>
                        )}
                      </Group>
                    )}
                </Group>
            </Box>
          )}
          {viewMode === "graph" ? (
            <React.Suspense
              fallback={
                <Box p="md">
                  <Text size="sm" c="dimmed">
                    {t("database.table.loadingGraph")}
                  </Text>
                </Box>
              }
            >
              <VisualGraphView onOpenFile={onOpenFile} onOpenSolution={onOpenSolution} />
            </React.Suspense>
          ) : (
            <>
              {/* Table Area */}
              {filteredData.length === 0 ? (
                <EmptyState
                  icon={faSearch}
                  message={t("database.table.noResults")}
                />
              ) : viewMode !== "table" ? (
                <React.Suspense fallback={<Text>{t("common.loading")}</Text>}>
                  <ExerciseFeed rows={filteredData} mode={viewMode} activeId={activeResourceId} actions={exerciseMenu}
                    open={quickPreview} toggle={handleToggleBasketRow} select={selectResource} basketIds={basketIds}/>
                </React.Suspense>
              ) : (
              <ScrollArea style={{ flex: 1 }} viewportRef={scrollViewportRef}>
                <Table
                  className={styles.basketTable}
                  role="grid"
                  aria-rowcount={filteredData.length + 1}
                  stickyHeader
                  highlightOnHover
                  striped
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th
                        style={{ width: 28, minWidth: 28, paddingInline: 2 }}
                        aria-label={t("database.favorites.column")}
                      >
                        <Tooltip label={t("database.favorites.column")} openDelay={250}>
                          <span className={styles.favoriteHeader} aria-hidden="true">
                            <FontAwesomeIcon
                              icon={faStar}
                              style={{ width: 11, height: 11 }}
                            />
                          </span>
                        </Tooltip>
                      </Table.Th>
                      <Table.Th style={{ width: 44, minWidth: 44, whiteSpace: "nowrap" }}>
                        <div className={styles.basketColHeader}>
                          <Tooltip label={t("database.basket.selectAll")} openDelay={250}>
                            <button
                              type="button"
                              className={styles.basketAllBtn}
                              data-state={
                                allVisibleSelected
                                  ? "all"
                                  : someVisibleSelected
                                    ? "some"
                                    : "none"
                              }
                              disabled={selectableVisibleIds.length === 0}
                              aria-pressed={
                                allVisibleSelected
                                  ? true
                                  : someVisibleSelected
                                    ? "mixed"
                                    : false
                              }
                              aria-label={t("database.basket.selectAll")}
                              title={t("database.basket.selectAll")}
                              onClick={handleToggleSelectAll}
                            >
                              <FontAwesomeIcon
                                icon={allVisibleSelected ? faCheck : someVisibleSelected ? faMinus : faBasketShopping}
                                aria-hidden="true"
                                style={{ width: 14, height: 14 }}
                              />
                            </button>
                          </Tooltip>
                        </div>
                      </Table.Th>
                      {showActions && <Table.Th style={{ width: 34, paddingInline: 2 }} aria-label={t("exerciseMenu.actions")}/>}
                      {columns.map((col) => {
                        const isSorted = sort.column === col.key;
                        return (
                          <Table.Th
                            key={col.key}
                            style={{ whiteSpace: "nowrap", minWidth: 100 }}
                            aria-sort={
                              isSorted
                                ? sort.direction === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <Box
                              component="button"
                              type="button"
                              onClick={() => handleSort(col.key)}
                              style={{
                                cursor: "pointer",
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                marginBottom: 4,
                                background: "none",
                                border: 0,
                                padding: 0,
                                color: "inherit",
                                font: "inherit",
                                width: "100%",
                              }}
                            >
                              <Text
                                size="xs"
                                fw={700}
                                style={{ userSelect: "none" }}
                              >
                                {col.label}
                              </Text>
                              <FontAwesomeIcon
                                icon={
                                  isSorted
                                    ? sort.direction === "asc"
                                      ? faSortUp
                                      : faSortDown
                                    : faSort
                                }
                                style={{
                                  opacity: isSorted ? 1 : 0.3,
                                  width: 10,
                                }}
                              />
                            </Box>
                            {showColumnFilters && (
                              <TextInput
                                placeholder={t(
                                  "database.table.filterColumn",
                                  { label: col.label },
                                )}
                                aria-label={t("database.table.filterColumn", {
                                  label: col.label,
                                })}
                                size="xs"
                                value={columnFilters[col.key] || ""}
                                onChange={(e) =>
                                  handleColumnFilterChange(
                                    col.key,
                                    e.currentTarget.value,
                                  )
                                }
                                variant="filled"
                                styles={{
                                  input: {
                                    height: 22,
                                    fontSize: 10,
                                    padding: "0 4px",
                                  },
                                }}
                              />
                            )}
                          </Table.Th>
                        );
                      })}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {filteredData.map((row) => {
                      const isActive = row.id === activeResourceId;
                      const isSelected = selectedIds.has(row.id);
                      const filename =
                        row.path.split(/[/\\]/).pop() || row.title || row.id;
                      const isLatexResource =
                        /\.(?:tex|dtex|sty|cls|bib|dtx|ins)$/i.test(row.path);
                      const isTexFile = row.path
                        .toLowerCase()
                        .endsWith(".tex");
                      const orderInBasket = basketOrder.get(row.id);
                      const isInBasket = orderInBasket !== undefined;
                      const isFavorite = favoriteSet.has(row.id);
                      const favoriteLabel = isFavorite
                        ? t("database.favorites.remove", { title: filename })
                        : t("database.favorites.add", { title: filename });

                      return (
                        <Table.Tr
                          key={row.id}
                          className={
                            !isActive && !isSelected && isInBasket
                              ? styles.basketRow
                              : undefined
                          }
                          {...({ "data-perf-row": row.path } as Record<
                            string,
                            string
                          >)}
                          ref={(el: any) => {
                            if (el) rowRefs.current[row.id] = el;
                          }}
                          onMouseEnter={
                            isLatexResource ? preloadLocalMonaco : undefined
                          }
                          onFocus={() => {
                            setFocusRowId(row.id);
                            if (isLatexResource) preloadLocalMonaco();
                          }}
                          onClick={(e) => handleRowClick(row, e)}
                          onContextMenu={isTexFile && showActions ? rowMenu : undefined}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
                            rowMenu(e);
                            if (readerEnabled && e.key === " ") {
                              e.preventDefault();
                              quickPreview(row.id);
                              return;
                            }
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (!readerEnabled) openRow(row);
                              else if (isTexFile && !e.repeat) handleToggleBasketRow(row);
                              return;
                            }
                            if (
                              e.key === "ArrowDown" ||
                              e.key === "ArrowUp" ||
                              e.key === "Home" ||
                              e.key === "End"
                            ) {
                              e.preventDefault();
                              moveRowFocus(row.id, e.key);
                            }
                          }}
                          tabIndex={row.id === tabStopRowId ? 0 : -1}
                          aria-selected={isActive || isSelected}
                          bg={
                            isActive
                              ? "var(--app-accent-color-dimmed)"
                              : isSelected
                                ? "var(--mantine-color-default-hover)"
                                : undefined
                          }
                          style={{
                            cursor: "pointer",
                            boxShadow: isActive
                              ? "inset 3px 0 0 var(--app-accent-color)"
                              : undefined,
                          }}
                        >
                          <Table.Td style={{ width: 28, minWidth: 28, paddingInline: 2 }}>
                            <Tooltip label={favoriteLabel} openDelay={250} withinPortal>
                              <button
                                type="button"
                                className={styles.favoriteBtn}
                                data-favorite={isFavorite || undefined}
                                aria-pressed={isFavorite}
                                aria-label={favoriteLabel}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  toggleFavorite(row.id);
                                }}
                              >
                                <FontAwesomeIcon
                                  icon={faStar}
                                  aria-hidden="true"
                                  style={{ width: 12, height: 12 }}
                                />
                              </button>
                            </Tooltip>
                          </Table.Td>
                          <Table.Td style={{ width: 44, minWidth: 44 }}>
                            {isTexFile ? (
                              <Tooltip
                                label={t("database.basket.addAtOrder", {
                                  order: basketItems.length + 1,
                                })}
                                disabled={isInBasket}
                                openDelay={250}
                                withinPortal
                              >
                                <button
                                  type="button"
                                  className={styles.basketBtn}
                                  data-in-basket={isInBasket || undefined}
                                  aria-pressed={isInBasket}
                                  aria-label={
                                    isInBasket
                                      ? t("database.basket.removeRow", {
                                          title: filename,
                                          order: orderInBasket,
                                        })
                                      : t("database.basket.addRow", {
                                          title: filename,
                                        })
                                  }
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleToggleBasketRow(row);
                                  }}
                                >
                                  {isInBasket ? (
                                    <>
                                      <span
                                        className={`${styles.basketBtnLayer} ${styles.basketBtnDefaultLayer}`}
                                      >
                                        <span
                                          className={styles.basketOrderNum}
                                          aria-hidden="true"
                                        >
                                          #{orderInBasket}
                                        </span>
                                      </span>
                                      <span
                                        className={`${styles.basketBtnLayer} ${styles.basketBtnHoverLayer}`}
                                        aria-hidden="true"
                                      >
                                        <FontAwesomeIcon
                                          icon={faXmark}
                                          style={{ width: 11, height: 11 }}
                                        />
                                      </span>
                                    </>
                                  ) : (
                                    <span className={styles.basketBtnLayer}>
                                      <FontAwesomeIcon
                                        icon={faCartPlus}
                                        aria-hidden="true"
                                        style={{ width: 13, height: 13 }}
                                      />
                                    </span>
                                  )}
                                </button>
                              </Tooltip>
                            ) : (
                              <span
                                className={styles.basketOnlyTex}
                                title={t("database.basket.notTex")}
                              >
                                {t("database.basket.onlyTex")}
                              </span>
                            )}
                          </Table.Td>
                          {showActions && <Table.Td style={{ width: 34, paddingInline: 2 }}>{exerciseMenu(row)}</Table.Td>}
                          {columns.map((col) => {
                            // Get raw value
                            let rawVal: any;
                            if (col.key === "title")
                              rawVal = row.title || filename;
                            else if (col.key === "collection")
                              rawVal = row.collection;
                            else if (col.key === "kind") rawVal = row.kind;
                            else if (col.key === "customTags")
                              rawVal =
                                resourceTags[row.id]?.map((tag) => tag.name) ||
                                row.metadata?.[col.key];
                            else rawVal = row.metadata?.[col.key];

                            // Convert to display value using lookup maps
                            const displayVal = getDisplayValue(col.key, rawVal);

                            if (col.key === "solutionState" && displayVal) {
                              return <Table.Td key={col.key}>
                                <Badge size="sm" variant="light" color={
                                  ["complete", "final"].includes(rawVal) ? "teal" :
                                  ["inProgress", "draft"].includes(rawVal) ? "blue" : "gray"
                                }>{displayVal}</Badge>
                              </Table.Td>;
                            }
                            if (col.key === "solutionCount" && rawVal != null && onOpenSolution) {
                              return <Table.Td key={col.key}>
                                <Button size="compact-xs" variant="subtle"
                                  aria-label={`${t("database.columns.solutionCount")}: ${displayVal} · ${row.title || filename}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    selectResource(row.id);
                                    const { preferred, final, active } = solutionInfo(row);
                                    onOpenSolution(row.path, (preferred ?? final[0] ?? active[0])?.id);
                                  }}>{displayVal}</Button>
                              </Table.Td>;
                            }
                            if (col.key === "customTags") {
                              const names: string[] =
                                resourceTags[row.id]?.map((tag) => tag.name) ||
                                ((row.metadata?.customTags as string[] | undefined) || []);
                              return (
                                <Table.Td key={`${row.id}-${col.key}`}>
                                  <TagCellEditor
                                    resourceId={row.id}
                                    value={names}
                                    onTagClick={(name) => {
                                      const matched = tagCatalog.find(
                                        (tag) =>
                                          tag.nameKey === name.trim().toLowerCase(),
                                      );
                                      const value = matched?.id ?? name;
                                      const key = value.trim().toLowerCase();
                                      const isIncluded = (list: string[]) =>
                                        list.some(
                                          (entry) =>
                                            entry.trim().toLowerCase() === key,
                                        );
                                      setTagFilter({
                                        ...tagFilter,
                                        allOf: isIncluded(tagFilter.allOf)
                                          ? tagFilter.allOf.filter(
                                              (entry) =>
                                                entry.trim().toLowerCase() !== key,
                                            )
                                          : [...tagFilter.allOf, value],
                                      });
                                    }}
                                  />
                                </Table.Td>
                              );
                            }

                            return (
                              <Table.Td key={`${row.id}-${col.key}`}>
                                <Text size="xs" truncate>
                                  {displayVal}
                                </Text>
                              </Table.Td>
                            );
                          })}
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </ScrollArea>
              )}
            </>
          )}
        </Box>

        </>}
        <div className={styles.bar}>
          {(viewMode === "cards" || viewMode === "reading") && <Checkbox size="xs"
            checked={allVisibleSelected} indeterminate={someVisibleSelected && !allVisibleSelected}
            disabled={!selectableVisibleIds.length} onChange={handleToggleSelectAll}
            aria-label={t("database.basket.selectAll")} title={t("database.basket.selectAll")}/>}
          <Text size="sm" fw={600} aria-live="polite">
            {t("database.basket.tab", { count: basketItems.length })}
            {hidden > 0 && ` · ${t("database.basket.hidden", { count: hidden })}`}
          </Text>
          <Tooltip label={t("database.basket.preview")}>
            <ActionIcon size="sm" variant="subtle" disabled={!basketItems.length || !onPreviewBasket}
              aria-label={t("database.basket.preview")} onClick={onPreviewBasket}>
              <FontAwesomeIcon icon={faEye} style={{ height: 14 }} />
            </ActionIcon>
          </Tooltip>
          {readerEnabled && (
            <Tooltip label={t("database.basket.organize")}>
              <ActionIcon size="sm" variant="light" disabled={!basketItems.length}
                aria-label={t("database.basket.organize")} onClick={() => openWorkspace()}>
                <FontAwesomeIcon icon={faColumns} style={{ height: 14 }} />
              </ActionIcon>
            </Tooltip>
          )}
          <Tooltip label={t("database.basket.sets.open")}>
            <ActionIcon size="sm" variant="subtle" aria-label={t("database.basket.sets.open")}
              onClick={() => setSetsOpen(true)}>
              <FontAwesomeIcon icon={faLayerGroup} style={{ height: 14 }} />
            </ActionIcon>
          </Tooltip>
          {creatorEnabled && onOpenCreator && <>
            <Button size="compact-xs" variant="light" disabled={!scope}
              onClick={() => onOpenCreator("workspace")}>Document Creator</Button>
            <Tooltip label={t("creatorDrafts.title")}>
              <ActionIcon size="sm" variant="default" disabled={!scope}
                aria-label={t("creatorDrafts.title")} onClick={() => onOpenCreator("quick")}>
                <FontAwesomeIcon icon={faPenToSquare} style={{ height: 14 }} />
              </ActionIcon>
            </Tooltip>
          </>}
          <Tooltip label={t("database.basket.clear")}>
            <ActionIcon size="sm" color="var(--app-text-muted)" variant="subtle" disabled={!basketItems.length}
              aria-label={t("database.basket.clear")} onClick={clearBasket}>
              <FontAwesomeIcon icon={faEraser} style={{ height: 14 }} />
            </ActionIcon>
          </Tooltip>
          {canUndo && (
            <Tooltip label={t("database.basket.undo")}>
              <ActionIcon size="sm" variant="subtle" aria-label={t("database.basket.undo")} onClick={undo}>
                <FontAwesomeIcon icon={faUndo} style={{ height: 14 }} />
              </ActionIcon>
            </Tooltip>
          )}
          {canInsert && onAddToDocument ? (
            <Tooltip label={insertTargetTitle
              ? t("database.basket.target", { title: insertTargetTitle })
              : t("database.basket.addToDocument")}>
              <ActionIcon size="sm" variant="filled"
                disabled={!basketItems.length || !!report || !!insertError}
                loading={isAddingToDocument}
                aria-label={insertTargetTitle
                  ? t("database.basket.target", { title: insertTargetTitle })
                  : t("database.basket.addToDocument")}
                onClick={() => runInsertion(() => onAddToDocument(basketItems))}>
                <FontAwesomeIcon icon={faFileImport} style={{ height: 14 }} />
              </ActionIcon>
            </Tooltip>
          ) : <Text size="xs" c="dimmed">{t("database.basket.noTarget")}</Text>}
          <Tooltip label={t("database.basket.newDoc.menu")}>
            <ActionIcon size="sm" variant={canInsert ? "default" : "filled"}
              disabled={!basketItems.length} aria-label={t("database.basket.newDoc.menu")}
              onClick={() => setNewDocumentOpen(true)}>
              <FontAwesomeIcon icon={faFileCirclePlus} style={{ height: 14 }} />
            </ActionIcon>
          </Tooltip>
          {storageError && <Text size="xs" role="alert" c="var(--app-danger)">{t("database.basket.storageError")}</Text>}
        </div>
        {(report || insertError) && <Modal opened onClose={dismissReport} size="lg"
          withCloseButton={!isAddingToDocument} title={t("database.basket.insertionReport")}>
          <Stack gap="sm" style={{ overflowWrap: "anywhere" }}>
            {insertError && <Text role="alert" size="sm">{insertError}</Text>}
            {report && <>
              <Text size="sm" fw={600}>{t("database.basket.target", { title: report.target })}</Text>
              <Text size="sm">{t("database.basket.failedFiles", { n: report.failed.length })}</Text>
              <ScrollArea.Autosize mah="40vh" offsetScrollbars>
                <Stack gap="xs">
                  {report.failed.map(({ path, reason }, i) => <Box key={i}>
                    <Text fw={500} size="sm">{path}</Text>
                    <Text size="sm" c="dimmed">{reason}</Text>
                  </Box>)}
                </Stack>
              </ScrollArea.Autosize>
            </>}
            <Group justify="flex-end">
              <Button variant="default" data-autofocus disabled={isAddingToDocument} onClick={dismissReport}>
                {report?.proceed ? t("common.cancel") : t("common.close")}
              </Button>
              {report?.proceed && <Button loading={isAddingToDocument} onClick={() => report.proceed && runInsertion(report.proceed)}
                styles={{ root: { height: "auto", minHeight: 36 }, label: { whiteSpace: "normal", paddingBlock: 8 } }}>
                {report.review ? t("database.basket.reviewReady", { n: report.ready })
                  : t("database.basket.insertReady", { n: report.ready })}
              </Button>}
            </Group>
          </Stack>
        </Modal>}
        {setsOpen && <BasketSetsModal opened onClose={() => setSetsOpen(false)}/>}
        {workspace && <React.Suspense fallback={<Text>{t("common.loading")}</Text>}>
          <BasketWorkspace rows={workspace.id ? filteredData : undefined} initialId={workspace.id}
            onClose={() => setWorkspace(undefined)}/>
        </React.Suspense>}

        <NewDocumentFromBasketModal
          opened={newDocumentOpen}
          onClose={() => setNewDocumentOpen(false)}
          onCreated={(path) => {
            if (onOpenFile) onOpenFile(path);
          }}
        />
      </div>
    );
  },
);
