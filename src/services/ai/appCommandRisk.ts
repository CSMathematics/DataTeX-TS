export const AGENT_INTERNAL_COMMANDS = new Set([
  "start_agent_cmd",
  "stop_agent_cmd",
  "submit_agent_tool_result_cmd",
  "agent_semantic_search_cmd",
]);

const READ_ONLY_PREFIXES = [
  "get_",
  "list_",
  "parse_",
  "detect_",
  "scan_",
  "resolve_",
  "lookup_",
  "query_",
  "has_",
  "test_",
  "diff_",
  "search_",
  "find_",
  "analyze_",
  "export_",
  "watch_",
  "unwatch_",
  "lsp_",
  "pdfium_",
  "get_system_fonts",
  "fragment_preamble_cmd",
  "missing_latex_files_cmd",
];

const READ_ONLY_GIT_COMMANDS = new Set([
  "git_status_cmd",
  "git_log_cmd",
  "git_blame_cmd",
  "git_detect_repo_cmd",
  "git_list_branches_cmd",
  "git_list_remotes_cmd",
  "git_list_stashes_cmd",
  "git_list_tags_cmd",
  "git_read_gitignore_cmd",
  "git_file_diff_cmd",
  "git_file_at_commit_cmd",
  "git_get_blob_content_cmd",
  "git_get_conflict_files_cmd",
  "git_get_head_content_cmd",
  "git_get_last_commit_message_cmd",
  "git_get_side_by_side_diff_cmd",
  "git_get_structured_diff_cmd",
  "git_has_conflicts_cmd",
  "git_commit_details_cmd",
  "git_branch_at_commit_cmd",
  "git_show_file_at_commit_cmd",
]);

const EXPLICIT_WRITES = new Set([
  "export_bibliography_entries_cmd",
  "export_bibliography_entries_as_cmd",
  "build_index_cmd",
  "store_embeddings",
  "compile_tex",
  "compile_latex",
  "compile_resource_cmd",
  "test_compile_preamble_cmd",
  "run_texcount_command",
  "run_synctex_command",
]);

export function isReadOnlyCommand(command: string): boolean {
  if (command.startsWith("git_")) {
    return READ_ONLY_GIT_COMMANDS.has(command);
  }
  if (EXPLICIT_WRITES.has(command)) return false;
  return READ_ONLY_PREFIXES.some((prefix) => command.startsWith(prefix));
}

export function isNavigationAppAction(action: string): boolean {
  return (
    /(?:^|:)(?:get|open|select|show)-/.test(action) ||
    action.includes("workspace-")
  );
}

export function commandCategory(command: string): string {
  if (command.startsWith("git_")) return "git";
  if (command.startsWith("package_studio_")) return "package_studio";
  if (command.startsWith("bibliography_") || command.includes("bibliography")) {
    return "bibliography";
  }
  if (command.startsWith("lsp_")) return "lsp";
  if (command.startsWith("pdfium_")) return "pdf";
  const head = command.split("_")[0] ?? "";
  return head;
}
