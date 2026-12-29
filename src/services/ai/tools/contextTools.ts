import { readTextFile } from "@tauri-apps/plugin-fs";
import { buildRuntimeProviderConfig } from "../../providerService";
import { useAIStore } from "../../../stores/aiStore";
import { useDatabaseStore, type Resource } from "../../../stores/databaseStore";
import { useTabsStore } from "../../../stores/useTabsStore";
import {
  hasAppCommand,
  executeAppCommand,
  listAppCommands,
} from "../../appCommandRegistry";
import { TAURI_COMMAND_NAMES } from "../appCommandCatalog";
import {
  AGENT_INTERNAL_COMMANDS,
  commandCategory,
  isNavigationAppAction,
  isReadOnlyCommand,
} from "../appCommandRisk";
import type { AITool } from "../toolTypes";
import {
  failResult,
  getAllowedWorkspaceRoots,
  isWithinWorkspaceOrCollections,
  isPathAllowedByCanonicalRoots,
  normalizeFsPath,
  okResult,
  refreshAfterGenericCommand,
  redactSecrets,
  requestApproval,
  safeInvoke,
  truncateText,
} from "../toolUtils";

export function summarizeResource(resource: Resource): Record<string, unknown> {
  return {
    id: resource.id,
    path: resource.path,
    title: resource.title,
    kind: resource.kind,
    collection: resource.collection,
    metadata: resource.metadata,
  };
}

export async function resolveResourceByIdOrPath(args: {
  resourceId?: string;
  path?: string;
  name?: string;
  collection?: string;
}): Promise<Resource | null> {
  if (args.resourceId) {
    const direct = await safeInvoke<Resource | null>("get_resource_cmd", {
      id: args.resourceId,
    }).catch(() => null);
    if (direct) return direct;
  }
  const collections = await safeInvoke<Array<{ name: string; path?: string }>>(
    "get_collections_cmd",
  ).catch(() => useDatabaseStore.getState().collections);
  const names = args.collection
    ? [args.collection]
    : collections.map((collection) => collection.name);
  if (names.length === 0) return null;
  const resources = await safeInvoke<Resource[]>(
    "get_resources_by_collections_cmd",
    { collections: names },
  ).catch(() => useDatabaseStore.getState().allLoadedResources);
  const normalizedPath = args.path ? normalizeFsPath(args.path) : null;
  const query = args.name?.toLowerCase().trim();
  return (
    resources.find((resource) => {
      if (normalizedPath && normalizeFsPath(resource.path) === normalizedPath) {
        return true;
      }
      if (!query) return false;
      return (
        (resource.title ?? "").toLowerCase().includes(query) ||
        resource.path.toLowerCase().includes(query) ||
        normalizeFsPath(resource.path).toLowerCase().includes(query)
      );
    }) ?? null
  );
}

function workspaceContextSnapshot() {
  const database = useDatabaseStore.getState();
  const tabsState = useTabsStore.getState();
  return {
    collections: database.collections.map((collection) => ({
      name: collection.name,
      path: collection.path,
      description: collection.description,
      kind: collection.kind,
    })),
    loadedCollections: database.loadedCollections,
    activeCollection: database.activeCollection,
    activeResourceId: database.activeResourceId,
    tabs: tabsState.tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      type: tab.type,
      isDirty: Boolean(tab.isDirty || tab.metadataDirty),
    })),
    activeTabId: tabsState.activeTabId,
    workspaceRoots: getAllowedWorkspaceRoots(),
    approvalPolicy:
      "Read-only and navigation tools run automatically. Every state-changing tool requires explicit user approval before it executes.",
  };
}

export const contextTools: AITool[] = [
  {
    name: "get_workspace_context",
    description:
      "Return the current DataTeX workspace snapshot: collections, open tabs, active tab/resource, current view and approval policy.",
    parameters: { type: "object", properties: {} },
    risk: "read",
    execute: async () => {
      const snapshot = workspaceContextSnapshot();
      let uiState: unknown = null;
      if (hasAppCommand("ai:get-ui-state")) {
        uiState = await executeAppCommand("ai:get-ui-state").catch(() => null);
      }
      return okResult("Workspace context loaded.", {
        ...snapshot,
        ui: uiState,
      });
    },
  },
  {
    name: "get_active_document",
    description:
      "Read the currently active editor document, including unsaved editor contents when available.",
    parameters: {
      type: "object",
      properties: {
        maxChars: { type: "integer", description: "Maximum characters to return (default 12000)" },
      },
    },
    risk: "read",
    execute: async (args) => {
      let document:
        | { tabId?: string; path?: string; title?: string; language?: string; content?: string; isDirty?: boolean }
        | null = null;
      if (hasAppCommand("ai:get-active-document")) {
        document = await executeAppCommand<typeof document>("ai:get-active-document");
      }
      if (!document) {
        const state = useTabsStore.getState();
        const tab = state.tabs.find((candidate) => candidate.id === state.activeTabId);
        if (!tab) return failResult("No active tab.");
        document = {
          tabId: tab.id,
          path: tab.id,
          title: tab.title,
          language: tab.language,
          content: tab.content ?? "",
          isDirty: Boolean(tab.isDirty),
        };
      }
      const maxChars = Math.min(Math.max(Number(args?.maxChars) || 12000, 500), 40000);
      return okResult("Active document loaded.", {
        ...document,
        content: truncateText(document.content ?? "", maxChars),
      });
    },
  },
  {
    name: "list_collections",
    description: "List all collections (databases) in the DataTeX database.",
    parameters: { type: "object", properties: {} },
    risk: "read",
    execute: async () => {
      const collections = await safeInvoke<unknown[]>("get_collections_cmd");
      return okResult(`Found ${collections.length} collection(s).`, collections);
    },
  },
  {
    name: "list_resources",
    description:
      "List resources/files inside collections. Optionally filter by collection name and text query.",
    parameters: {
      type: "object",
      properties: {
        collection: { type: "string", description: "Optional collection name" },
        query: { type: "string", description: "Optional text filter on title/path" },
        limit: { type: "integer", description: "Maximum resources to return (default 100, max 300)" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const collections = await safeInvoke<Array<{ name: string }>>("get_collections_cmd");
      const requested = args?.collection
        ? [String(args.collection)]
        : collections.map((collection) => collection.name);
      const missing = requested.filter(
        (name) => !collections.some((collection) => collection.name === name),
      );
      if (args?.collection && missing.length > 0) {
        return failResult(`Collection '${args.collection}' was not found.`);
      }
      const resources = requested.length
        ? await safeInvoke<Resource[]>("get_resources_by_collections_cmd", {
            collections: requested,
          })
        : [];
      const query = String(args?.query ?? "").trim().toLowerCase();
      const limit = Math.min(Math.max(Number(args?.limit) || 100, 1), 300);
      const filtered = resources.filter((resource) => {
        if (!query) return true;
        return (
          (resource.title ?? "").toLowerCase().includes(query) ||
          resource.path.toLowerCase().includes(query) ||
          resource.kind.toLowerCase().includes(query)
        );
      });
      return okResult(`${filtered.length} resource(s) matched.`, {
        total: filtered.length,
        returned: Math.min(filtered.length, limit),
        resources: filtered.slice(0, limit).map(summarizeResource),
      });
    },
  },
  {
    name: "get_resource",
    description: "Get a database resource by id or by exact path / name search.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        path: { type: "string" },
        name: { type: "string" },
        collection: { type: "string" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath(args ?? {});
      if (!resource) return failResult("Resource not found.");
      return okResult("Resource loaded.", resource);
    },
  },
  {
    name: "find_resource",
    description:
      "Find files in the database by partial name/path pattern, optionally within a collection.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Filename, path fragment, or wildcard pattern" },
        collection: { type: "string" },
      },
      required: ["name"],
    },
    risk: "read",
    execute: async (args) => {
      const raw = String(args?.name ?? "").trim();
      if (!raw) return failResult("Missing name.");
      const collections = await safeInvoke<Array<{ name: string }>>("get_collections_cmd");
      const names = args?.collection
        ? [String(args.collection)]
        : collections.map((collection) => collection.name);
      const resources = names.length
        ? await safeInvoke<Resource[]>("get_resources_by_collections_cmd", {
            collections: names,
          })
        : [];
      const pattern = raw.includes("*")
        ? new RegExp(
            `^${raw
              .split("*")
              .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
              .join(".*")}$`,
            "i",
          )
        : null;
      const needle = raw.toLowerCase();
      const matches = resources
        .filter((resource) =>
          pattern
            ? pattern.test(resource.path) || pattern.test(resource.title ?? "")
            : resource.path.toLowerCase().includes(needle) ||
              (resource.title ?? "").toLowerCase().includes(needle),
        )
        .slice(0, 25)
        .map(summarizeResource);
      return okResult(
        matches.length
          ? `Found ${matches.length} matching resource(s).`
          : `No resources matched '${raw}'.`,
        matches,
      );
    },
  },
  {
    name: "search_files",
    description: "Search text inside database resources with optional regex and file extensions.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        regex: { type: "boolean" },
        caseSensitive: { type: "boolean" },
        extensions: { type: "array", items: { type: "string" } },
        collections: { type: "array", items: { type: "string" } },
        maxResults: { type: "integer" },
      },
      required: ["query"],
    },
    risk: "read",
    execute: async (args) => {
      const result = await safeInvoke("search_database_files", {
        query: String(args?.query ?? ""),
        caseSensitive: Boolean(args?.caseSensitive),
        useRegex: Boolean(args?.regex),
        fileTypes: Array.isArray(args?.extensions) ? args.extensions : [],
        collections: Array.isArray(args?.collections) ? args.collections : [],
        maxResults: Math.min(Math.max(Number(args?.maxResults) || 20, 1), 100),
      });
      return okResult("Search completed.", result);
    },
  },
  {
    name: "semantic_search",
    description: "Search indexed database content by meaning using embeddings.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        k: { type: "integer", description: "Number of matches (default 5)" },
      },
      required: ["query"],
    },
    risk: "read",
    execute: async (args) => {
      const state = useAIStore.getState();
      const config = buildRuntimeProviderConfig(state.provider);
      const output = await safeInvoke<string>("agent_semantic_search_cmd", {
        query: String(args?.query ?? ""),
        k: Math.min(Math.max(Number(args?.k) || 5, 1), 25),
        config,
      });
      return okResult("Semantic search completed.", { output });
    },
  },
  {
    name: "read_resource",
    description:
      "Read a database resource (or workspace file) from disk. Supports line ranges and truncation.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        path: { type: "string" },
        startLine: { type: "integer", description: "1-based start line" },
        lineCount: { type: "integer", description: "Number of lines to return" },
        maxChars: { type: "integer", description: "Maximum characters to return (default 12000)" },
      },
    },
    risk: "read",
    execute: async (args) => {
      let resource: Resource | null = null;
      if (args?.resourceId || args?.path) {
        resource = await resolveResourceByIdOrPath({
          resourceId: args?.resourceId,
          path: args?.path,
        });
      }
      const path = resource?.path ?? args?.path;
      if (!path) return failResult("Provide resourceId or path.");
      const normalized = normalizeFsPath(String(path));
      if (!resource && !(await isWithinWorkspaceOrCollections(normalized)) && !(await isPathAllowedByCanonicalRoots(normalized))) {
        return failResult(
          `Path is outside the registered workspace and is not a database resource: ${normalized}`,
        );
      }
      const raw = await readTextFile(normalized);
      const lines = raw.split(/\r?\n/);
      const totalLines = lines.length;
      const startLine = Number.isFinite(Number(args?.startLine))
        ? Math.max(1, Math.trunc(Number(args.startLine)))
        : 1;
      const lineCount = Number.isFinite(Number(args?.lineCount))
        ? Math.max(1, Math.min(2000, Math.trunc(Number(args.lineCount))))
        : undefined;
      const endLine = lineCount
        ? Math.min(totalLines, startLine + lineCount - 1)
        : totalLines;
      const selected = lineCount ? lines.slice(startLine - 1, endLine) : lines;
      const maxChars = Math.min(Math.max(Number(args?.maxChars) || 12000, 500), 40000);
      const content = truncateText(selected.join("\n"), maxChars);
      return okResult(`Read ${path} (lines ${startLine}-${endLine} of ${totalLines}).`, {
        path: normalized,
        resourceId: resource?.id,
        totalLines,
        startLine,
        endLine,
        content,
      });
    },
  },
  {
    name: "list_app_commands",
    description:
      "Discover application/Tauri commands that can be invoked with invoke_app_command. Supports search and category filtering.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        readOnly: { type: "boolean" },
        limit: { type: "integer" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const query = String(args?.query ?? "").trim().toLowerCase();
      const category = String(args?.category ?? "").trim().toLowerCase();
      const limit = Math.min(Math.max(Number(args?.limit) || 150, 1), 400);
      const names = TAURI_COMMAND_NAMES.filter((name) => !AGENT_INTERNAL_COMMANDS.has(name));
      const matched = names.filter((name) => {
        if (category && commandCategory(name).toLowerCase() !== category) return false;
        if (typeof args?.readOnly === "boolean" && isReadOnlyCommand(name) !== args.readOnly) {
          return false;
        }
        if (query && !name.toLowerCase().includes(query)) return false;
        return true;
      });
      const commands = matched.slice(0, limit).map((name) => ({
        name,
        category: commandCategory(name),
        readOnly: isReadOnlyCommand(name),
      }));
      return okResult(`${matched.length} command(s) found.`, {
        total: matched.length,
        returned: commands.length,
        note: "Pass arguments in camelCase matching the Tauri command parameters. Mutating commands require user approval.",
        commands,
      });
    },
  },
  {
    name: "list_app_actions",
    description:
      "List registered frontend application actions (UI-level commands such as open resource/view/wizard, save, solution and preamble navigation) that can be invoked with invoke_app_action.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const query = String(args?.query ?? "").trim().toLowerCase();
      const actions = listAppCommands().filter((name) =>
        query ? name.toLowerCase().includes(query) : true,
      );
      return okResult(`${actions.length} app action(s) available.`, actions);
    },
  },
  {
    name: "invoke_app_action",
    description:
      "Invoke a registered frontend application action. Read/navigation actions (get, open, select, show) run directly; other actions require user approval. Use list_app_actions to discover names.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string" },
        args: { type: "object" },
        reason: { type: "string" },
      },
      required: ["action"],
    },
    risk: "mutate",
    execute: async (args) => {
      const action = String(args?.action ?? "").trim();
      if (!action || !listAppCommands().includes(action)) {
        return failResult(`Unknown app action '${action}'.`);
      }
      const actionArgs =
        args?.args && typeof args.args === "object" ? args.args : {};
      const navigateLike = isNavigationAppAction(action);
      if (!navigateLike) {
        const approved = await requestApproval({
          tool: "invoke_app_action",
          title: `Run action ${action}`,
          summary: String(args?.reason ?? `Run application action '${action}'.`),
          details: [
            { label: "Action", value: action },
            {
              label: "Arguments",
              value: redactSecrets(
                truncateText(JSON.stringify(actionArgs, null, 2), 4000),
              ),
            },
          ],
        });
        if (!approved) {
          return failResult("User rejected this action.", undefined, true);
        }
      }
      const result = await executeAppCommand(action, actionArgs);
      const summary =
        typeof result === "string"
          ? truncateText(result, 12000)
          : JSON.stringify(result ?? null);
      return okResult(`Action '${action}' completed.`, {
        result: summary === undefined ? null : truncateText(summary, 14000),
      });
    },
  },
  {
    name: "invoke_app_command",
    description:
      "Invoke any DataTeX Tauri application command with JSON args. Use list_app_commands to discover names. Read-only commands run directly; mutating commands require approval. Returns the command result or error.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Tauri command name, e.g. get_resource_cmd" },
        args: { type: "object", description: "Command arguments (camelCase)" },
        reason: { type: "string", description: "Short explanation shown to the user when approval is needed" },
      },
      required: ["command"],
    },
    risk: "mutate",
    execute: async (args) => {
      const command = String(args?.command ?? "").trim();
      if (!/^[a-zA-Z0-9_]+$/.test(command)) {
        return failResult("Invalid command name.");
      }
      if (AGENT_INTERNAL_COMMANDS.has(command)) {
        return failResult(`Command '${command}' is reserved for the agent runtime.`);
      }
      const commandArgs =
        args?.args && typeof args.args === "object" ? args.args : {};
      let serializedArgs = "{}";
      try {
        serializedArgs = JSON.stringify(commandArgs);
      } catch {
        return failResult("Arguments must be JSON-serializable.");
      }
      if (serializedArgs.length > 60_000) {
        return failResult(
          `Arguments are too large (${serializedArgs.length} chars, max 60000).`,
        );
      }
      const readOnly = isReadOnlyCommand(command);
      if (!readOnly) {
        const approved = await requestApproval({
          tool: "invoke_app_command",
          title: `Run ${command}`,
          summary:
            String(args?.reason ?? "") ||
            `Run application command '${command}'.`,
          details: [
            { label: "Command", value: command },
            {
              label: "Arguments",
              value: redactSecrets(
                truncateText(JSON.stringify(commandArgs, null, 2), 4000),
              ),
            },
          ],
        });
        if (!approved) {
          return failResult("User rejected this command.", undefined, true);
        }
      }
      const result = await safeInvoke(command, commandArgs);
      if (!readOnly) refreshAfterGenericCommand(command);
      const summary =
        typeof result === "string"
          ? truncateText(result, 12000)
          : JSON.stringify(result ?? null);
      return okResult(`Command '${command}' succeeded.`, {
        result: summary === undefined ? null : truncateText(summary, 14000),
      });
    },
  },
];
