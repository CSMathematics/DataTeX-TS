import { create } from "zustand";

export interface ToolApprovalDetail {
  label: string;
  value: string;
}

export interface ToolApprovalDiff {
  path: string;
  before: string;
  after: string;
  isNew?: boolean;
}

export interface ToolApprovalRequest {
  tool: string;
  title: string;
  summary: string;
  details?: ToolApprovalDetail[];
  diff?: ToolApprovalDiff;
  conversationId?: string;
}

export interface PendingToolApproval {
  id: string;
  tool: string;
  title: string;
  summary: string;
  details?: ToolApprovalDetail[];
  diff?: ToolApprovalDiff;
  conversationId?: string;
  createdAt: number;
}

export interface ResolvedToolApproval {
  id: string;
  tool: string;
  title: string;
  conversationId?: string;
  createdAt: number;
  resolvedAt: number;
  status: "approved" | "rejected";
}

export type ConversationApprovalEntry =
  | { kind: "pending"; approval: PendingToolApproval }
  | { kind: "resolved"; approval: ResolvedToolApproval };

export const DEFAULT_APPROVAL_SCOPE = "__default__";

export function approvalScopeKey(conversationId?: string | null): string {
  return conversationId && conversationId.trim()
    ? conversationId
    : DEFAULT_APPROVAL_SCOPE;
}

type PendingByConversation = Record<string, PendingToolApproval[]>;
type ResolvedByConversation = Record<string, ResolvedToolApproval[]>;

interface ApprovalState {
  /** First pending approval across all conversations (convenience/compat). */
  pending: PendingToolApproval | null;
  pendingByConversation: PendingByConversation;
  resolvedByConversation: ResolvedByConversation;
  requestApproval: (request: ToolApprovalRequest) => Promise<boolean>;
  /** Resolve a specific request, or the first pending one when omitted. */
  approve: (id?: string) => void;
  reject: (id?: string) => void;
  cancelAll: (conversationId?: string) => void;
  clearResolved: (conversationId?: string) => void;
}

const resolvers = new Map<string, (approved: boolean) => void>();
let approvalSequence = 0;

function nextApprovalId(): string {
  approvalSequence += 1;
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${approvalSequence}`;
  return `approval-${random}`;
}

function firstPending(map: PendingByConversation): PendingToolApproval | null {
  let first: PendingToolApproval | null = null;
  for (const list of Object.values(map)) {
    for (const item of list) {
      if (!first || item.createdAt < first.createdAt) first = item;
    }
  }
  return first;
}

function findPendingById(
  map: PendingByConversation,
  id: string,
): { approval: PendingToolApproval; scope: string } | null {
  for (const [scope, list] of Object.entries(map)) {
    const approval = list.find((entry) => entry.id === id);
    if (approval) return { approval, scope };
  }
  return null;
}

export function collectConversationApprovals(
  pendingByConversation: PendingByConversation,
  resolvedByConversation: ResolvedByConversation,
  conversationId?: string | null,
): ConversationApprovalEntry[] {
  const scopes = conversationId
    ? [conversationId, DEFAULT_APPROVAL_SCOPE]
    : [DEFAULT_APPROVAL_SCOPE];
  const seen = new Set<string>();
  const entries: ConversationApprovalEntry[] = [];
  for (const scope of scopes) {
    for (const approval of pendingByConversation[scope] ?? []) {
      if (seen.has(approval.id)) continue;
      seen.add(approval.id);
      entries.push({ kind: "pending", approval });
    }
    for (const approval of resolvedByConversation[scope] ?? []) {
      if (seen.has(approval.id)) continue;
      seen.add(approval.id);
      entries.push({ kind: "resolved", approval });
    }
  }
  return entries.sort(
    (a, b) => a.approval.createdAt - b.approval.createdAt,
  );
}

export const useAIApprovalStore = create<ApprovalState>((set, get) => {
  const finishApproval = (id: string, approved: boolean): void => {
    const state = get();
    const found = findPendingById(state.pendingByConversation, id);
    if (!found) return;

    const nextPending: PendingByConversation = {};
    for (const [scope, list] of Object.entries(state.pendingByConversation)) {
      const remaining = list.filter((entry) => entry.id !== id);
      if (remaining.length > 0) nextPending[scope] = remaining;
    }

    const resolved: ResolvedToolApproval = {
      id: found.approval.id,
      tool: found.approval.tool,
      title: found.approval.title,
      conversationId: found.approval.conversationId,
      createdAt: found.approval.createdAt,
      resolvedAt: Date.now(),
      status: approved ? "approved" : "rejected",
    };

    const resolver = resolvers.get(id);
    resolvers.delete(id);

    set({
      pendingByConversation: nextPending,
      pending: firstPending(nextPending),
      resolvedByConversation: {
        ...state.resolvedByConversation,
        [found.scope]: [
          ...(state.resolvedByConversation[found.scope] ?? []),
          resolved,
        ],
      },
    });
    resolver?.(approved);
  };

  return {
    pending: null,
    pendingByConversation: {},
    resolvedByConversation: {},
    requestApproval: (input) =>
      new Promise<boolean>((resolve) => {
        const request: PendingToolApproval = {
          ...input,
          id: nextApprovalId(),
          createdAt: Date.now(),
        };
        resolvers.set(request.id, resolve);
        const scope = approvalScopeKey(request.conversationId);
        set((state) => {
          const nextPending: PendingByConversation = {
            ...state.pendingByConversation,
            [scope]: [...(state.pendingByConversation[scope] ?? []), request],
          };
          return {
            pendingByConversation: nextPending,
            pending: firstPending(nextPending),
          };
        });
      }),
    approve: (id) => {
      const targetId = id ?? get().pending?.id;
      if (!targetId) return;
      finishApproval(targetId, true);
    },
    reject: (id) => {
      const targetId = id ?? get().pending?.id;
      if (!targetId) return;
      finishApproval(targetId, false);
    },
    cancelAll: (conversationId) => {
      const state = get();
      const scopes = conversationId
        ? [approvalScopeKey(conversationId)]
        : Object.keys(state.pendingByConversation);

      for (const scope of scopes) {
        for (const entry of state.pendingByConversation[scope] ?? []) {
          const resolver = resolvers.get(entry.id);
          resolvers.delete(entry.id);
          resolver?.(false);
        }
      }

      if (conversationId) {
        const scope = approvalScopeKey(conversationId);
        const nextPending = { ...state.pendingByConversation };
        delete nextPending[scope];
        const nextResolved = { ...state.resolvedByConversation };
        delete nextResolved[scope];
        set({
          pendingByConversation: nextPending,
          pending: firstPending(nextPending),
          resolvedByConversation: nextResolved,
        });
        return;
      }

      resolvers.clear();
      set({
        pending: null,
        pendingByConversation: {},
        resolvedByConversation: {},
      });
    },
    clearResolved: (conversationId) => {
      if (!conversationId) {
        set({ resolvedByConversation: {} });
        return;
      }
      const scope = approvalScopeKey(conversationId);
      set((state) => {
        if (!state.resolvedByConversation[scope]) return {};
        const nextResolved = { ...state.resolvedByConversation };
        delete nextResolved[scope];
        return { resolvedByConversation: nextResolved };
      });
    },
  };
});
