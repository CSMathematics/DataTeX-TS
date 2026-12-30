import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Alert, Button, Divider, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { ExerciseSummary } from "../../components/metadata/ExerciseSummary";
import type { Resource } from "../../stores/databaseStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { composeDraft, CompositionReport, type Composition } from "./CompositionReport";
import { DraftOutput, type OutputHost, type OutputMode } from "./DraftOutput";
import type { LastPdf } from "./DraftPreview";
import type { DraftGuard } from "./DraftHost";
import type { ExamEdition } from "./examOutputs";
import { CreatorWorkspace, type WorkspaceEditor } from "./CreatorWorkspace";
import { TemplatePicker } from "./DocumentSettingsDialog";
import { AssessmentSummary, ProfilePicker } from "./AssessmentFields";
import { assessmentForm, changeProfile, presetAssessment, readAssessment } from "./assessment";
import type { Preset } from "./documentSettings";
import { isImage } from "./NodeEditor";
import { answerReviews } from "./answers";
import { hintReviews } from "./hints";
import { mistakeReviews } from "./mistakes";
import styles from "./CreatorWorkspace.module.css";
import {
  applyDraftAction, createDocumentDraft, startDraft,
  type DocumentDraft, type DocumentNode, type DraftAction, type DraftHistory,
} from "./documentDraft";
import {
  copyDraft, draftSources, flattenDraft, listDrafts, loadDraft, readSnapshot,
  restoreDraft, saveDraft, type DraftSummary,
} from "./draftStorage";

type Props = OutputHost & {
  scope: string;
  items: InsertBasketItem[];
  resources: Resource[];
  workspace?: boolean;
  selection?: InsertBasketItem[];
  onExpand?: () => void;
  guard?: RefObject<DraftGuard>;
  changed?: boolean;
  onClose: () => void;
};

function inspectSources(scope: string, draft: DocumentDraft) {
  const nodes = flattenDraft(draft.root);
  const ids = nodes.flatMap(node => node.resource ? [node.resource.id] : []);
  return Promise.all([draftSources(scope, [...new Set(ids)]),
    nodes.some(n => n.answers?.methods.length) ? answerReviews(scope, draft) : [],
    nodes.some(n => n.hints?.groups.length) ? hintReviews(scope, draft) : [],
    nodes.some(n => n.mistakes) ? mistakeReviews(scope, draft) : []]);
}

// The session survives switching from the quick dialog to the full workspace.
function useDraftSession({ scope, resources, onClose, workspace, guard, changed = false }: Props) {
  const { t, i18n } = useTranslation();
  const [history, setHistory] = useState<DraftHistory>();
  const [recent, setRecent] = useState<DraftSummary[]>([]);
  const [versions, setVersions] = useState<DraftSummary[]>();
  const [plan, setPlan] = useState<Composition>();
  const [lastPdf, setLastPdf] = useState<LastPdf>();
  const [sources, setSources] = useState<Awaited<ReturnType<typeof draftSources>>>();
  const [reviews, setReviews] = useState<string[]>([]);
  const [questionReviews, setQuestionReviews] = useState<string[]>([]);
  const [staleMistakes, setStaleMistakes] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const running = useRef(false);
  const draft = history?.current;
  const pending = draft?.savedAt === null;
  const [editor, setEditor] = useState<WorkspaceEditor>();
  const [preset, setPreset] = useState<Preset>();
  const [outputMode, setOutputMode] = useState<OutputMode>();
  const [edition, setEdition] = useState<ExamEdition>();
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (workspace && !busy && !draft) titleInput.current?.focus();
  }, [workspace, busy, draft]);
  useLayoutEffect(() => {
    if (!guard) return;
    guard.current = busy ? "busy" : pending || editor ? "pending" : null;
    return () => { guard.current = null; };
  }, [guard, busy, pending, editor]);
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
    if (!previous) {
      setLastPdf(undefined);
      setName("");
      setOutputMode(undefined);
      setEdition(undefined);
      setPreset(undefined);
      setSources(undefined);
    }
    const [available, stale, hintStale, mistakeStale] = await inspectSources(scope, saved);
    setSources(available);
    setReviews(stale);
    setQuestionReviews(hintStale);
    setStaleMistakes(mistakeStale);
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
    if (!history || disabled || running.current) return;
    const next = applyDraftAction(history, action);
    if (next === history) return history.current;
    void run(() => persist(next));
    return next.current;
  }
  function fromBasket(rows: InsertBasketItem[]) {
    // Stored baskets only carry IDs and paths. Capture the suggested type once.
    const profiles = new Map(resources.map(r => [r.id, r.metadata]));
    return { scope, items: rows.map(row => ({ ...row, metadata: profiles.get(row.id) })) };
  }
  function create(initial?: InsertBasketItem[]) {
    void run(async () => {
      expected.current = null;
      const fresh = createDocumentDraft(name.trim(), initial && fromBasket(initial));
      setName("");
      setPreset(undefined);
      await persist(startDraft(preset ? { ...fresh, type: preset.layout, template: preset.layout,
        settings: preset.settings, engine: preset.engine, assessment: preset.assessment } : fresh));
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
      setOutputMode(undefined);
      setEdition(undefined);
      setVersions(undefined);
      setSources(undefined);
      setName("");
    });
  }
  const disabled = busy || pending || changed;
  const copy = (title: string) => draft && run(async () => open(await copyDraft(scope, draft, title)));
  const append = (rows: InsertBasketItem[], parentId?: string) => {
    const root = edit({ type: "append", parentId, nodes: createDocumentDraft("", fromBasket(rows)).root })?.root;
    const group = root && parentId ? flattenDraft(root).find(n => n.nodeId === parentId)?.children : root;
    return group?.[group.length - 1]?.nodeId;
  };
  function check(compose: boolean) {
    if (!draft) return;
    void run(async () => {
      setPlan(undefined);
      const [result, [available, stale, hintStale, mistakeStale]] = await Promise.all([
        compose ? composeDraft(scope, draft) : undefined, inspectSources(scope, draft),
      ]);
      setSources(available);
      setReviews(stale);
      setQuestionReviews(hintStale);
      setStaleMistakes(mistakeStale);
      setPlan(result);
    });
  }
  function relink(nodeId: string, id: string) {
    if (!history) return;
    void run(async () => {
      const source = (await draftSources(scope, [id])).get(id);
      if (!source) throw Error(t("creatorDrafts.missing"));
      await persist(applyDraftAction(history, { type: "relink", nodeId,
        resource: { id: source.id, path: source.path, kind: source.kind, database: scope } }));
    });
  }
  function recover(nodeId: string, snapshotId: string) {
    if (!history) return;
    void run(async () => {
      const latex = await readSnapshot(scope, snapshotId);
      await persist(applyDraftAction(history, { type: "useSnapshot", nodeId, latex }));
    });
  }
  return {
    lastPdf, setLastPdf,
    titleInput, history, draft, pending, busy, disabled, recent, versions, setVersions, sources, candidates,
    name, setName, error, plan, setPlan, nodes, date, run, persist, open, create, leave, copy, edit, append,
    check, relink, recover, editor, setEditor, preset, setPreset, outputMode, setOutputMode, edition, setEdition, reviews, questionReviews, staleMistakes,
  };
}

export default function DraftsModal(props: Props) {
  const { t, i18n } = useTranslation();
  const { scope, items, resources, onClose, workspace, selection, onExpand, changed = false,
    collections, targetTitle, captureTarget, onCreated, onRegistered } = props;
  const {
    lastPdf, setLastPdf,
    titleInput, history, draft, pending, busy, disabled, recent, versions, setVersions, sources, candidates,
    name, setName, error, plan, setPlan, nodes, date, run, persist, open, create, leave, copy, edit, append,
    check, relink, recover, editor, setEditor, preset, setPreset, outputMode, setOutputMode, edition, setEdition, reviews, questionReviews, staleMistakes,
  } = useDraftSession(props);

  const alert = changed ? <Alert color="red" role="alert">{t("creatorDrafts.changed")}</Alert> :
      error && <Alert color="red" role="alert">
        {error === "draft_conflict" ? t("creatorDrafts.conflict") :
          error === "draft_database_changed" ? t("creatorDrafts.changed") :
          <>{t(pending ? "creatorDrafts.unsaved" : "creatorDrafts.failed")} <Text size="xs" style={{ overflowWrap: "anywhere" }}>{error}</Text></>}
        {pending && history && error !== "draft_conflict" && <Button mt="xs" variant="default"
          disabled={busy} onClick={() => run(() => persist(history))}>{t("creatorDrafts.retry")}</Button>}
      </Alert>;
  const close = () => leave(true);
  const home = !draft || !history ? <>
        <TextInput ref={titleInput} data-autofocus label={t("creatorDrafts.name")} value={name} disabled={busy}
          onChange={event => setName(event.currentTarget.value)}/>
        {workspace && <TemplatePicker scope={scope} value={preset} onChange={setPreset} disabled={disabled}/>}
        {workspace && preset?.layout === "exam" && <>
          <ProfilePicker kind={preset.assessment?.profile?.kind} disabled={disabled} onChange={kind => {
            const greek = i18n.language.startsWith("el");
            setPreset({ ...preset, assessment: preset.assessment
              ? readAssessment(changeProfile(assessmentForm(preset.assessment, greek), kind, greek))
              : presetAssessment(kind, greek) });
          }}/>
          {preset.assessment && <AssessmentSummary assessment={preset.assessment}/>}
          <Text size="xs" c="dimmed">{t("assessment.presetHelp")}</Text>
        </>}
        <Group gap="xs">
          <Button disabled={disabled || !name.trim() || !(selection ?? items).length} onClick={() => create(selection ?? items)}>
            {t(selection ? "creator.fromSelection" : "creatorDrafts.fromBasket", { count: (selection ?? items).length })}
          </Button>
          <Button variant={selection || items.length ? "default" : "filled"} disabled={disabled || !name.trim()} onClick={() => create()}>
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
          <Button variant="light" disabled={disabled} onClick={() => run(async () => open(await loadDraft(scope, row.id)))}>
            {t("creatorDrafts.open")}
          </Button>
        </Group>)}
      </> : null;
  const status = draft && <Text size="xs" role="status">{draft.savedAt === null ? t("creatorDrafts.pending") :
    t("creatorDrafts.saved", { date: date(draft.savedAt), n: draft.revision })}</Text>;
  const manage = draft && <>
        <Group gap="xs">
          <Button variant="default" disabled={disabled} aria-expanded={!!versions}
            onClick={() => run(async () => setVersions(versions ? undefined : await listDrafts(scope, draft.id)))}>
            {t("creatorDrafts.history")}
          </Button>
          <Button variant="default" disabled={busy || changed} onClick={() => copy(t("creatorDrafts.copyName", { title: draft.title }))}>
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
          <Button disabled={busy || changed || !name.trim()} onClick={() => copy(name.trim())}>{t("creatorDrafts.saveAs")}</Button>
        </Group>
      </>;
  const mode = outputMode ?? (captureTarget ? "insert" : "single");
  const currentEdition = draft?.type === "exam" ? edition : undefined;
  function changeMode(value: OutputMode) {
    if (value !== mode && lastPdf?.previewId) setLastPdf({ ...lastPdf, stale: true });
    setOutputMode(value);
  }
  function changeEdition(value: ExamEdition) {
    if ((value ?? "student") !== (edition ?? "student") && lastPdf?.previewId) {
      setLastPdf({ ...lastPdf, stale: true });
    }
    setEdition(value);
  }
  const destination = draft && nodes.length > 0 && <DraftOutput key={`${draft.id}:${draft.revision}`} scope={scope}
    mode={mode} onMode={changeMode} onPdf={setLastPdf}
    edition={currentEdition} onEdition={changeEdition}
    collections={collections} targetTitle={targetTitle} captureTarget={captureTarget} onCreated={onCreated} onRegistered={onRegistered}
    draft={draft} disabled={disabled} run={run} showReport={setPlan} onClose={onClose}/>;
  const basket = <Button variant="light" size="xs" disabled={disabled || !items.length} onClick={() => append(items)}>
    {t("creatorDrafts.append", { count: items.length })}
  </Button>;
  const checks = <>
    <Button variant="subtle" disabled={disabled} onClick={() => check(false)}>{t("creatorDrafts.refresh")}</Button>
    <Button variant="default" disabled={disabled || !nodes.length} onClick={() => check(true)}>{t("composition.check")}</Button>
  </>;
  function sourceInfo({ nodeId, resource, latex, kind }: DocumentNode) {
    if (!resource) return latex !== undefined && <Text size="xs">{t("creatorDrafts.local")}</Text>;
    const found = sources?.get(resource.id);
    const snapshot = resource.snapshotId;
    return <>
      <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{found?.path ?? resource.path}</Text>
      {found?.metadata && <ExerciseSummary metadata={found.metadata}/>}
      {found && !snapshot && <Text size="xs">{t("creatorDrafts.noSnapshot")}</Text>}
      {sources && !found && <Alert color="orange" title={t("creatorDrafts.missing")} styles={{ body: { minWidth: 0 } }}>
        <Stack gap="xs">
          <Select searchable label={t("creatorDrafts.link")} data={kind === "figure" && isImage(resource.path)
            ? resources.filter(r => isImage(r.path)).map(r => ({ value: r.id, label: r.path })) : candidates} disabled={disabled}
            nothingFoundMessage={t("common.noResults")} value={null} onChange={id => id && relink(nodeId, id)}/>
          {snapshot && latex === undefined && <Button variant="default" disabled={disabled}
            styles={{ root: { height: "auto", minHeight: 36 }, label: { whiteSpace: "normal", paddingBlock: 8 } }}
            onClick={() => recover(nodeId, snapshot)}>{t("creatorDrafts.useSnapshot")}</Button>}
        </Stack>
      </Alert>}
    </>;
  }
  if (workspace) return <main className={styles.workspace} aria-label="Document Creator">
    {draft && history ? <CreatorWorkspace key={draft.id} scope={scope} editor={editor} setEditor={setEditor}
      mode={mode} onMode={changeMode} edition={currentEdition} onEdition={changeEdition} captureTarget={captureTarget} targetTitle={targetTitle}
      lastPdf={lastPdf} setLastPdf={setLastPdf} showReport={setPlan}
      history={history} nodes={nodes} resources={resources} staleMistakes={staleMistakes}
      sources={sources} reviews={reviews} questionReviews={questionReviews} sourceInfo={sourceInfo} edit={edit} append={append} disabled={disabled} busy={busy}
      status={status} alert={alert} basket={basket} basketItems={items} manage={manage} checks={checks} plan={plan}
      onCheck={() => check(true)} onHistory={() => run(async () => setVersions(await listDrafts(scope, draft.id)))}
      destination={destination} onClose={close} onRecent={() => leave(false)} changed={changed}/>
      : <div className={styles.home}><Stack gap="md">
        <Group justify="space-between">
          <Text fw={600} size="lg">{t("creatorDrafts.title")}</Text>
          <Button variant="default" disabled={busy} onClick={close}>{t("common.close")}</Button>
        </Group>
        {alert}
        {busy && <Text role="status">{t("common.loading")}</Text>}
        {home}
      </Stack></div>}
  </main>;

  return <Modal opened onClose={close} size="lg" title={t("creatorDrafts.title")}
    closeButtonProps={{ "aria-label": t("common.close"), disabled: busy }}>
    <Stack gap="md">
      {alert}
      {busy && <Text role="status" size="sm">{t("common.loading")}</Text>}
      {!draft || !history ? home : <>
        <Group justify="space-between">
          <Button variant="default" disabled={busy || changed} onClick={() => leave(false)}>{t("creatorDrafts.recent")}</Button>
          {status}
        </Group>
        <Text fw={600} size="lg" style={{ overflowWrap: "anywhere" }}>{draft.title}</Text>
        <Group gap="xs">
          {onExpand && <Button disabled={busy || changed} onClick={onExpand}>Document Creator</Button>}
          <Button variant="default" disabled={disabled || !history.past.length} onClick={() => edit({ type: "undo" })}>
            {t("database.basket.undo")}
          </Button>
          <Button variant="default" disabled={disabled || !history.future.length} onClick={() => edit({ type: "redo" })}>
            {t("creatorDrafts.redo")}
          </Button>
        </Group>
        {manage}
        {destination}
        <Divider label={t("creatorDrafts.contents")} labelPosition="left"/>
        <Group gap="xs">{basket}{checks}</Group>
        {plan && <CompositionReport plan={plan} nodes={nodes}/>}
        {!nodes.length && <Text size="sm">{t("creatorDrafts.noItems")}</Text>}
        {nodes.map((node, index) => <Stack key={node.nodeId} gap={4} id={`draft-node-${node.nodeId}`} tabIndex={-1} style={{ scrollMarginTop: 72 }}>
          <Group justify="space-between" gap="xs">
            <Text style={{ flex: "1 1 180px", overflowWrap: "anywhere" }}>{index + 1}. {node.title}</Text>
            <Button size="xs" variant="subtle" color="red" disabled={disabled}
              onClick={() => edit({ type: "remove", nodeId: node.nodeId })}>{t("database.basket.remove")}</Button>
          </Group>
          {reviews.includes(node.nodeId) && <Text size="sm">{t("answers.review")}</Text>}
          {staleMistakes.includes(node.nodeId) && <Text size="sm">{t("mistakes.reviewShort")}</Text>}
          {sourceInfo(node)}
        </Stack>)}
      </>}
    </Stack>
  </Modal>;
}
