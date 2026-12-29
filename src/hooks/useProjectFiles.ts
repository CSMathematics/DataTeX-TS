import { useState, useCallback, useEffect, useRef } from "react";
import { FileSystemNode } from "../components/layout/Sidebar";
// Note: We'll import openTab/renameTab actions via props or store to keep hook reusable

interface UseProjectFilesOptions {
  onSetCompileError: (error: string | null) => void;
  onSetActiveActivity: (activity: string) => void;
  onAddToRecent: (path: string) => void;
  // Tab actions
  openTab: (tab: any) => void;
  renameTab: (oldId: string, newId: string, newTitle: string) => void;
  closeTab: (id: string) => void;
}

interface UseProjectFilesReturn {
  projectData: FileSystemNode[];
  projectRoots: string[];
  rootPath: string | null;
  loadingFiles: boolean;

  // Setters if needed directly
  setRootPath: React.Dispatch<React.SetStateAction<string | null>>;

  // Actions
  loadProjectFiles: (path: string) => Promise<void>;
  reloadProjectFiles: (roots: string[]) => Promise<void>;
  handleOpenFolder: () => Promise<void>;
  handleAddFolder: () => Promise<void>;
  handleRemoveFolder: (folderPath: string) => Promise<void>;
  handleOpenRecent: (path: string) => Promise<void>;
  handleCreateItem: (
    name: string,
    type: "file" | "folder",
    parentPath: string,
  ) => Promise<void>;
  handleRenameItem: (node: FileSystemNode, newName: string) => Promise<void>;
  handleDeleteItem: (node: FileSystemNode) => Promise<void>;
  handleMoveItem: (sourcePath: string, targetPath: string) => Promise<void>;
}

export function useProjectFiles({
  onSetCompileError,
  onSetActiveActivity,
  onAddToRecent,
  openTab,
  renameTab,
  closeTab,
}: UseProjectFilesOptions): UseProjectFilesReturn {
  const [projectData, setProjectData] = useState<FileSystemNode[]>([]);
  const [projectRoots, setProjectRoots] = useState<string[]>([]);
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const projectRootsRef = useRef<string[]>([]);
  const reloadGenerationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reloadGenerationRef.current += 1;
    };
  }, []);

  const updateProjectRoots = useCallback((roots: string[]) => {
    projectRootsRef.current = roots;
    setProjectRoots(roots);
  }, []);

  // --- HELPER: Load Project Files ---
  const loadFolderNode = useCallback(
    async (rootPath: string): Promise<FileSystemNode> => {
      const { invoke } = await import("@tauri-apps/api/core");
      try {
        return await invoke<FileSystemNode>("get_project_files", { rootPath });
      } catch (e) {
        console.error("Failed to load project files via Rust:", e);
        // Fallback or re-throw? Re-throwing ensures logic upstream handles it (logging error)
        throw e;
      }
    },
    [],
  );

  const reloadProjectFiles = useCallback(
    async (roots: string[]) => {
      const requestGeneration = ++reloadGenerationRef.current;
      const requestedRoots = [...roots];

      if (requestedRoots.length === 0) {
        if (mountedRef.current) {
          setProjectData([]);
          setLoadingFiles(false);
        }
        return;
      }

      if (mountedRef.current) {
        setLoadingFiles(true);
      }

      try {
        const rootNodes = await Promise.all(
          requestedRoots.map((root) => loadFolderNode(root)),
        );
        if (
          mountedRef.current &&
          requestGeneration === reloadGenerationRef.current
        ) {
          setProjectData(rootNodes);
        }
      } catch (e) {
        console.error("Failed to load project database", e);
      } finally {
        if (
          mountedRef.current &&
          requestGeneration === reloadGenerationRef.current
        ) {
          setLoadingFiles(false);
        }
      }
    },
    [loadFolderNode],
  );

  const loadProjectFiles = useCallback(
    async (path: string) => {
      await reloadProjectFiles([path]);
    },
    [reloadProjectFiles],
  );

  // --- Handlers ---

  const handleOpenFolder = useCallback(async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selectedPath = await open({
        directory: true,
        multiple: false,
        title: "Select Project Folder",
      });

      if (selectedPath && typeof selectedPath === "string") {
        setRootPath(selectedPath);
        const newRoots = [selectedPath];
        updateProjectRoots(newRoots);
        await reloadProjectFiles(newRoots);
        onSetActiveActivity("database");
        onAddToRecent(selectedPath);
      }
    } catch (e) {
      onSetCompileError("Failed to open folder: " + String(e));
    }
  }, [
    onAddToRecent,
    onSetActiveActivity,
    onSetCompileError,
    reloadProjectFiles,
    updateProjectRoots,
  ]);

  const handleAddFolder = useCallback(async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selectedPath = await open({
        directory: true,
        multiple: false,
        title: "Add Folder to Workspace",
      });

      if (selectedPath && typeof selectedPath === "string") {
        const currentRoots = projectRootsRef.current;
        if (!currentRoots.includes(selectedPath)) {
          const newRoots = [...currentRoots, selectedPath];
          updateProjectRoots(newRoots);
          void reloadProjectFiles(newRoots);
        }
        onSetActiveActivity("database");
      }
    } catch (e) {
      onSetCompileError("Failed to add folder: " + String(e));
    }
  }, [
    onSetActiveActivity,
    onSetCompileError,
    reloadProjectFiles,
    updateProjectRoots,
  ]);

  const handleRemoveFolder = useCallback(
    async (folderPath: string) => {
      const newRoots = projectRootsRef.current.filter(
        (root) => root !== folderPath,
      );
      updateProjectRoots(newRoots);
      void reloadProjectFiles(newRoots);
      setRootPath((currentRoot) =>
        currentRoot === folderPath ? null : currentRoot,
      );
    },
    [reloadProjectFiles, updateProjectRoots],
  );

  const handleOpenRecent = useCallback(
    async (path: string) => {
      try {
        const { stat } = await import("@tauri-apps/plugin-fs");
        const info = await stat(path).catch(() => null);
        if (!info?.isDirectory) {
          throw new Error(`Folder not found: ${path}`);
        }
        setRootPath(path);
        const newRoots = [path];
        updateProjectRoots(newRoots);
        await reloadProjectFiles(newRoots);
        onSetActiveActivity("database");
        onAddToRecent(path);
      } catch (e) {
        onSetCompileError("Failed to open recent project: " + String(e));
        throw e;
      }
    },
    [
      onAddToRecent,
      onSetActiveActivity,
      onSetCompileError,
      reloadProjectFiles,
      updateProjectRoots,
    ],
  );

  const handleCreateItem = useCallback(
    async (name: string, type: "file" | "folder", parentPath: string) => {
      try {
        const basePath = parentPath === "root" ? rootPath : parentPath;
        if (!basePath) {
          console.error("No project root defined");
          return;
        }
        const separator = basePath.includes("\\") ? "\\" : "/";
        const fullPath = `${basePath}${separator}${name}`;
        const { writeTextFile, mkdir } = await import("@tauri-apps/plugin-fs");
        if (type === "file") {
          await writeTextFile(fullPath, "");
          openTab({
            id: fullPath,
            title: name,
            type: "editor",
            content: "",
            language: "latex",
          });
        } else {
          await mkdir(fullPath);
        }

        void reloadProjectFiles(projectRootsRef.current);
      } catch (e) {
        onSetCompileError(`Failed to create ${type}: ${String(e)}`);
      }
    },
    [rootPath, openTab, onSetCompileError, reloadProjectFiles],
  );

  const handleRenameItem = useCallback(
    async (node: FileSystemNode, newName: string) => {
      try {
        const { rename: renameFs } = await import("@tauri-apps/plugin-fs");

        const lastSlashIndex = node.path.lastIndexOf(
          node.path.includes("\\") ? "\\" : "/",
        );
        const parentDir = node.path.substring(0, lastSlashIndex);
        const separator = node.path.includes("\\") ? "\\" : "/";
        const newPath = `${parentDir}${separator}${newName}`;

        const { moveLinkedSource } = await import("../services/solutionMove");
        if (node.type === "file" && await moveLinkedSource(node.path, newPath)) {
          void reloadProjectFiles(projectRootsRef.current);
          return;
        }
        await renameFs(node.path, newPath);

        if (node.type === "file") {
          renameTab(node.path, newPath, newName);
        }

        void reloadProjectFiles(projectRootsRef.current);
      } catch (e) {
        onSetCompileError(`Failed to rename: ${String(e)}`);
      }
    },
    [renameTab, onSetCompileError, reloadProjectFiles],
  );

  const handleDeleteItem = useCallback(
    async (node: FileSystemNode) => {
      try {
        const { remove } = await import("@tauri-apps/plugin-fs");
        const { confirm } = await import("@tauri-apps/plugin-dialog");

        const confirmed = await confirm(
          `Are you sure you want to delete '${node.name}'?`,
          { title: "Delete Item", kind: "warning" },
        );
        if (!confirmed) return;

        await remove(node.path, { recursive: node.type === "folder" });

        if (node.type === "file") {
          closeTab(node.path);
        }

        void reloadProjectFiles(projectRootsRef.current);
      } catch (e) {
        onSetCompileError(`Failed to delete: ${String(e)}`);
      }
    },
    [closeTab, onSetCompileError, reloadProjectFiles],
  );

  const handleMoveItem = useCallback(
    async (sourcePath: string, targetPath: string) => {
      try {
        const { rename: renameFs } = await import("@tauri-apps/plugin-fs");

        const sourceName = sourcePath.split(/[/\\]/).pop();
        if (!sourceName) return;

        const separator = targetPath.includes("\\") ? "\\" : "/";
        const newPath = `${targetPath}${separator}${sourceName}`;

        if (sourcePath === newPath) return;

        const { moveLinkedSource } = await import("../services/solutionMove");
        if (await moveLinkedSource(sourcePath, newPath)) {
          void reloadProjectFiles(projectRootsRef.current);
          return;
        }
        await renameFs(sourcePath, newPath);

        // Update tabs if open
        // Note: checking if tab is open requires access to tabs list, which we don't have here.
        // We might need to pass checking logic or just blind rename.
        // For simplicity, we just call renameTab - it should handle non-existent tabs gracefully or we assume success.
        renameTab(sourcePath, newPath, sourceName);

        void reloadProjectFiles(projectRootsRef.current);
      } catch (e) {
        onSetCompileError(`Failed to move item: ${String(e)}`);
      }
    },
    [renameTab, onSetCompileError, reloadProjectFiles],
  );

  return {
    projectData,
    projectRoots,
    rootPath,
    loadingFiles,
    setRootPath,
    loadProjectFiles,
    reloadProjectFiles,
    handleOpenFolder,
    handleAddFolder,
    handleRemoveFolder,
    handleOpenRecent,
    handleCreateItem,
    handleRenameItem,
    handleDeleteItem,
    handleMoveItem,
  };
}
