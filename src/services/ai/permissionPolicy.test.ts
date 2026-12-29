import { describe, expect, it } from "vitest";
import {
  buildPermissionInstructions,
  isAutoApprovedEditTool,
  isPlanModeBlockedToolCall,
  normalizePermissionMode,
  shouldAutoApproveApproval,
} from "./permissionPolicy";

describe("permission policy", () => {
  it("normalizes unknown values to the safe ask default", () => {
    expect(normalizePermissionMode(undefined)).toBe("ask");
    expect(normalizePermissionMode("bogus")).toBe("ask");
    expect(normalizePermissionMode("plan")).toBe("plan");
    expect(normalizePermissionMode("auto-edit")).toBe("auto-edit");
    expect(normalizePermissionMode("full")).toBe("full");
  });

  it("auto-approves only workspace edits in auto-edit mode", () => {
    expect(isAutoApprovedEditTool("propose_file_change")).toBe(true);
    expect(isAutoApprovedEditTool("create_resource")).toBe(true);
    expect(isAutoApprovedEditTool("update_resource_metadata")).toBe(true);
    expect(isAutoApprovedEditTool("delete_resource")).toBe(false);
    expect(isAutoApprovedEditTool("invoke_app_command")).toBe(false);
    expect(isAutoApprovedEditTool("apply_package_change")).toBe(false);

    expect(shouldAutoApproveApproval("full", "delete_collection")).toBe(true);
    expect(shouldAutoApproveApproval("auto-edit", "propose_file_change")).toBe(
      true,
    );
    expect(shouldAutoApproveApproval("auto-edit", "delete_resource")).toBe(
      false,
    );
    expect(shouldAutoApproveApproval("ask", "propose_file_change")).toBe(false);
    expect(shouldAutoApproveApproval("plan", "propose_file_change")).toBe(
      false,
    );
  });

  it("allows read-only calls and blocks mutations in plan mode", () => {
    expect(
      isPlanModeBlockedToolCall(
        { name: "list_resources", risk: "read" },
        {},
      ),
    ).toBe(false);
    expect(
      isPlanModeBlockedToolCall({ name: "open_resource", risk: "navigate" }, {}),
    ).toBe(false);
    expect(
      isPlanModeBlockedToolCall(
        { name: "propose_file_change", risk: "mutate" },
        { path: "/tmp/a.tex" },
      ),
    ).toBe(true);
    expect(
      isPlanModeBlockedToolCall(
        { name: "delete_resource", risk: "mutate" },
        {},
      ),
    ).toBe(true);
  });

  it("handles read-only branches of app commands and actions in plan mode", () => {
    const commandTool = { name: "invoke_app_command", risk: "mutate" };
    expect(
      isPlanModeBlockedToolCall(commandTool, {
        command: "get_collections_cmd",
      }),
    ).toBe(false);
    expect(
      isPlanModeBlockedToolCall(commandTool, { command: "git_commit_cmd" }),
    ).toBe(true);

    const actionTool = { name: "invoke_app_action", risk: "mutate" };
    expect(
      isPlanModeBlockedToolCall(actionTool, { action: "ai:get-ui-state" }),
    ).toBe(false);
    expect(
      isPlanModeBlockedToolCall(actionTool, { action: "ai:update-value" }),
    ).toBe(true);
  });

  it("allows Stoicheia inspection but blocks source changes in plan mode", () => {
    const stoicheia = { name: "stoicheia_control", risk: "navigate" };
    expect(
      isPlanModeBlockedToolCall(stoicheia, { action: "get_state" }),
    ).toBe(false);
    expect(
      isPlanModeBlockedToolCall(stoicheia, { action: "set_source" }),
    ).toBe(true);
    expect(
      isPlanModeBlockedToolCall(stoicheia, { action: "save" }),
    ).toBe(true);
  });

  it("describes each permission mode in the system prompt", () => {
    expect(buildPermissionInstructions("plan")).toContain("Plan (read-only)");
    expect(buildPermissionInstructions("ask")).toContain("Approval policy");
    expect(buildPermissionInstructions("auto-edit")).toContain("Auto edits");
    expect(buildPermissionInstructions("full")).toContain("Full access");
  });
});
