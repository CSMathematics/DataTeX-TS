import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { useAIApprovalStore } from "../../stores/aiApprovalStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useProjectStore } from "../../stores/projectStore";
import { useTabsStore } from "../../stores/useTabsStore";
import type { AIToolResult } from "./toolTypes";
import { getActiveToolExecutionContext } from "./toolContext";
import {
  DEFAULT_PERMISSION_MODE,
  shouldAutoApproveApproval,
} from "./permissionPolicy";

export function okResult(
  message: string,
  data?: unknown,
): AIToolResult {
  return { ok: true, message, data };
}

export function failResult(
  message: string,
  error?: unknown,
  rejected = false,
): AIToolResult {
  return {
    ok: false,
    message,
    error: error === undefined ? undefined : String(error),
    rejected: rejected || undefined,
  };
}

export function truncateText(text: string, max = 12000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…[truncated ${text.length - max} chars]`;
}

export function redactSecrets(text: string): string {
  return text.replace(
    /("?(?:api[_-]?key|token|password|secret|sessionKey)"?\s*[:=]\s*"?)([^",\s}]+)/gi,
    "$1[redacted]",
  );
}

export async function requestApproval(input: {
  tool: string;
  title: string;
  summary: string;
  details?: Array<{ label: string; value: string }>;
  diff?: { path: string; before: string; after: string; isNew?: boolean };
}): Promise<boolean> {
  const context = getActiveToolExecutionContext();
  const mode = context?.permissionMode ?? DEFAULT_PERMISSION_MODE;
  if (mode === "plan") {
    // Normally blocked earlier in executeAgentTool; this is defense in depth.
    throw new Error(
      "Blocked by Plan mode: this action changes state. Present a plan and ask the user to switch permission mode before making changes.",
    );
  }
  if (shouldAutoApproveApproval(mode, input.tool)) {
    return true;
  }
  return useAIApprovalStore.getState().requestApproval({
    ...input,
    ...(context?.conversationId
      ? { conversationId: context.conversationId }
      : {}),
  });
}

export function normalizeFsPath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const prefix = normalized.match(/^[A-Za-z]:\//)?.[0] ?? (normalized.startsWith("/") ? "/" : "");
  const rest = normalized.slice(prefix.length);
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > 0) parts.pop();
      continue;
    }
    parts.push(part);
  }
  return `${prefix}${parts.join("/")}`;
}

export function isPathInsideRoot(path: string, root: string): boolean {
  const p = normalizeFsPath(path);
  const r = normalizeFsPath(root);
  if (!r) return false;
  const windowsLike = /^[A-Za-z]:\//.test(p) || /^[A-Za-z]:\//.test(r);
  const pCmp = windowsLike ? p.toLowerCase() : p;
  const rCmp = windowsLike ? r.toLowerCase() : r;
  return pCmp === rCmp || pCmp.startsWith(`${rCmp}/`);
}

export function getCollectionRoots(): Array<{ name: string; path: string }> {
  return useDatabaseStore
    .getState()
    .collections.filter(
      (collection): collection is typeof collection & { path: string } =>
        typeof collection.path === "string" && collection.path.trim().length > 0,
    )
    .map((collection) => ({ name: collection.name, path: normalizeFsPath(collection.path) }));
}

export function getAllowedWorkspaceRoots(): string[] {
  const roots = new Set<string>();
  for (const collection of getCollectionRoots()) roots.add(collection.path);
  const project = useProjectStore.getState();
  if (project.rootPath) roots.add(normalizeFsPath(project.rootPath));
  for (const root of project.projectRoots) roots.add(normalizeFsPath(root));
  for (const tab of useTabsStore.getState().tabs) {
    if (tab.type !== "editor") continue;
    const normalized = normalizeFsPath(tab.id);
    const slash = normalized.lastIndexOf("/");
    if (slash > 0) roots.add(normalized.slice(0, slash));
  }
  return Array.from(roots);
}

export function isWithinWorkspace(path: string): boolean {
  return getAllowedWorkspaceRoots().some((root) => isPathInsideRoot(path, root));
}

export async function canonicalizePath(path: string): Promise<string> {
  try {
    const resolved = await invoke<string>("canonicalize_path_cmd", { path });
    if (typeof resolved === "string" && resolved.trim()) {
      return normalizeFsPath(resolved);
    }
  } catch {
    // Fall back to lexical normalization when canonicalization is unavailable.
  }
  return normalizeFsPath(path);
}

export async function isPathAllowedByCanonicalRoots(path: string): Promise<boolean> {
  const canonicalPath = await canonicalizePath(path);
  const roots = getAllowedWorkspaceRoots();
  for (const root of roots) {
    const canonicalRoot = await canonicalizePath(root);
    if (isPathInsideRoot(canonicalPath, canonicalRoot)) return true;
  }
  try {
    const collections = await invoke<Array<{ path?: string }>>("get_collections_cmd");
    for (const collection of collections) {
      if (!collection.path || !collection.path.trim()) continue;
      const canonicalRoot = await canonicalizePath(collection.path);
      if (isPathInsideRoot(canonicalPath, canonicalRoot)) return true;
    }
  } catch {
    // Database unavailable.
  }
  return false;
}

export async function isWithinWorkspaceOrCollections(path: string): Promise<boolean> {
  if (isWithinWorkspace(path)) return true;
  try {
    const collections = await invoke<Array<{ path?: string }>>("get_collections_cmd");
    return collections.some(
      (collection) =>
        typeof collection.path === "string" &&
        collection.path.trim().length > 0 &&
        isPathInsideRoot(path, collection.path),
    );
  } catch {
    return false;
  }
}

export async function assertWritablePath(path: string): Promise<string> {
  const normalized = normalizeFsPath(path);
  if (!normalized) throw new Error("A non-empty path is required.");
  if (!(await isWithinWorkspaceOrCollections(normalized))) {
    throw new Error(
      `Path is outside the registered collections and project workspace: ${normalized}`,
    );
  }
  return normalized;
}

export async function refreshDatabaseState(): Promise<void> {
  const store = useDatabaseStore.getState();
  await Promise.allSettled([
    store.fetchCollections(),
    store.fetchResourcesForLoadedCollections(),
    store.fetchCollectionStats(),
  ]);
}

export function refreshAfterGenericCommand(command: string): void {
  if (
    /(?:^|_)(?:resource|collection|folder|file)s?_/.test(command) ||
    command.includes("create_resource") ||
    command.includes("import_") ||
    command.includes("update_cell") ||
    command.includes("delete_")
  ) {
    void refreshDatabaseState();
  }
}

export function buildLineDiff(before: string, after: string, maxLines = 160): string {
  const oldLines = before.split(/\r?\n/);
  const newLines = after.split(/\r?\n/);
  const maxLen = Math.max(oldLines.length, newLines.length);
  if (maxLen > 400 || oldLines.length * newLines.length > 40_000) {
    const oldPreview = truncateText(before, 3000);
    const newPreview = truncateText(after, 3000);
    return `--- before\n${oldPreview}\n+++ after\n${newPreview}`;
  }
  const dp: number[][] = Array.from({ length: oldLines.length + 1 }, () =>
    new Array<number>(newLines.length + 1).fill(0),
  );
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      dp[i][j] =
        oldLines[i] === newLines[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines: string[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      lines.push(`  ${oldLines[i]}`);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push(`- ${oldLines[i]}`);
      i += 1;
    } else {
      lines.push(`+ ${newLines[j]}`);
      j += 1;
    }
  }
  while (i < oldLines.length) {
    lines.push(`- ${oldLines[i]}`);
    i += 1;
  }
  while (j < newLines.length) {
    lines.push(`+ ${newLines[j]}`);
    j += 1;
  }
  if (lines.length > maxLines) {
    const head = lines.slice(0, Math.floor(maxLines * 0.6));
    const tail = lines.slice(lines.length - Math.floor(maxLines * 0.35));
    return truncateText(
      `${head.join("\n")}\n… ${lines.length - head.length - tail.length} diff lines hidden …\n${tail.join("\n")}`,
      14000,
    );
  }
  return lines.join("\n");
}

export async function readTextIfExists(path: string): Promise<{ exists: boolean; content: string }> {
  try {
    const fileExists = await exists(path);
    if (!fileExists) return { exists: false, content: "" };
    return { exists: true, content: await readTextFile(path) };
  } catch {
    return { exists: false, content: "" };
  }
}

export async function writeTextEnsuringParent(path: string, content: string): Promise<void> {
  const normalized = normalizeFsPath(path);
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash > 0) {
    await mkdir(normalized.slice(0, lastSlash), { recursive: true });
  }
  await writeTextFile(normalized, content);
}

export function parseJsonArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

export function safeInvoke<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return invoke<T>(command, args);
}
