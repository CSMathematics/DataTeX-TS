import React, { useEffect, useMemo, useCallback, useState } from "react";
import { fileIconColor, fileIconColorKind } from "../../utils/fileIconColors";
import {
  Stack,
  Text,
  Box,
  Modal,
  Button,
  Group,
  ActionIcon,
  ScrollArea,
  Divider,
  Tree,
  TreeNodeData,
  useTree,
  Tooltip,
  TextInput,
  MultiSelect,
  Checkbox,
  Menu,
  Alert,
} from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlus,
  faSync,
  faFolder,
  faTrash,
  faTable,
  faFolderOpen,
  faFolderPlus,
  faFile,
  faChevronRight,
  faFilePdf,
  faFileImage,
  faFileCode,
  faBook,
  faDatabase,
  faSearch,
  faCompress,
  faExpand,
  faFileImport,
  faEllipsisVertical,
  faFileCirclePlus,
  faPen,
} from "@fortawesome/free-solid-svg-icons";
import { useDatabaseStore } from "../../stores/databaseStore";
import { open } from "@tauri-apps/plugin-dialog";
import { markPerf } from "../../services/perfMarks";
import { useTranslation } from "react-i18next";

// Import shared tree components
import {
  TreeNode,
  TreeToolbar,
  TreeSearchInput,
  useTreeState,
  ToolbarAction,
} from "../shared/tree";
import { FileSystemNode } from "../layout/Sidebar";
import {
  buildNewItemPath,
  creationTargetPath as resolveCreationTargetPath,
  findCollectionNameForPath as resolveCollectionName,
  isPathInside,
  normalizeTreePath,
  validateItemName,
} from "./treePaths";

/**
 * Props for the database sidebar.
 *
 * This component owns the file tree of the database collections: it creates,
 * renames and deletes through the collection store, so it does not take the
 * project-folder handlers (`onOpenFolder`, `onRemoveFolder`, `onCreateItem`,
 * `onRenameItem`, `onDeleteItem`). They used to be declared here and were never
 * called, which made the tree look like it supported operations it did not.
 */
interface DatabaseSidebarProps {
  onOpenFileNode?: (node: FileSystemNode) => void;
  onNavigate?: (view: string) => void;
  onExportDtex?: (resourceId?: string) => void;
  onExportToTex?: (resourceId?: string) => void;
}

/** One figure of the collection statistics block. */
const StatValue: React.FC<{ label: string; value: number }> = ({
  label,
  value,
}) => (
  <Stack gap={0}>
    <Text size="xs" c="dimmed">
      {label}
    </Text>
    <Text size="lg" fw={500}>
      {value}
    </Text>
  </Stack>
);

/**
 * Database Sidebar component.
 * Shows Collections, DB File Tree, or Project Folders (3-way toggle).
 * Now uses shared UnifiedTreeItem component for file trees.
 */
export const DatabaseSidebar = ({
  onOpenFileNode,
  onExportDtex,
  onExportToTex,
}: DatabaseSidebarProps) => {
  markPerf("db:sidebar:render");
  const { t } = useTranslation();

  // Granular selectors - prevents re-renders when unrelated state changes
  const collections = useDatabaseStore((state) => state.collections);
  const fetchCollections = useDatabaseStore((state) => state.fetchCollections);
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );
  const setLoadedCollections = useDatabaseStore(
    (state) => state.setLoadedCollections,
  );

  // Layout effects run after React has mutated the DOM and before the browser
  // paints, so `layout` splits render + commit work from paint.
  React.useLayoutEffect(() => {
    markPerf("db:sidebar:layout");
  }, []);

  useEffect(() => {
    markPerf("db:sidebar:committed");
  }, []);

  const importFolder = useDatabaseStore((state) => state.importFolder);

  const importFile = useDatabaseStore((state) => state.importFile);
  const deleteCollection = useDatabaseStore((state) => state.deleteCollection);

  const allLoadedResources = useDatabaseStore(
    (state) => state.allLoadedResources,
  );
  const collectionStats = useDatabaseStore((state) => state.collectionStats);
  const fetchCollectionStats = useDatabaseStore(
    (state) => state.fetchCollectionStats,
  );
  const selectResource = useDatabaseStore((state) => state.selectResource);
  const activeResourceId = useDatabaseStore((state) => state.activeResourceId);
  const createCollection = useDatabaseStore((state) => state.createCollection);

  const addFolderToCollection = useDatabaseStore(
    (state) => state.addFolderToCollection,
  );

  const createResource = useDatabaseStore((state) => state.createResource);
  const deleteResource = useDatabaseStore((state) => state.deleteResource);
  const createFolder = useDatabaseStore((state) => state.createFolder);
  const fetchResourcesForLoadedCollections = useDatabaseStore(
    (state) => state.fetchResourcesForLoadedCollections,
  );
  const renameTab = useTabsStore((state) => state.renameTab);

  // Cast to any to bypass strict type check for now
  const tree = useTree() as any;

  // Use shared tree state hook
  const {
    isToggleExpanded,
    searchQuery,
    setSearchQuery,
    toggleExpandState,
    filterNodes,
  } = useTreeState<TreeNode>();

  // Toggle tree expansion when toolbar button is clicked
  const [fileTree, setFileTree] = useState<TreeNode[]>([]);

  // Helper to get all folder paths for expansion
  const getAllFolderPaths = useCallback((nodes: TreeNode[]): string[] => {
    let paths: string[] = [];
    nodes.forEach((node) => {
      if (node.type === "folder" || node.children) {
        paths.push(node.path);
        if (node.children) {
          paths = paths.concat(getAllFolderPaths(node.children));
        }
      }
    });
    return paths;
  }, []);

  // Toggle tree expansion when toolbar button is clicked
  const handleToggleExpand = useCallback(() => {
    // 1. Update visual state (icon)
    toggleExpandState();

    const nextStateIsExpanded = !isToggleExpanded;

    if (nextStateIsExpanded) {
      if (typeof tree.expandAll === "function") {
        tree.expandAll();
      } else if (typeof tree.setExpandedState === "function") {
        const allPaths = getAllFolderPaths(fileTree);
        const newState = allPaths.reduce(
          (acc, path) => ({ ...acc, [path]: true }),
          {},
        );
        tree.setExpandedState(newState);
      }
    } else {
      if (typeof tree.collapseAll === "function") {
        tree.collapseAll();
      } else if (typeof tree.setExpandedState === "function") {
        tree.setExpandedState({});
      }
    }
  }, [toggleExpandState, isToggleExpanded, tree, fileTree, getAllFolderPaths]);

  // Local state
  const [activeView, setActiveView] = useState<"collections" | "statistics">(
    "collections",
  );
  const [isSearchVisible, setIsSearchVisible] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{
    type: "collection" | "file" | "folder";
    name: string;
    id: string; // For collection -> name, For file -> id
    path?: string; // Required for folder cascading delete
  } | null>(null);

  // Pending rename: the resource row plus the name currently typed in the dialog.
  const [renameTarget, setRenameTarget] = useState<{
    resourceId: string;
    path: string;
    name: string;
  } | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // The pending inline "New file / New folder" input. `parentPath` is the folder
  // the item lands in and `folderNodePath` is the matching tree node, which can
  // differ from `parentPath` (separators, trailing slashes). Tree nodes compare
  // against `folderNodePath` only.
  const [creatingCollectionItem, setCreatingCollectionItem] = useState<{
    type: "file" | "folder";
    parentId: string;
    parentPath: string;
    folderNodePath: string;
    collectionName: string;
  } | null>(null);

  // Tree-level feedback. Every failure used to be swallowed by an empty catch
  // block, so a rejected create/rename/delete looked like a no-op.
  const [treeError, setTreeError] = useState<string | null>(null);

  // Focus state for visual selection
  const [focusedPath, setFocusedPath] = useState<string | null>(null);

  // Sync activeResource to focusedPath
  useEffect(() => {
    if (activeResourceId) {
      const resource = allLoadedResources.find(
        (r) => r.id === activeResourceId,
      );
      if (resource) {
        setFocusedPath(resource.path);
      }
    }
  }, [activeResourceId, allLoadedResources]);

  // Helper: Normalize path
  const normalizePath = useCallback(
    (p: string) => normalizeTreePath(p),
    [],
  );

  // Helper: Find a node by path
  const findNodeByPath = useCallback(
    (nodes: TreeNode[], path: string): TreeNode | null => {
      const target = normalizePath(path);
      for (const node of nodes) {
        if (normalizePath(node.path) === target) return node;
        if (node.children) {
          const found = findNodeByPath(node.children, path);
          if (found) return found;
        }
      }
      return null;
    },
    [normalizePath],
  );

  // Helper: map a resource path back to the collection that contains it.
  const findCollectionNameForPath = useCallback(
    (path: string): string => resolveCollectionName(collections, path),
    [collections],
  );

  // Runs a store mutation and turns a swallowed store error into visible
  // feedback. Store actions never reject (they `set({ error })`), so callers
  // used to see nothing at all when an import or delete failed.
  const runMutation = useCallback(
    async (
      action: () => Promise<unknown>,
      failureKey: string,
      failureFallback: string,
    ): Promise<boolean> => {
      setTreeError(null);
      useDatabaseStore.setState({ error: null });
      try {
        await action();
      } catch (err) {
        setTreeError(
          t(failureKey, {
            defaultValue: failureFallback,
            message: err instanceof Error ? err.message : String(err),
          }),
        );
        return false;
      }
      const storeError = useDatabaseStore.getState().error;
      if (storeError) {
        setTreeError(
          t(failureKey, {
            defaultValue: failureFallback,
            message: storeError,
          }),
        );
        return false;
      }
      return true;
    },
    [t],
  );

  // Handler for creating new collection
  const handleCreateCollection = useCallback(async () => {
    // Open native directory selection dialog
    // Use dynamic import for Tauri generic compatibility if needed, or assume standard
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        directory: true,
        multiple: false,
        title: "Select Database Folder",
      });
      if (selected && typeof selected === "string") {
        const name = selected.split(/[/\\]/).pop() || "New Database";
        // We could ask for a name override, but simplest is folder name.
        const ok = await runMutation(
          () => createCollection(name, selected),
          "database.createCollectionFailed",
          "Could not create the collection: {{message}}",
        );
        if (ok) {
          // Refresh lookup data for the new collection (or clear it)
          useTypedMetadataStore.getState().clearAllLookupData();
          useTypedMetadataStore.getState().loadAllLookupData();
        }
      }
    } catch (err) {
      console.error("Failed to pick folder:", err);
      setTreeError(
        t("database.createCollectionFailed", {
          defaultValue: "Could not create the collection: {{message}}",
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }, [createCollection, runMutation, t]);

  // --- Build file tree from resources (FETCH FROM RUST) ---

  useEffect(() => {
    fetchCollections();
  }, [fetchCollections]);

  // Aggregates come from the junction tables, so they must be re-read whenever
  // the rows change (import, move, delete, metadata save).
  useEffect(() => {
    fetchCollectionStats();
  }, [fetchCollectionStats, loadedCollections, allLoadedResources]);

  // --- New Logic to Populate File Tree ---
  useEffect(() => {
    if (!collections || collections.length === 0) {
      setFileTree([]);
      return;
    }

    const buildTree = () => {
      // 1. Create root nodes for each collection
      const roots: TreeNode[] = collections.map((col) => ({
        id: col.name, // Using name as ID for root (matches logic elsewhere)
        name: col.name,
        type: "folder",
        path: col.path || "",
        children: [],
      }));

      // 2. Populate each collection with its resources
      allLoadedResources.forEach((resource) => {
        // Find which collection this resource belongs to
        const root = roots.find((r) => r.name === resource.collection);
        if (!root) return;

        // Skip if resource has no path
        if (!resource.path) return;

        // Determine relative path parts (basic implementation)
        // Ensure paths are normalized
        const rootPath = normalizePath(root.path);
        const resourcePath = normalizePath(resource.path);

        // If resource is not inside collection path, we might just list it at root?
        // Or we try to build hierarchy.
        // Let's assume standard behavior: resource.path starts with root.path
        let relativePath = "";
        if (resourcePath.startsWith(rootPath)) {
          relativePath = resourcePath.substring(rootPath.length);
        } else {
          // Fallback: just use full path or filename if outside logic
          relativePath = "/" + resourcePath.split("/").pop();
        }

        // Remove leading slash
        if (relativePath.startsWith("/")) relativePath = relativePath.slice(1);

        const parts = relativePath.split("/");
        let currentNode = root;

        parts.forEach((part, index) => {
          const isFile = index === parts.length - 1;
          const currentPath =
            rootPath + "/" + parts.slice(0, index + 1).join("/");

          if (!currentNode.children) currentNode.children = [];

          let child = currentNode.children.find((c) => c.name === part);

          if (!child) {
            const nodeType = isFile
              ? resource.kind === "folder"
                ? "folder"
                : "file"
              : "folder";
            child = {
              id: currentPath,
              name: part,
              type: nodeType,
              path: currentPath,
              children: [],
            };
            currentNode.children.push(child);
          }
          currentNode = child;
        });
      });

      // Sort: Folders first, then files, alphabetical
      const sortNodes = (nodes: TreeNode[]) => {
        nodes.sort((a, b) => {
          if (a.type === b.type) return a.name.localeCompare(b.name);
          return a.type === "folder" ? -1 : 1;
        });
        nodes.forEach((node) => {
          if (node.children) sortNodes(node.children);
        });
      };

      sortNodes(roots);

      setFileTree(roots);
    };

    buildTree();
  }, [collections, allLoadedResources, normalizePath]);

  // --- Handlers ---
  const handleImport = useCallback(async () => {
    try {
      const selected = await open({
        directory: true,
        title: t("database.selectImportFolder"),
      });
      if (selected && typeof selected === "string") {
        const separator = selected.includes("\\") ? "\\" : "/";
        const name = selected.split(separator).pop() || "Imported";
        await runMutation(
          () => importFolder(selected, name),
          "database.importFailed",
          "Import failed: {{message}}",
        );
      }
    } catch (e) {
      setTreeError(
        t("database.importFailed", {
          defaultValue: "Import failed: {{message}}",
          message: e instanceof Error ? e.message : String(e),
        }),
      );
    }
  }, [importFolder, t, runMutation]);

  const handleAddFolderToCollection = useCallback(
    async (collectionName: string) => {
      try {
        const selected = await open({
          directory: true,
          multiple: false,
          title: t("database.selectFolderToAdd"),
        });

        if (selected && typeof selected === "string") {
          const ok = await runMutation(
            () => addFolderToCollection(collectionName, selected),
            "database.importFailed",
            "Import failed: {{message}}",
          );
          if (ok) await fetchCollections();
        }
      } catch (err) {
        setTreeError(
          t("database.importFailed", {
            defaultValue: "Import failed: {{message}}",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    },
    [addFolderToCollection, t, fetchCollections, runMutation],
  );

  const handleImportFileToCollection = useCallback(
    async (collectionName: string) => {
      try {
        const selected = await open({
          directory: false,
          multiple: true,
          title: t("database.selectFileToImport"),
          filters: [
            {
              name: "TeX Files",
              extensions: ["tex", "sty", "cls", "bib", "pdf", "png", "jpg"],
            },
          ],
        });

        if (selected) {
          const files = Array.isArray(selected) ? selected : [selected];
          const failed: string[] = [];
          for (const file of files) {
            try {
              await runMutation(
                () => importFile(file, collectionName),
                "database.importFailed",
                "Import failed: {{message}}",
              );
            } catch (err) {
              // A file that is already in the collection rejects with a
              // human-readable message; collect it instead of aborting the rest.
              failed.push(err instanceof Error ? err.message : String(err));
            }
          }
          await fetchCollections();
          if (failed.length > 0) setTreeError(failed.join("\n"));
        }
      } catch (err) {
        setTreeError(
          t("database.importFailed", {
            defaultValue: "Import failed: {{message}}",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    },
    [importFile, t, fetchCollections, runMutation],
  );

  const handleDeleteClick = useCallback(
    (
      item: {
        type: "collection" | "file" | "folder";
        name: string;
        id: string;
        path?: string;
      },
      e: React.MouseEvent,
    ) => {
      e.stopPropagation();
      setItemToDelete(item);
      setDeleteModalOpen(true);
    },
    [],
  );

  const confirmDelete = useCallback(async () => {
    if (!itemToDelete) return;

    let ok = true;
    if (itemToDelete.type === "collection") {
      ok = await runMutation(
        () => deleteCollection(itemToDelete.id), // Collection ID is its name
        "database.deleteFailed",
        "Delete failed: {{message}}",
      );
    } else if (itemToDelete.type === "file") {
      ok = await runMutation(
        () => deleteResource(itemToDelete.id),
        "database.deleteFailed",
        "Delete failed: {{message}}",
      );
    } else if (itemToDelete.type === "folder") {
      // Folder deletion: Delete the explicit folder resource (if exists)
      // AND all descendant resources (implicit deletion of contents)
      const targets = allLoadedResources.filter((r) => {
        // Match explicit folder or descendants
        if (itemToDelete.id && r.id === itemToDelete.id) return true;
        if (itemToDelete.path) {
          return isPathInside(itemToDelete.path, r.path);
        }
        return false;
      });

      for (const target of targets) {
        const deleted = await runMutation(
          () => deleteResource(target.id),
          "database.deleteFailed",
          "Delete failed: {{message}}",
        );
        if (!deleted) {
          ok = false;
          break;
        }
      }
    }

    // Keep the dialog open on failure so the user sees it can be retried.
    if (ok) {
      setDeleteModalOpen(false);
      setItemToDelete(null);
    }
  }, [
    itemToDelete,
    deleteCollection,
    deleteResource,
    allLoadedResources,
    normalizePath,
    runMutation,
  ]);

  const cancelDelete = useCallback(() => {
    setDeleteModalOpen(false);
    setItemToDelete(null);
  }, []);

  const handleStartRename = useCallback(
    (node: TreeNode) => {
      const path = node.path;
      const name = node.name;
      if (!path || !name) return;
      const resource = allLoadedResources.find(
        (r) => normalizePath(r.path ?? "") === normalizePath(path),
      );
      setRenameTarget({
        resourceId: resource?.id ?? path,
        path,
        name,
      });
      setRenameValue(name);
    },
    [allLoadedResources, normalizePath],
  );

  const commitRename = useCallback(async () => {
    if (!renameTarget) return;
    const newName = renameValue.trim();

    const invalid = validateItemName(renameValue);
    if (invalid) {
      setTreeError(
        invalid === "required"
          ? t("database.nameRequired", { defaultValue: "Please enter a name." })
          : t("database.nameNoSeparator", {
              defaultValue: "The name cannot contain / or \\.",
            }),
      );
      return;
    }
    if (newName === renameTarget.name) {
      setRenameTarget(null);
      return;
    }

    const ok = await runMutation(async () => {
      const { rename: renameFs } = await import("@tauri-apps/plugin-fs");
      const separator = renameTarget.path.includes("\\") ? "\\" : "/";
      const parentDir = renameTarget.path.replace(/[\\/][^\\/]*$/, "");
      const newPath = `${parentDir}${separator}${newName}`;

      const { moveLinkedSource } = await import("../../services/solutionMove");
      if (await moveLinkedSource(renameTarget.path, newPath)) return;
      await renameFs(renameTarget.path, newPath);
      try {
        // The tree renders `resources` rows, so a disk-only rename would
        // disappear on the next reload.
        await invoke("update_cell_cmd", {
          tableName: "resources",
          id: renameTarget.resourceId,
          column: "path",
          value: newPath,
        });
      } catch (err) {
        // The file is already renamed on disk at this point. Put it back so the
        // tree and the filesystem never disagree.
        await renameFs(newPath, renameTarget.path).catch(() => undefined);
        throw err;
      }
      // Move the open tab and local solution recovery only after both writes.
      renameTab(renameTarget.path, newPath, newName);
      await fetchResourcesForLoadedCollections();
    }, "database.renameFailed", "Rename failed: {{message}}");

    if (ok) {
      setRenameTarget(null);
      setTreeError(null);
    }
  }, [
    renameTarget,
    renameValue,
    runMutation,
    t,
    renameTab,
    fetchResourcesForLoadedCollections,
  ]);

  /**
   * Opens the inline creation input inside `targetPath`.
   *
   * `targetPath` is the folder the new item lands in — the clicked folder, the
   * collection root, or the parent of the clicked file. It used to be derived
   * from the node's *label*, so "New File" on a subfolder silently did nothing
   * (the label is not a collection name) or wrote into a wrong collection.
   */
  const handleStartCreation = useCallback(
    (targetPath: string, collectionName: string, type: "file" | "folder") => {
      if (!targetPath || !collectionName) {
        // Never fail silently: this is a UI wiring bug, not a user mistake.
        console.error("Cannot create an item without a target folder", {
          targetPath,
          collectionName,
          type,
        });
        setTreeError(
          t("database.createFailed", {
            defaultValue: "Could not create the item: target folder unknown.",
          }),
        );
        return;
      }

      const parentPath = targetPath.replace(/[\\/]+$/, "");
      // Find the deepest existing node for this folder so the input can be
      // injected into it (and so we know its id).
      const targetNode = findNodeByPath(fileTree, targetPath);

      // Delay setting state to allow Menu to close and restore focus
      setTimeout(() => {
        setTreeError(null);
        setCreatingCollectionItem({
          type,
          parentId: targetNode?.id || collectionName,
          parentPath: parentPath || targetPath,
          folderNodePath: targetNode?.path ?? targetPath,
          collectionName,
        });
      }, 100);
    },
    [fileTree, findNodeByPath, t],
  );

  // --- Collections filtering ---

  const mapNode = useCallback(
    (node: TreeNode): TreeNodeData => {
      const ALLOWED_EXTENSIONS = [
        "tex",
        "bib",
        "pdf",
        "png",
        "jpg",
        "jpeg",
        "sty",
        "cls",
        "dtx",
        "ins",
      ];

      let children: TreeNodeData[] = [];
      if (node.children) {
        children = node.children
          .filter((child) => {
            if (child.type === "folder") return true;
            const ext = child.name.split(".").pop()?.toLowerCase();
            return ALLOWED_EXTENSIONS.includes(ext || "");
          })
          .map(mapNode);
      }

      // Inject "Creating" node if matches
      if (
        creatingCollectionItem &&
        normalizePath(creatingCollectionItem.folderNodePath) ===
          normalizePath(node.path)
      ) {
        children.push({
          value: `__creating__${node.path}`,
          label: "",
          nodeProps: {
            "data-type": "creating_input",
            "data-collection": "UNKNOWN_IN_RECURSION",
          },
        });
      }

      return {
        value: node.path,
        label: node.name,
        children: children.length > 0 ? children : undefined,
        nodeProps: {
          "data-type": node.type,
          "data-path": node.path,
        },
      };
    },
    [creatingCollectionItem, normalizePath],
  );

  const handleCommitCreation = useCallback(
    async (rawName: string, type: "file" | "folder") => {
      if (!creatingCollectionItem) {
        return;
      }

      const { collectionName, parentPath } = creatingCollectionItem;

      // Empty input used to create a file literally called ".tex": the "no
      // extension" branch appended the default extension to an empty name.
      const invalid = validateItemName(rawName);
      if (invalid) {
        setTreeError(
          invalid === "required"
            ? t("database.nameRequired", {
                defaultValue: "Please enter a name.",
              })
            : t("database.nameNoSeparator", {
                defaultValue: "The name cannot contain / or \\.",
              }),
        );
        return;
      }

      const fullPath = buildNewItemPath(parentPath, rawName, type);

      setTreeError(null);
      try {
        if (type === "file") {
          await createResource(fullPath, collectionName, "");
        } else {
          await createFolder(fullPath, collectionName);
        }
        // The store awaits its own refresh, so the node is already listed.
        setCreatingCollectionItem(null);
      } catch (err) {
        // Keep the input open so the user can correct the name and retry.
        setTreeError(
          t("database.createFailed", {
            defaultValue: "Could not create the item: {{message}}",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    },
    [creatingCollectionItem, createResource, createFolder, t],
  );

  // --- Folder click handler ---
  const handleFolderClick = useCallback((node: TreeNode) => {
    setFocusedPath(node.path);
  }, []);

  // --- File click handler ---
  const handleFileClick = useCallback(
    (node: TreeNode) => {
      // Visual select
      setFocusedPath(node.path);

      // Tree node paths are always normalised to "/", while `resource.path`
      // keeps whatever the backend stored (on Windows: "\"). A strict compare
      // made every nested file unclickable there.
      const target = normalizePath(node.path);
      const resource = allLoadedResources.find(
        (r) => normalizePath(r.path ?? "") === target,
      );
      if (resource) {
        selectResource(resource.id);
        if (onOpenFileNode) {
          onOpenFileNode({
            id: resource.path,
            name: node.name,
            path: resource.path,
            type: "file",
            children: [],
          });
        }
      }
    },
    [allLoadedResources, selectResource, onOpenFileNode, normalizePath],
  );

  // --- Statistics Logic ---
  // Counts come from the backend aggregates (junction tables). Folding
  // `allLoadedResources` here used to under-report every hierarchy count,
  // because typed resources keep an empty `metadata` JSON column.
  const statistics = useMemo(() => {
    return loadedCollections.map((colName) => {
      const stats = collectionStats[colName];

      // File types are cheap to derive from the loaded rows and are not part
      // of the SQL aggregate.
      const fileTypes: Record<string, number> = {};
      allLoadedResources
        .filter((r) => r.collection === colName && !r.path.includes("/.git/"))
        .forEach((r) => {
          const ext = r.path?.split(".").pop()?.toLowerCase() || "unknown";
          fileTypes[ext] = (fileTypes[ext] || 0) + 1;
        });

      return {
        name: colName,
        fileCount: stats?.fileCount ?? 0,
        chapterCount: stats?.chapterCount ?? 0,
        sectionCount: stats?.sectionCount ?? 0,
        subsectionCount: stats?.subsectionCount ?? 0,
        imageCount: stats?.imageCount ?? 0,
        tagCount: stats?.tagCount ?? 0,
        lastModified: stats?.lastModified ?? null,
        fileTypes,
      };
    });
  }, [loadedCollections, collectionStats, allLoadedResources]);

  const handleDeleteSelected = useCallback(() => {
    if (!focusedPath) return;

    // 1. Check if it's a Collection (Root) - often name == path for roots in some logic, or name is key.
    // In fileTree, roots have id=name, path=path.
    // focusedPath is the 'path' property.

    // Check if focusedPath matches a collection's path
    const collectionByPath = collections.find(
      (c) => normalizePath(c.path || "") === normalizePath(focusedPath),
    );
    const collectionByName = collections.find((c) => c.name === focusedPath); // fallback if focusedPath is just name

    const collection = collectionByPath || collectionByName;

    if (collection) {
      handleDeleteClick(
        { type: "collection", name: collection.name, id: collection.name },
        {
          stopPropagation: () => {},
        } as unknown as React.MouseEvent,
      );
      return;
    }

    // 2. Resource or Implicit Folder
    // We check for any resource matching the path.
    const resource = allLoadedResources.find(
      (r) => normalizePath(r.path) === normalizePath(focusedPath),
    );

    if (resource) {
      const type = resource.kind === "folder" ? "folder" : "file";
      handleDeleteClick(
        {
          type: type as "file" | "folder",
          name:
            resource.path.split(/[/\\]/).pop() ||
            (type === "folder" ? "Folder" : "File"),
          id: resource.id,
          path: resource.path,
        },
        {
          stopPropagation: () => {},
        } as unknown as React.MouseEvent,
      );
      return;
    }

    // 3. Implicit Folder (not a resource itself, but deeper path in tree)
    // Check if any resources start with this path
    const isImplicitFolder = allLoadedResources.some((r) =>
      normalizePath(r.path).startsWith(normalizePath(focusedPath) + "/"),
    );

    if (isImplicitFolder) {
      handleDeleteClick(
        {
          type: "folder",
          name: focusedPath.split(/[/\\]/).pop() || "Folder",
          id: "", // No direct ID
          path: focusedPath,
        },
        {
          stopPropagation: () => {},
        } as unknown as React.MouseEvent,
      );
      return;
    }
  }, [
    focusedPath,
    collections,
    allLoadedResources,
    handleDeleteClick,
    normalizePath,
  ]);

  // Toolbar Actions including View Toggle
  const toolbarActions: ToolbarAction[] = useMemo(() => {
    const actions: ToolbarAction[] = [
      {
        icon: faPlus,
        tooltip: t("database.createCollection"),
        onClick: () => handleCreateCollection(),
      },
      {
        icon: faSearch,
        tooltip: "Toggle Search",
        variant: isSearchVisible ? "filled" : "subtle",
        onClick: () => setIsSearchVisible((v) => !v),
      },
      {
        icon: isToggleExpanded ? faCompress : faExpand,
        tooltip: isToggleExpanded ? t("file.collapseAll") : t("file.expandAll"),
        onClick: handleToggleExpand,
      },
      {
        icon: faSync,
        tooltip: t("common.refresh"),
        onClick: () => fetchCollections(),
      },
      // Toggle View Action
      {
        icon: activeView === "collections" ? faTable : faDatabase, // Icon to switch TO the other view
        tooltip:
          activeView === "collections" ? "Show Statistics" : "Show Files",
        onClick: () =>
          setActiveView((v) =>
            v === "collections" ? "statistics" : "collections",
          ),
        variant: "subtle",
      },
    ];

    if (activeView === "collections") {
      actions.splice(1, 0, {
        icon: faFolderOpen,
        tooltip: t("database.importFolderAsCollection"),
        onClick: handleImport,
      });
    }

    return actions;
  }, [
    activeView,
    fetchCollections,
    handleCreateCollection,
    handleImport,
    t,
    isToggleExpanded,
    handleToggleExpand,
  ]);

  // The Mantine tree data: roots limited to loaded collections, then filtered
  // by the search query and mapped into Mantine's node shape.
  const filteredTreeData = useMemo(() => {
    // 1. Filter roots by loaded collections
    const visibleRoots = fileTree.filter((node) =>
      loadedCollections.includes(node.id),
    );

    // 2. Filter content by search query
    const searchedRoots = filterNodes(visibleRoots, searchQuery);

    // 3. Map to Mantine data format
    return searchedRoots.map(mapNode);
  }, [fileTree, loadedCollections, searchQuery, filterNodes, mapNode]);

  const renderTreeNode = useCallback(
    ({ node, expanded, elementProps, level }: any) => {
      const type = node.nodeProps?.["data-type"];
      const indentSize = 1.2;

      if (type === "empty_placeholder") {
        return (
          <Text
            size="xs"
            c="dimmed"
            fs="italic"
            py={4}
            pl={`calc(${level * indentSize}rem + 24px)`}
          >
            {node.label}
          </Text>
        );
      }

      if (type === "creating_input") {
        return (
          <Box
            py={2}
            style={{
              width: "100%",
              paddingLeft: `calc(${level * indentSize}rem + 24px)`,
            }}
          >
            <TextInput
              size="xs"
              autoFocus
              aria-label={t("database.newItemName", {
                defaultValue: "Name of the new item",
              })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void handleCommitCreation(
                    e.currentTarget.value,
                    creatingCollectionItem!.type,
                  );
                } else if (e.key === "Escape") {
                  setCreatingCollectionItem(null);
                  setTreeError(null);
                }
              }}
              onBlur={() => {
                setCreatingCollectionItem(null);
                setTreeError(null);
              }}
              placeholder={t("database.namePlaceholder", {
                defaultValue: "Name…",
              })}
            />
          </Box>
        );
      }

      // File/Folder Node
      const isFolder = type === "folder";
      const path = node.value as string;
      const isCollectionRoot = level === 1; // Assuming collections are at level 1

      // The collection this node belongs to. `level === 1` roots are collections;
      // deeper nodes belong to the collection whose root path contains them.
      // Deriving this from the node's *label* (the old behaviour) broke as soon
      // as the node was a subfolder instead of a collection root.
      const nodeCollectionName = isCollectionRoot
        ? (node.label as string)
        : findCollectionNameForPath(path);

      // Where "New File" / "New Folder" should put the item: inside a folder
      // node, or next to a file node.
      const creationTargetPath = resolveCreationTargetPath(path, isFolder);

      const getFileIcon = (name: string) => {
        const ext = name.split(".").pop()?.toLowerCase();
        const color = fileIconColor(fileIconColorKind(name));
        switch (ext) {
          case "tex":
            return { icon: faFileCode, color };
          case "bib":
            return { icon: faBook, color };
          case "pdf":
            return { icon: faFilePdf, color };
          case "png":
          case "jpg":
          case "jpeg":
            return { icon: faFileImage, color };
          case "sty":
          case "cls":
            return { icon: faFileCode, color };
          case "dtx":
          case "ins":
            return { icon: faFile, color };
          default:
            return { icon: faFile, color };
        }
      };

      const { icon: fileIcon, color: fileColor } = isFolder
        ? { icon: expanded ? faFolderOpen : faFolder, color: fileIconColor("folder") }
        : getFileIcon(node.label as string);

      const nodeContent = (
        <React.Fragment>
          {isCollectionRoot && node.value !== filteredTreeData[0]?.value && (
            <Divider my="xs" variant="dashed" />
          )}
          <Group
            gap={6}
            wrap="nowrap"
            {...elementProps}
            onClick={(e) => {
              elementProps.onClick(e);
              if (isFolder) {
                handleFolderClick({
                  path,
                  name: node.label,
                  type: "folder",
                  id: path,
                } as any);
              } else {
                handleFileClick({
                  path,
                  name: node.label,
                  type: "file",
                  id: path,
                } as any);
              }
            }}
            style={{
              paddingLeft: `calc(${level * indentSize}rem + 0px)`,
              paddingTop: 2,
              paddingBottom: 2,
              cursor: "pointer",
              backgroundColor:
                focusedPath === path
                  ? "var(--mantine-primary-color-light-hover)"
                  : "transparent",
              border:
                focusedPath === path
                  ? "1px solid var(--mantine-primary-color-light-color)"
                  : "1px solid transparent",
              borderRadius: 4,
              alignItems: "center",
              width: "100%",
            }}
          >
            {/* Chevron for expansion */}
            <Box
              w={14}
              style={{
                display: "flex",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {isFolder && (
                <FontAwesomeIcon
                  icon={faChevronRight}
                  style={{
                    width: 10,
                    height: 10,
                    transition: "transform 0.2s",
                    transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
                    color: "var(--app-icon-muted)",
                  }}
                />
              )}
            </Box>

            <FontAwesomeIcon
              icon={fileIcon}
              style={{
                color: fileColor,
                width: 12,
                height: 12,
              }}
            />
            <Text size="xs" truncate style={{ lineHeight: 1.2, flex: 1 }}>
              {node.label}
            </Text>

            {/* Actions for Collection Root */}
            {isCollectionRoot && (
              <Group gap={1} wrap="nowrap" onClick={(e) => e.stopPropagation()}>
                <Tooltip label={t("database.newFile")} withArrow position="top">
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartCreation(
                        creationTargetPath,
                        nodeCollectionName,
                        "file",
                      );
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faFileCirclePlus}
                      style={{ height: 12 }}
                    />
                  </ActionIcon>
                </Tooltip>
                <Tooltip
                  label={t("database.newFolder")}
                  withArrow
                  position="top"
                >
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartCreation(
                        creationTargetPath,
                        nodeCollectionName,
                        "folder",
                      );
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faFolderPlus}
                      style={{ height: 14 }}
                    />
                  </ActionIcon>
                </Tooltip>
                {/* Import Actions */}
                <Tooltip
                  label={t("database.importFile")}
                  withArrow
                  position="top"
                >
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleImportFileToCollection(node.label as string);
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faFileImport}
                      style={{ height: 12 }}
                    />
                  </ActionIcon>
                </Tooltip>
                <Tooltip
                  label={t("database.addFolder")}
                  withArrow
                  position="top"
                >
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAddFolderToCollection(node.label as string);
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faFolderOpen}
                      style={{ height: 12 }}
                    />
                  </ActionIcon>
                </Tooltip>

                <Tooltip label={t("common.delete")} withArrow position="top">
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-danger)"
                    disabled={
                      !focusedPath ||
                      !normalizePath(focusedPath).startsWith(
                        normalizePath(node.value as string),
                      )
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSelected();
                    }}
                  >
                    <FontAwesomeIcon icon={faTrash} style={{ height: 12 }} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            )}

            {/* Actions for Non-Root Items */}
            {!isCollectionRoot && (
              <Menu shadow="md" width={200} position="bottom-end">
                <Menu.Target>
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="var(--app-text-muted)"
                    onClick={(e) => e.stopPropagation()}
                    style={{ opacity: 0.5 }}
                  >
                    <FontAwesomeIcon
                      icon={faEllipsisVertical}
                      style={{ height: 12 }}
                    />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{node.label}</Menu.Label>
                  {isFolder ? (
                    <>
                      <Menu.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFileCirclePlus}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartCreation(
                        creationTargetPath,
                        nodeCollectionName,
                        "file",
                      );
                        }}
                      >
                        New File
                      </Menu.Item>
                      <Menu.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFolderPlus}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartCreation(
                        creationTargetPath,
                        nodeCollectionName,
                        "folder",
                      );
                        }}
                      >
                        New Folder
                      </Menu.Item>
                      <Menu.Divider />
                      <Menu.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faPen}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartRename({
                            path,
                            name: node.label as string,
                            type: "file",
                            id: path,
                          });
                        }}
                      >
                        {t("common.rename", { defaultValue: "Rename" })}
                      </Menu.Item>
                      <Menu.Divider />
                      <Menu.Item
                        color="var(--app-danger)"
                        leftSection={
                          <FontAwesomeIcon
                            icon={faTrash}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteClick(
                            {
                              type: "folder",
                              name: node.label as string,
                              id: path,
                              path: path,
                            },
                            e,
                          );
                        }}
                      >
                        Delete Folder
                      </Menu.Item>
                    </>
                  ) : (
                    <>
                      <Menu.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFileImport}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          const resource = allLoadedResources.find(
                            (r) =>
                              normalizePath(r.path ?? "") ===
                              normalizePath(path),
                          );
                          if (resource && onExportDtex) {
                            onExportDtex(resource.id);
                          }
                        }}
                      >
                        Export to .dtex
                      </Menu.Item>
                      {path.toLowerCase().endsWith(".dtex") && (
                        <Menu.Item
                          leftSection={
                            <FontAwesomeIcon
                              icon={faFileCode}
                              style={{ width: 14 }}
                            />
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            const resource = allLoadedResources.find(
                              (r) =>
                              normalizePath(r.path ?? "") ===
                              normalizePath(path),
                            );
                            if (resource && onExportToTex) {
                              onExportToTex(resource.id);
                            }
                          }}
                        >
                          Export to .tex
                        </Menu.Item>
                      )}
                      <Menu.Divider />
                      <Menu.Item
                        leftSection={
                          <FontAwesomeIcon
                            icon={faPen}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartRename({
                            path,
                            name: node.label as string,
                            type: "file",
                            id: path,
                          });
                        }}
                      >
                        {t("common.rename", { defaultValue: "Rename" })}
                      </Menu.Item>
                      <Menu.Divider />
                      <Menu.Item
                        color="var(--app-danger)"
                        leftSection={
                          <FontAwesomeIcon
                            icon={faTrash}
                            style={{ width: 14 }}
                          />
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          const resource = allLoadedResources.find(
                            (r) =>
                              normalizePath(r.path ?? "") ===
                              normalizePath(path),
                          );
                          handleDeleteClick(
                            {
                              type: "file",
                              name: node.label as string,
                              id: resource?.id || path,
                              path: path,
                            },
                            e,
                          );
                        }}
                      >
                        Delete File
                      </Menu.Item>
                    </>
                  )}
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </React.Fragment>
      );

      return nodeContent;
    },
    [
      focusedPath,
      creatingCollectionItem,
      filteredTreeData,
      collections,
      allLoadedResources,
      onExportDtex,
      onExportToTex,
      t,
      normalizePath,
      findCollectionNameForPath,
      handleFolderClick,
      handleFileClick,
      handleStartCreation,
      handleDeleteClick,
      handleCommitCreation,
      setCreatingCollectionItem,
    ],
  );


  // Splits this component's own body work (hooks, store subscriptions, memos)
  // from the JSX tree React still has to render, reconcile and commit.
  markPerf("db:sidebar:before-return");
  return (
    <Stack p="xs" gap="xs" h="100%" style={{ overflow: "hidden" }}>
      {/* Header Toolbar */}
      <TreeToolbar
        title={
          activeView === "collections" ? t("database.title") : "Statistics"
        }
        actions={toolbarActions}
        // showExpandToggle={activeView === "collections"}
        isExpanded={isToggleExpanded}
        onToggleExpand={toggleExpandState}
      />

      {/* Toggleable Search Bar at Top */}
      {isSearchVisible && activeView === "collections" && (
        <Box
          px="xs"
          pb="xs"
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
          }}
        >
          <TreeSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            onClear={() => setSearchQuery("")}
            placeholder={t("database.searchCollections")}
          />
        </Box>
      )}

      {/* Collections MultiSelect - Always visible or only in Collections view? 
           User said "Eπιλέγοντας μια βάση... εμφανίζεται από κάτω ένα tree view".
           And "Searchbar στο κάτω μέρος" (old request).
           I will keep MultiSelect at top as it drives content for both views.
       */}
      <Stack gap="xs">
        <MultiSelect
          id="datatex-collection-select"
          data={collections.map((c) => c.name)}
          value={loadedCollections}
          onChange={(val) => setLoadedCollections(val)}
          searchable
          clearable
          placeholder={t("database.selectCollections")}
          nothingFoundMessage={t("common.noResults")}
          size="sm"
          renderOption={({ option, checked }) => (
            <Group gap="sm">
              <Checkbox checked={checked} readOnly tabIndex={-1} size="xs" />
              <FontAwesomeIcon
                icon={faDatabase}
                style={{
                  width: 14,
                  height: 14,
                  color: checked ? "var(--app-success)" : "var(--app-text)",
                }}
              />
              <Text size="sm">{option.label}</Text>
            </Group>
          )}
          styles={{
            input: {
              backgroundColor: "var(--mantine-color-body)",
            },
          }}
        />
      </Stack>

      {/* Failure feedback: create / import / delete errors are not silent. */}
      {treeError && (
        <Alert
          color="var(--app-danger)"
          variant="light"
          py={6}
          px="xs"
          withCloseButton
          onClose={() => setTreeError(null)}
          closeButtonLabel={t("common.close", { defaultValue: "Close" })}
          role="alert"
        >
          <Text size="xs" style={{ wordBreak: "break-word" }}>
            {treeError}
          </Text>
        </Alert>
      )}

      {/* Main Content Area */}
      <Box style={{ flex: 1, overflow: "hidden", position: "relative" }}>
        {activeView === "collections" ? (
          <ScrollArea h="100%">
            {loadedCollections.length === 0 ? (
              <Text size="sm" c="dimmed" ta="center" mt="xl">
                {t("database.selectCollectionToView")}
              </Text>
            ) : (
              <Tree
                data={filteredTreeData}
                levelOffset={14}
                expandOnClick={true}
                renderNode={renderTreeNode}
                tree={tree}
              />
            )}
            {/* Bottom padding */}
            <Box h={20} />
          </ScrollArea>
        ) : (
          <ScrollArea h="100%">
            <Stack gap="md" p="xs">
              {statistics.map((stat) => (
                <Box
                  key={stat.name}
                  p="sm"
                  style={{
                    border: "1px solid var(--mantine-color-default-border)",
                    borderRadius: "var(--mantine-radius-md)",
                  }}
                >
                  <Group justify="space-between" mb="xs">
                    <Text fw={700} size="sm">
                      {stat.name}
                    </Text>
                    <FontAwesomeIcon
                      icon={faDatabase}
                      style={{ color: "var(--app-success)" }}
                    />
                  </Group>
                  <Group gap="xl" mb="xs">
                    <StatValue
                      label={t("database.stats.files")}
                      value={stat.fileCount}
                    />
                    <StatValue
                      label={t("database.stats.chapters")}
                      value={stat.chapterCount}
                    />
                    <StatValue
                      label={t("database.stats.sections")}
                      value={stat.sectionCount}
                    />
                  </Group>

                  <Group gap="xl" mb="xs">
                    <StatValue
                      label={t("database.stats.subsections")}
                      value={stat.subsectionCount}
                    />
                    <StatValue
                      label={t("database.stats.images")}
                      value={stat.imageCount}
                    />
                    <StatValue
                      label={t("database.stats.tags")}
                      value={stat.tagCount}
                    />
                  </Group>

                  {/* File Types */}
                  <Text size="xs" c="dimmed" mt="xs" mb={4}>
                    {t("database.stats.fileTypes")}
                  </Text>
                  <Group gap="xs" style={{ flexWrap: "wrap" }}>
                    {Object.entries(stat.fileTypes).map(([ext, count]) => (
                      <Box
                        key={ext}
                        px={6}
                        py={2}
                        style={{
                          backgroundColor: "var(--mantine-color-default-hover)",
                          borderRadius: 4,
                        }}
                      >
                        <Text size="xs">
                          {ext}: {count}
                        </Text>
                      </Box>
                    ))}
                  </Group>

                  {/* Last Modified */}
                  {stat.lastModified && (
                    <Text size="xs" c="dimmed" mt="md" ta="right">
                      {t("database.stats.updated")}:{" "}
                      {new Date(stat.lastModified).toLocaleDateString()}
                    </Text>
                  )}
                </Box>
              ))}
              {statistics.length === 0 && (
                <Text size="sm" c="dimmed" ta="center">
                  {t("database.stats.noDatabasesLoaded")}
                </Text>
              )}
            </Stack>
          </ScrollArea>
        )}
      </Box>

      {/* Modals */}
      <Modal
        opened={renameTarget !== null}
        onClose={() => {
          setRenameTarget(null);
          setTreeError(null);
        }}
        title={t("database.renameTitle", { defaultValue: "Rename" })}
        centered
        size="sm"
      >
        <Stack gap="md">
          <TextInput
            label={t("database.newItemName", {
              defaultValue: "Name of the new item",
            })}
            value={renameValue}
            onChange={(e) => setRenameValue(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitRename();
            }}
            data-autofocus
            autoFocus
          />
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              onClick={() => {
                setRenameTarget(null);
                setTreeError(null);
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void commitRename()}>
              {t("common.save", { defaultValue: "Save" })}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={deleteModalOpen}
        onClose={cancelDelete}
        title={
          itemToDelete?.type === "collection"
            ? t("database.deleteCollectionTitle")
            : t("database.deleteItemTitle", {
                defaultValue: "Remove from database",
              })
        }
        centered
        size="md"
      >
        <Stack gap="md">
          <Text>
            {itemToDelete?.type === "collection"
              ? t("database.deleteCollectionConfirm")
              : t("database.deleteItemConfirm", {
                  defaultValue: "Are you sure you want to remove",
                })}{" "}
            <Text component="span" fw={700}>
              "{itemToDelete?.name || itemToDelete?.id}"
            </Text>
            ?
          </Text>
          <Text size="sm" c="dimmed">
            {itemToDelete?.type === "collection"
              ? t("database.deleteCollectionWarning")
              : t("database.deleteItemWarning", {
                  defaultValue:
                    "The entry is removed from the database. The file on disk is not deleted and can be imported again.",
                })}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={cancelDelete}>
              {t("common.cancel")}
            </Button>
            <Button color="var(--app-danger)" onClick={confirmDelete}>
              {t("common.delete")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
};
