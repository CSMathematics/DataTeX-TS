import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { resolveDocument, type StudioContext, type StudioHost, type StudioSession } from "./studioDocument";

export function useStudioDocument(
  host: StudioHost | undefined, path: string | undefined, source: string | undefined,
  ids: Set<string>,
) {
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const [reloadId, reload] = useReducer(n => n + 1, 0);
  const sessions = host?.sessions;
  const session = useMemo<StudioSession>(() => {
    const saved = path && sessions?.get(path);
    if (saved) {
      for (const id of ids) saved.drafts[id] ??= { fields: new Map() };
      return saved;
    }
    return { drafts: Object.fromEntries(Array.from(ids, id => [id, { fields: new Map() }])) };
  }, [sessions, ids, path]);
  useEffect(() => {
    if (path) sessions?.set(path, session);
  }, [path, sessions, session]);
  const [result, setResult] = useState<{ key: object; context?: StudioContext; error?: string }>();
  const key = useMemo(() => ({ path, source, reloadId, engine: host?.engine,
    defaultEngine: host?.defaultEngine, defaultPreamble: host?.defaultPreamble }),
  [path, source, reloadId, host?.engine, host?.defaultEngine, host?.defaultPreamble]);
  useEffect(() => {
    if (!host || !path || source === undefined) return;
    let active = true;
    resolveDocument(host, path, source).then(
      context => { if (active) setResult({ key, context }); },
      error => { if (active) setResult({ key, error: String(error) }); },
    );
    return () => { active = false; };
  }, [key]);
  const include = useCallback((id: string, value: boolean, snippet?: string) => {
    const draft = session.drafts[id];
    if (!draft) return;
    draft.included = value;
    if (!value) {
      draft.snippetPending = false;
      draft.snippetError = undefined;
    }
    if (!value || snippet !== undefined) draft.snippet = snippet;
    refresh();
  }, [session]);
  const current = result?.key === key ? result : undefined;
  return { host, path, source, session, revision, refresh, reload, include,
    context: current?.context, error: current?.error };
}

export type StudioDocument = ReturnType<typeof useStudioDocument>;
