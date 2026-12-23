import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Divider, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { composeDraft, CompositionReport, type Composition } from "./CompositionReport";
import { DraftOutput, type OutputHost } from "./DraftOutput";
import {
  applyDraftAction, createDocumentDraft, startDraft,
  type DocumentDraft, type DraftAction, type DraftHistory,
} from "./documentDraft";
import {
  copyDraft, draftSources, flattenDraft, listDrafts, loadDraft, readSnapshot,
  restoreDraft, saveDraft, type DraftSummary,
} from "./draftStorage";

type Props = OutputHost & {
  scope: string;
  items: InsertBasketItem[];
  resources: Resource[];
  onClose: () => void;
};

function inspectSources(scope: string, draft: DocumentDraft) {
  const ids = flattenDraft(draft.root).flatMap(node => node.resource ? [node.resource.id] : []);
  return draftSources(scope, [...new Set(ids)]);
}

export default function DraftsModal({ scope, items, resources, onClose, ...output }: Props) {
  const { t, i18n } = useTranslation();
  const [history, setHistory] = useState<DraftHistory>();
  const [recent, setRecent] = useState<DraftSummary[]>([]);
  const [versions, setVersions] = useState<DraftSummary[]>();
  const [plan, setPlan] = useState<Composition>();
  const [sources, setSources] = useState<Awaited<ReturnType<typeof draftSources>>>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const running = useRef(false);
  const draft = history?.current;
  const pending = draft?.savedAt === null;
  const expected = useRef<number | null>(null);
  const nodes = useMemo(() => draft ? flattenDraft(draft.root) : [], [draft]);
  const candidates = useMemo(() => resources.filter(r => /\.tex$/i.test(r.path))
    .map(r => ({ value: r.id, label: `${r.title || r.id} · ${r.path}` })), [resources]);
  const date = (time: number) => new Date(time).toLocaleString(i18n.language);
  const failure = (cause: unknown) => setError(String(cause));

  useEffect(() => {
    let active = true;
    listDrafts(scope).then(rows => { if (active) setRecent(rows); })
      .catch(cause => { if (active) failure(cause); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [scope]);

  async function run(task: () => Promise<void>) {
    if (running.current || busy) return;
    running.current = true;
    setBusy(true);
    setError("");
    try { await task(); }
    catch (cause) { failure(cause); }
    finally { running.current = false; setBusy(false); }
  }

  async function open(saved: DocumentDraft, previous?: DraftHistory) {
    setPlan(undefined);
    expected.current = saved.revision;
    setHistory(previous ? { ...previous, current: saved } : startDraft(saved));
    setVersions(undefined);
    if (!previous) setName("");
    setSources(undefined);
    setSources(await inspectSources(scope, saved));
  }

  // One discrete edit per transaction. Keep a failed edit in memory until
  // the user retries, saves a copy, or explicitly discards it.
  async function persist(next: DraftHistory) {
    setPlan(undefined);
    setHistory(next);
    const saved = await saveDraft(scope, next.current, expected.current);
    await open(saved, next);
  }
  function edit(action: DraftAction) {
    if (history && !pending) void run(() => persist(applyDraftAction(history, action)));
  }
  function create(fromBasket: boolean) {
    void run(async () => {
      expected.current = null;
      const fresh = createDocumentDraft(name.trim(), fromBasket ? { scope, items } : undefined);
      setName("");
      await persist(startDraft(fresh));
    });
  }
  function leave(close: boolean) {
    void run(async () => {
      if (pending && !await ask(t("creatorDrafts.discard"), { kind: "warning" })) {
        setError(error);
        return;
      }
      if (close) { onClose(); return; }
      const rows = await listDrafts(scope);
      setRecent(rows);
      setHistory(undefined);
      setVersions(undefined);
      setSources(undefined);
      setName("");
    });
  }
  const disabled = busy || pending;
  const copy = (title: string) => draft && run(async () => open(await copyDraft(scope, draft, title)));

  return <Modal opened onClose={() => leave(true)} size="lg" title={t("creatorDrafts.title")}
    closeButtonProps={{ "aria-label": t("common.close"), disabled: busy }}>
    <Stack gap="md">
      {error && <Alert color="red" role="alert">
        {error === "draft_conflict" ? t("creatorDrafts.conflict") :
          error === "draft_database_changed" ? t("creatorDrafts.changed") :
          <>{t(pending ? "creatorDrafts.unsaved" : "creatorDrafts.failed")} <Text size="xs" style={{ overflowWrap: "anywhere" }}>{error}</Text></>}
        {pending && history && error !== "draft_conflict" && <Button mt="xs" variant="default"
          disabled={busy} onClick={() => run(() => persist(history))}>{t("creatorDrafts.retry")}</Button>}
      </Alert>}
      {busy && <Text role="status" size="sm">{t("common.loading")}</Text>}
      {!draft || !history ? <>
        <TextInput data-autofocus label={t("creatorDrafts.name")} value={name} disabled={busy}
          onChange={event => setName(event.currentTarget.value)}/>
        <Group gap="xs">
          <Button disabled={busy || !name.trim() || !items.length} onClick={() => create(true)}>
            {t("creatorDrafts.fromBasket", { count: items.length })}
          </Button>
          <Button variant={items.length ? "default" : "filled"} disabled={busy || !name.trim()} onClick={() => create(false)}>
            {t("creatorDrafts.blank")}
          </Button>
        </Group>
        <Text size="sm" c="dimmed">{t("creatorDrafts.notice")}</Text>
        <Divider label={t("creatorDrafts.recent")} labelPosition="left"/>
        {!busy && !recent.length && !error && <Text size="sm">{t("creatorDrafts.empty")}</Text>}
        {recent.map(row => <Group key={row.id} justify="space-between">
          <div style={{ flex: "1 1 200px", overflowWrap: "anywhere" }}>
            <Text fw={500}>{row.title}</Text>
            <Text size="xs" c="dimmed">{date(row.savedAt)} · {t("creatorDrafts.version", { n: row.revision })}</Text>
          </div>
          <Button variant="light" disabled={busy} onClick={() => run(async () => open(await loadDraft(scope, row.id)))}>
            {t("creatorDrafts.open")}
          </Button>
        </Group>)}
      </> : <>
        <Group justify="space-between">
          <Button variant="default" disabled={busy} onClick={() => leave(false)}>{t("creatorDrafts.recent")}</Button>
          <Text size="sm" role="status">{draft.savedAt === null ? t("creatorDrafts.pending") :
            t("creatorDrafts.saved", { date: date(draft.savedAt), n: draft.revision })}</Text>
        </Group>
        <Text fw={600} size="lg" style={{ overflowWrap: "anywhere" }}>{draft.title}</Text>
        <Group gap="xs">
          <Button variant="default" disabled={disabled || !history.past.length} onClick={() => edit({ type: "undo" })}>
            {t("database.basket.undo")}
          </Button>
          <Button variant="default" disabled={disabled || !history.future.length} onClick={() => edit({ type: "redo" })}>
            {t("creatorDrafts.redo")}
          </Button>
          <Button variant="default" disabled={disabled} aria-expanded={!!versions}
            onClick={() => run(async () => setVersions(versions ? undefined : await listDrafts(scope, draft.id)))}>
            {t("creatorDrafts.history")}
          </Button>
          <Button variant="default" disabled={busy} onClick={() => copy(t("creatorDrafts.copyName", { title: draft.title }))}>
            {t("creatorDrafts.copy")}
          </Button>
        </Group>
        {versions && <Stack gap="xs">
          <Text size="sm">{t("creatorDrafts.restoreHint")}</Text>
          {versions.map(row => <Group key={row.revision} justify="space-between">
            <Text size="sm">{t("creatorDrafts.version", { n: row.revision })} · {date(row.savedAt)}</Text>
            <Button size="xs" variant="light" disabled={disabled || row.revision >= draft.revision}
              onClick={() => run(async () => open(await restoreDraft(scope, draft, row.revision)))}>
              {t("creatorDrafts.restore")}
            </Button>
          </Group>)}
        </Stack>}
        <Group align="end" gap="xs">
          <TextInput style={{ flex: "1 1 180px" }} label={t("creatorDrafts.newName")} value={name}
            disabled={busy} onChange={event => setName(event.currentTarget.value)}/>
          <Button disabled={busy || !name.trim()} onClick={() => copy(name.trim())}>{t("creatorDrafts.saveAs")}</Button>
        </Group>
        {nodes.length > 0 && <DraftOutput key={`${draft.id}:${draft.revision}`} {...output} scope={scope}
          draft={draft} disabled={disabled} run={run} showReport={setPlan} onClose={onClose}/>}
        <Divider label={t("creatorDrafts.contents")} labelPosition="left"/>
        <Group gap="xs">
          <Button variant="light" disabled={disabled || !items.length}
            onClick={() => edit({ type: "append", nodes: createDocumentDraft("", { scope, items }).root })}>
            {t("creatorDrafts.append", { count: items.length })}
          </Button>
          <Button variant="subtle" disabled={disabled} onClick={() => run(async () => {
            setPlan(undefined);
            setSources(await inspectSources(scope, draft));
          })}>
            {t("creatorDrafts.refresh")}
          </Button>
          <Button variant="default" disabled={disabled || !nodes.length} onClick={() => run(async () => {
            setPlan(undefined);
            const [result, available] = await Promise.all([composeDraft(scope, draft), inspectSources(scope, draft)]);
            setSources(available);
            setPlan(result);
          })}>{t("composition.check")}</Button>
        </Group>
        {plan && <CompositionReport plan={plan} nodes={nodes}/>}
        {!nodes.length && <Text size="sm">{t("creatorDrafts.noItems")}</Text>}
        {nodes.map(({ nodeId, title, resource, latex }, index) => {
          const found = resource && sources?.get(resource.id);
          return <Stack key={nodeId} gap={4} id={`draft-node-${nodeId}`} tabIndex={-1} style={{ scrollMarginTop: 72 }}>
            <Group justify="space-between" gap="xs">
              <Text style={{ flex: "1 1 180px", overflowWrap: "anywhere" }}>{index + 1}. {title}</Text>
              <Button size="xs" variant="subtle" color="red" disabled={disabled}
                onClick={() => edit({ type: "remove", nodeId })}>{t("database.basket.remove")}</Button>
            </Group>
            {resource && <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{found?.path ?? resource.path}</Text>}
            {found && !resource?.snapshotId && <Text size="xs">{t("creatorDrafts.noSnapshot")}</Text>}
            {resource && sources && !found && <Alert color="orange" title={t("creatorDrafts.missing")}
              styles={{ body: { minWidth: 0 } }}>
              <Stack gap="xs">
                <Select searchable label={t("creatorDrafts.link")} data={candidates} disabled={disabled}
                  nothingFoundMessage={t("common.noResults")} value={null} onChange={id => {
                    if (!id) return;
                    void run(async () => {
                      const source = (await draftSources(scope, [id])).get(id);
                      if (!source) throw Error(t("creatorDrafts.missing"));
                      await persist(applyDraftAction(history, { type: "relink", nodeId, resource: { ...source, database: scope } }));
                    });
                  }}/>
                {resource.snapshotId && latex === undefined && <Button variant="default" disabled={disabled}
                  styles={{ root: { height: "auto", minHeight: 36 }, label: { whiteSpace: "normal", paddingBlock: 8 } }}
                  onClick={() => run(async () => {
                    const text = await readSnapshot(scope, resource.snapshotId!);
                    await persist(applyDraftAction(history, { type: "useSnapshot", nodeId, latex: text }));
                  })}>{t("creatorDrafts.useSnapshot")}</Button>}
              </Stack>
            </Alert>}
            {!resource && latex !== undefined && <Text size="xs">{t("creatorDrafts.local")}</Text>}
          </Stack>;
        })}
      </>}
    </Stack>
  </Modal>;
}
