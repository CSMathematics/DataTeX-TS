import { useAIStore } from "../../stores/aiStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useProjectStore } from "../../stores/projectStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { hasAppCommand, executeAppCommand } from "../appCommandRegistry";
import type { Agent } from "../agentService";
import {
  buildPermissionInstructions,
  normalizePermissionMode,
  type PermissionMode,
} from "./permissionPolicy";

const LEGACY_AGENT_IDS: Record<string, string> = {
  latex_expert: "builtin_latex_expert",
  preamble_expert: "builtin_preamble_expert",
  librarian: "builtin_librarian",
};

export function resolveActiveAgent(): Agent | null {
  const state = useAIStore.getState();
  const requested = state.activeAgentId;
  const resolvedId = requested ? LEGACY_AGENT_IDS[requested] ?? requested : null;
  const all = [...state.builtInAgents, ...state.agents];
  return (
    all.find((agent) => agent.id === resolvedId) ??
    all.find((agent) => agent.id === requested) ??
    state.builtInAgents[0] ??
    null
  );
}

export interface AgentPromptOptions {
  toolsEnabled?: boolean;
  permissionMode?: PermissionMode;
}

export async function buildAgentSystemPrompt(
  options: AgentPromptOptions = {},
): Promise<string> {
  const toolsEnabled = options.toolsEnabled !== false;
  const aiState = useAIStore.getState();
  const activeConversation = aiState.conversations.find(
    (conversation) => conversation.id === aiState.activeConversationId,
  );
  const permissionMode =
    options.permissionMode ??
    normalizePermissionMode(activeConversation?.permissionMode);
  const agent = resolveActiveAgent();
  const tabs = useTabsStore.getState();
  const activeTab = tabs.tabs.find((tab) => tab.id === tabs.activeTabId);
  const database = useDatabaseStore.getState();
  const project = useProjectStore.getState();
  let uiState: unknown = null;
  if (hasAppCommand("ai:get-ui-state")) {
    uiState = await executeAppCommand("ai:get-ui-state").catch(() => null);
  }

  const context = {
    activeView: (uiState as { activeView?: string } | null)?.activeView ?? null,
    activeTab: activeTab
      ? {
          id: activeTab.id,
          title: activeTab.title,
          type: activeTab.type,
          isDirty: Boolean(activeTab.isDirty || activeTab.metadataDirty),
        }
      : null,
    openTabs: tabs.tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      type: tab.type,
      isDirty: Boolean(tab.isDirty || tab.metadataDirty),
    })),
    collections: database.collections.map((collection) => ({
      name: collection.name,
      path: collection.path,
    })),
    loadedCollections: database.loadedCollections,
    activeCollection: database.activeCollection,
    activeResourceId: database.activeResourceId,
    projectRoots: project.projectRoots,
  };

  const toolInstructions = toolsEnabled
    ? `RUNTIME TOOL INSTRUCTIONS (authoritative):
- Use the native tools provided with this request. Some legacy prompt text may mention list_files, read_file or write_file; those are not available. Use find_resource, list_resources, read_resource, propose_file_change, create_resource and the other native tools instead.
${buildPermissionInstructions(permissionMode)}
- Never claim that a change happened unless the tool result confirms ok=true. If a tool result says rejected, cancelled, blocked or error, tell the user clearly and do not silently retry.
- Use get_workspace_context / get_active_document / read_resource to inspect current state before acting. Never invent resource ids, collection names or file contents.
- Wizard policy: open_wizard opens a pre-filled wizard and returns immediately; the wizard is user-driven and the user presses Insert. Do not claim code was inserted unless the user does it or another confirmed tool did.
- Application commands: use list_app_commands to discover any Tauri command and invoke_app_command to run it with camelCase args. Mutating commands are approval-gated unless the permission mode allows them.
- Git and all other application commands are available through these tools; destructive commands still require approval unless the permission mode is Full access.
- Prefer concise replies in the user's language and summarize completed or rejected actions.`
    : `TOOLS DISABLED FOR THIS PROVIDER:
- The selected provider/model does not support tool calling. Answer directly from the conversation and workspace snapshot.
- Do not attempt to call tools or claim that you changed files, database records or application state.`;

  return `${agent?.systemPrompt?.trim() || "You are a helpful AI assistant inside DataTeX, a LaTeX editor and database application."}

${toolInstructions}

CURRENT WORKSPACE SNAPSHOT:
${JSON.stringify(context, null, 2)}`;
}
