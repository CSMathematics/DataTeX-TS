import { isNavigationAppAction, isReadOnlyCommand } from "./appCommandRisk";

export type PermissionMode = "plan" | "ask" | "auto-edit" | "full";

export const PERMISSION_MODES: readonly PermissionMode[] = [
  "plan",
  "ask",
  "auto-edit",
  "full",
];

export const DEFAULT_PERMISSION_MODE: PermissionMode = "ask";

export function normalizePermissionMode(value: unknown): PermissionMode {
  return typeof value === "string" &&
    (PERMISSION_MODES as readonly string[]).includes(value)
    ? (value as PermissionMode)
    : DEFAULT_PERMISSION_MODE;
}

/**
 * Tool calls that only edit workspace content/metadata. These run without
 * approval in "auto-edit" mode. Structural, destructive, bibliography,
 * settings, package, git and generic app-command actions still ask.
 */
export const AUTO_APPROVED_EDIT_TOOLS: ReadonlySet<string> = new Set([
  "propose_file_change",
  "insert_editor_snippet",
  "save_document",
  "create_resource",
  "create_folder",
  "update_resource_metadata",
  "set_resource_tags",
  "assign_resource_preamble",
  "update_resource_kind",
  "link_resources",
]);

export function isAutoApprovedEditTool(tool: string): boolean {
  return AUTO_APPROVED_EDIT_TOOLS.has(tool);
}

export function shouldAutoApproveApproval(
  mode: PermissionMode,
  tool: string,
): boolean {
  if (mode === "full") return true;
  if (mode === "auto-edit") return isAutoApprovedEditTool(tool);
  return false;
}

// Stoicheia actions that only inspect or change view state (not the document).
const PLAN_ALLOWED_STOICHEIA_ACTIONS: ReadonlySet<string> = new Set([
  "get_state",
  "get_source",
  "set_tool",
  "set_zoom",
  "set_snap_to_grid",
  "set_preview_mode",
  "set_setting",
  "fit_view",
]);

export interface PlanModeToolLike {
  name: string;
  risk: string;
}

/**
 * Whether a tool call must be blocked before execution while in Plan mode.
 * Read/navigation tools are allowed, plus the read-only branches of the
 * generic app command/action tools and view-only Stoicheia actions.
 */
export function isPlanModeBlockedToolCall(
  tool: PlanModeToolLike,
  args: Record<string, unknown>,
): boolean {
  if (tool.name === "invoke_app_command") {
    const command = String(args?.command ?? "").trim();
    return !isReadOnlyCommand(command);
  }
  if (tool.name === "invoke_app_action") {
    const action = String(args?.action ?? "").trim();
    return !isNavigationAppAction(action);
  }
  if (tool.name === "stoicheia_control") {
    const action = String(args?.action ?? "");
    return !PLAN_ALLOWED_STOICHEIA_ACTIONS.has(action);
  }
  return tool.risk !== "read" && tool.risk !== "navigate";
}

export function planModeBlockedMessage(toolName: string): string {
  return `Blocked by Plan mode: the application is read-only, so '${toolName}' was not executed. Present a plan to the user and ask them to switch the permission mode before making changes.`;
}

export function buildPermissionInstructions(mode: PermissionMode): string {
  switch (mode) {
    case "plan":
      return `PERMISSION MODE: Plan (read-only).
- You may use read-only and navigation tools to inspect the workspace.
- Every state-changing action is blocked by the application; do not try to work around it.
- Investigate thoroughly, then reply with a concrete, step-by-step plan of the changes you would make. Do not claim anything was changed. Ask the user to switch the permission mode (for example to Ask or Auto edits) before executing.`;
    case "auto-edit":
      return `PERMISSION MODE: Auto edits.
- Read-only, navigation, workspace file edits and resource metadata edits run automatically.
- Other state-changing actions (deletes, moves/renames, collection changes, bibliography mutations, package changes, settings, compilation, git and app commands) still require explicit user approval. Your tool call will wait until the user approves or rejects; the tool result tells you what happened.
- Never claim a change happened unless the tool result confirms ok=true.`;
    case "full":
      return `PERMISSION MODE: Full access.
- All tool calls run automatically without user approval.
- Still be careful with destructive or irreversible actions: only make changes the user asked for and report clearly what you did.`;
    case "ask":
    default:
      return `PERMISSION MODE: Ask.
- Approval policy: read-only and navigation tools run automatically. Every state-changing action (file edit/create, database mutation, metadata/tag/preamble change, bibliography mutation, package plan apply, save, compile, git mutation, or mutating app command) requires explicit user approval. Your tool call will wait until the user approves or rejects; the tool result tells you what happened.`;
  }
}
