import type { PermissionMode } from "./permissionPolicy";

export interface AgentToolExecutionContext {
  conversationId?: string;
  permissionMode: PermissionMode;
}

let activeContext: AgentToolExecutionContext | null = null;

export function getActiveToolExecutionContext(): AgentToolExecutionContext | null {
  return activeContext;
}

export async function withToolExecutionContext<T>(
  context: AgentToolExecutionContext,
  task: () => Promise<T>,
): Promise<T> {
  const previous = activeContext;
  activeContext = context;
  try {
    return await task();
  } finally {
    activeContext = previous;
  }
}
