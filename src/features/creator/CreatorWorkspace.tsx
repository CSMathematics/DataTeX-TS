import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActionIcon, Button, Checkbox, Group, Modal, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconArrowBackUp, IconArrowForwardUp, IconArrowLeft, IconArrowsMaximize, IconArrowsMinimize,
  IconArrowUp, IconArrowDown, IconIndentIncrease, IconIndentDecrease, IconPlus, IconFileSettings,
  IconChevronLeft, IconChevronRight, IconFiles, IconHistory, IconLayoutSidebar, IconLayoutSidebarRight, IconX,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { readFile } from "@tauri-apps/plugin-fs";
import { ExercisePreview } from "../../components/database/ExercisePreview";
import { ExerciseSummary } from "../../components/metadata/ExerciseSummary";
import type { Resource } from "../../stores/databaseStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { CompositionReport, type Composition } from "./CompositionReport";
import type { DocumentDraft, DocumentNode, DraftAction, DraftHistory } from "./documentDraft";
import { canNest, isImage, NodeEditor } from "./NodeEditor";
import { QuestionEditor } from "./QuestionEditor";
import { AnswerEditor } from "./AnswerEditor";
import { HintEditor } from "./HintEditor";
import { MistakeEditor } from "./MistakeEditor";
import { ExerciseMenu, rowMenu } from "./ExerciseMenu";
import { pointsText } from "./points";
import { DocumentSettingsDialog } from "./DocumentSettingsDialog";
import { DraftPreview, type PreviewOptions } from "./DraftPreview";
import type { draftSources } from "./draftStorage";
import styles from "./CreatorWorkspace.module.css";

export type WorkspaceEditor = "add" | "edit" | "settings" | "questions" | "answers" | "hints" | "mistakes";
type Props = PreviewOptions & {
  scope: string;
  editor?: WorkspaceEditor;
  setEditor: (editor?: WorkspaceEditor) => void;
  history: DraftHistory;
  nodes: DocumentNode[];
  reviews: string[];
  questionReviews: string[];
  staleMistakes: string[];
  resources: Resource[];
  sources?: Awaited<ReturnType<typeof draftSources>>;
  sourceInfo: (node: DocumentNode) => ReactNode;
  edit: (action: DraftAction) => DocumentDraft | undefined;
  append: (rows: InsertBasketItem[]) => string | undefined;
  disabled: boolean;
  changed: boolean;
  busy: boolean;
  status: ReactNode;
  alert: ReactNode;
  basket: ReactNode;
  manage: ReactNode;
  checks: ReactNode;
  onCheck: () => void;
  onHistory: () => void;
  plan?: Composition;
  destination: ReactNode;
  onClose: () => void;
  onRecent: () => void;
};

function Tool({ label, icon: Icon, action, disabled, pressed }: {
  label: string; icon: typeof IconX; action: () => void; disabled?: boolean; pressed?: boolean;
}) {
  return <Tooltip label={label}>
    <ActionIcon size={32} aria-label={label} aria-pressed={pressed} disabled={disabled}
      variant={pressed ? "light" : "subtle"} color={pressed ? undefined : "var(--mantine-color-text)"} onClick={action}>
      <Icon size={18} stroke={1.7}/>
    </ActionIcon>
  </Tooltip>;
}

type Position = { parentId?: string; index: number; depth: number; visible: boolean; siblings: readonly DocumentNode[] };
function outline(root: readonly DocumentNode[]) {
  const positions = new Map<string, Position>();
  function visit(siblings: readonly DocumentNode[], depth: number, visible: boolean, parentId?: string) {
    siblings.forEach((node, index) => {
      const included = visible && node.visible;
      positions.set(node.nodeId, { parentId, index, depth, visible: included, siblings });
      visit(node.children, depth + 1, included, node.nodeId);
    });
  }
  visit(root, 0, true);
  return positions;
}

// Only the PDFium cache is available through the asset protocol.
function FigurePreview({ path, title }: { path: string; title?: string }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    void readFile(path).then(bytes => {
      if (!active) return;
      const type = /\.png$/i.test(path) ? "image/png" : "image/jpeg";
      objectUrl = URL.createObjectURL(new Blob([bytes], { type }));
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  return failed || !url ? <Text p="md">{t(failed ? "creatorDrafts.missing" : "common.loading")}</Text> :
    <img src={url} alt={title || path} onError={() => setFailed(true)}
      style={{ width: "100%", height: "100%", objectFit: "contain" }}/>;
}

type View = "exercise" | "latex" | "pdf" | "document";
export function CreatorWorkspace({ scope, editor, setEditor, history, nodes, resources, sources, sourceInfo, edit, append, disabled,
  mode, onMode, captureTarget, targetTitle, reviews, questionReviews, staleMistakes,
  busy, changed, status, alert, basket, manage, checks, plan, destination, onClose, onRecent, onCheck, onHistory }: Props) {
  const { t, i18n } = useTranslation();
  const { current: draft } = history;
  const [view, setView] = useState<View>("exercise");
  const [library, setLibrary] = useState(false);
  const [nodeId, setNodeId] = useState<string | undefined>(nodes[0]?.nodeId);
  const [resourceId, setResourceId] = useState<string>();
  const [query, setQuery] = useState("");
  const [managing, setManaging] = useState(false);
  const [wide, setWide] = useState(false);
  const [panel, setPanel] = useState<"left" | "right">();
  const narrow = useMediaQuery("(max-width: 809px)");
  const compact = useMediaQuery("(max-width: 1099px)");
  const left = narrow ? panel === "left" : !wide && !(compact && panel === "right");
  const right = (narrow || !wide) && (compact ? panel === "right" : true);
  const single = narrow && (left || right);
  const preview = useRef<HTMLDivElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const properties = useRef<HTMLElement>(null);
  const rows = useMemo(() => resources.filter(r => /\.tex$/i.test(r.path) &&
    `${r.title ?? ""} ${r.path} ${r.collection}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),
    [resources, query]);
  const positions = useMemo(() => outline(draft.root), [draft.root]);
  const byId = useMemo(() => new Map(resources.map(row => [row.id, row])), [resources]);
  const nodeIndex = Math.max(0, nodes.findIndex(n => n.nodeId === nodeId));
  const node = nodes[nodeIndex];
  const position = positions.get(node?.nodeId);
  const parent = position?.parentId ? positions.get(position.parentId) : undefined;
  const previous = position?.siblings[position.index - 1];
  const resourceIndex = Math.max(0, rows.findIndex(r => r.id === resourceId));
  const resource = rows[resourceIndex];
  const index = library ? resourceIndex : nodeIndex;
  const total = library ? rows.length : nodes.length;
  const selected = library ? resource : node;
  const source = library ? resource : node?.resource && sources?.get(node.resource.id);
  const local = !library && node?.latex;
  const title = selected?.title || (library ? resource?.path : node && t(`creator.kinds.${node.kind}`));
  const canBrowse = view === "exercise" || view === "latex";

  useEffect(() => {
    selectedRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [index, library, left]);
  useEffect(() => {
    if (panel === "right") properties.current?.focus();
    if (panel === "left") selectedRow.current?.focus();
  }, [panel]);
  useEffect(() => {
    if (!narrow && !compact) setPanel(undefined);
  }, [narrow, compact]);

  function focusPreview() {
    setPanel(undefined);
    requestAnimationFrame(() => preview.current?.focus());
  }
  function select(id: string, fromLibrary: boolean) {
    setLibrary(fromLibrary);
    if (fromLibrary) setResourceId(id);
    else setNodeId(id);
    if (!canBrowse) setView("exercise");
    if (single || !canBrowse) focusPreview();
  }
  function step(next: number) {
    if (library) setResourceId(rows[next].id);
    else setNodeId(nodes[next].nodeId);
  }
  function addResource(row: Resource) {
    setNodeId(append([row]));
    setLibrary(false);
    if (!canBrowse) setView("exercise");
    focusPreview();
  }
  function move(index?: number, parentId?: string) {
    edit({ type: "move", nodeId: node.nodeId, parentId, index });
  }
  const activeId = library ? resource?.id : node?.nodeId;
  const empty = <Text size="sm" c="dimmed" p="md">{t(library ? "creator.noResources" : "creator.empty")}</Text>;
  return <>
    <header className={styles.toolbar}>
      <Tool label={t("creatorDrafts.recent")} icon={IconFiles} disabled={busy || changed} action={onRecent}/>
      <div className={styles.title}>
        <Text fw={600} truncate title={draft.title}>{draft.title}</Text>
        {status}
      </div>
      <Tool label={t("database.basket.undo")} icon={IconArrowBackUp} disabled={disabled || !history.past.length}
        action={() => edit({ type: "undo" })}/>
      <Tool label={t("creatorDrafts.redo")} icon={IconArrowForwardUp} disabled={disabled || !history.future.length}
        action={() => edit({ type: "redo" })}/>
      <Tool label={t("creator.manage")} icon={IconHistory} disabled={busy || changed} action={() => setManaging(true)}/>
      <Tool label={t("creator.page.settings")} icon={IconFileSettings} disabled={disabled} action={() => setEditor("settings")}/>
      <Button size="xs" disabled={!nodes.length || disabled} onClick={() => {
        setView("document"); focusPreview();
      }}>{t("creator.output")}</Button>
      <Tool label={t("common.close")} icon={IconX} disabled={busy} action={onClose}/>
    </header>
    {alert && <div className={styles.alert}>{alert}</div>}
    {editor === "settings" ? <DocumentSettingsDialog scope={scope} resources={resources} disabled={disabled}
      draft={draft} onCancel={() => setEditor()} onApply={action => { edit(action); setEditor(); }}/>
      : editor === "questions" ? <QuestionEditor key={node.nodeId} scope={scope} node={node} disabled={disabled}
        onCancel={() => setEditor()} onApply={questions => {
          if (edit({ type: "edit", nodeId: node.nodeId, changes: { questions } })) setEditor();
        }}/>
      : editor === "answers" ? <AnswerEditor key={node.nodeId} scope={scope} node={node} resources={resources}
        disabled={disabled} onCancel={() => setEditor()} onApply={answers => {
          if (edit({ type: "edit", nodeId: node.nodeId, changes: { answers } })) setEditor();
        }}/>
      : editor === "hints" ? <HintEditor key={node.nodeId} scope={scope} node={node}
        disabled={disabled} onCancel={() => setEditor()} onApply={hints => {
          if (edit({ type: "edit", nodeId: node.nodeId, changes: { hints } })) setEditor();
        }}/>
      : editor === "mistakes" ? <MistakeEditor key={node.nodeId} scope={scope} node={node}
        resource={resources.find(r => r.id === node.resource?.id)} exam={draft.type === "exam"}
        disabled={disabled} onClose={() => setEditor()} onApply={mistakes => {
          if (edit({ type: "edit", nodeId: node.nodeId, changes: { mistakes } })) setEditor();
        }}/>
      : editor && <NodeEditor scope={scope} resources={resources} disabled={disabled}
      node={editor === "edit" ? node : undefined} selected={node} sourcePath={source?.path}
      onCancel={() => setEditor()} onEdit={changes => {
        edit({ type: "edit", nodeId: node.nodeId, changes });
        setEditor();
      }} onAdd={(item, child) => {
        const next = edit({ type: "add", node: item, parentId: child ? node.nodeId : position?.parentId,
          index: child || !position ? undefined : position.index + 1 });
        if (!next) return;
        const added = [...outline(next.root).keys()].find(id => !positions.has(id));
        if (added) select(added, false);
        setEditor();
      }}/>}
    <Modal opened={managing} onClose={() => !busy && setManaging(false)} title={t("creator.manage")}>
      <Stack>{alert}{manage}</Stack>
    </Modal>
    <div className={styles.panels}>
      <aside className={styles.left} hidden={!left} aria-label={t("creator.structure")}>
        <div className={styles.tabs}>
          {narrow && <Tool label={t("creator.back")} icon={IconArrowLeft} action={focusPreview}/>}
          {[false, true].map(value => <button key={String(value)} aria-pressed={library === value} disabled={busy}
            onClick={() => { setLibrary(value); if (!canBrowse) setView("exercise"); }}>
            {t(value ? "creator.library" : "creator.structure")}
          </button>)}
        </div>
        {!library && <Button m="xs" size="xs" variant="light" leftSection={<IconPlus size={16}/>}
          disabled={disabled} onClick={() => setEditor("add")}>{t("creator.addNode")}</Button>}
        {library && <TextInput m="xs" size="xs" aria-label={t("common.search")} placeholder={t("common.filterFiles")}
          value={query} onChange={event => setQuery(event.currentTarget.value)}/>}
        <div className={styles.list}>
          {!total && empty}
          {(library ? rows : nodes).map((entry, i) => {
            const id = "nodeId" in entry ? entry.nodeId : entry.id;
            const occurrence = "nodeId" in entry;
            const openEditor = (kind: WorkspaceEditor) => { setNodeId(id); setEditor(kind); };
            return <div key={`${library}:${id}`} className={styles.entry} onContextMenu={rowMenu} onKeyDown={rowMenu}>
              <button aria-current={id === activeId} ref={id === activeId ? selectedRow : null}
              tabIndex={id === activeId ? 0 : -1} disabled={busy && view === "document"}
              onKeyDown={event => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const next = i + (event.key === "ArrowDown" ? 1 : -1);
                if (next < 0 || next >= total) return;
                step(next);
                const row = event.currentTarget.parentElement;
                const sibling = next > i ? row?.nextElementSibling : row?.previousElementSibling;
                sibling?.querySelector<HTMLButtonElement>("button[aria-current]")?.focus();
              }}
              onClick={() => select(id, library)}>
              <span className={styles.number}>{i + 1}</span>
              <span style={{ paddingInlineStart: Math.min(positions.get(id)?.depth ?? 0, 6) * 12 }}>
                {"nodeId" in entry ? <>{entry.title || t(`creator.kinds.${entry.kind}`)}
                {reviews.includes(id) && <Text component="span" size="xs" display="block">{t("answers.review")}</Text>}
                {questionReviews.includes(id) && <Text component="span" size="xs" display="block">{t("hints.reviewShort")}</Text>}
                {staleMistakes.includes(id) && <Text component="span" size="xs" display="block">{t("mistakes.reviewShort")}</Text>}
                {!positions.get(id)?.visible && <Text component="span" size="xs" display="block">{t("creator.hidden")}</Text>}</>
                : <>{entry.title || entry.path.split(/[/\\]/).pop()}<Text component="span" display="block" size="xs" c="dimmed">{entry.collection}</Text></>}</span>
              </button>
              {(!occurrence || entry.kind === "exercise") && <ExerciseMenu scope={scope} resources={resources}
                title={entry.title || (occurrence ? t("creator.kinds.exercise") : entry.path)}
                resource={occurrence ? entry.resource && byId.get(entry.resource.id) : entry}
                disabled={disabled} tabIndex={id === activeId ? 0 : -1} add={addResource}
                occurrence={occurrence ? {
                  add: () => openEditor("add"), edit: () => openEditor("edit"),
                  answers: () => openEditor("answers"), hints: () => openEditor("hints"),
                  mistakes: () => openEditor("mistakes"),
                  replace: item => {
                    if (edit({ type: "replaceExercise", nodeId: id, scope, item })) select(id, false);
                  },
                  check: () => { setNodeId(id); setView("document"); focusPreview(); onCheck(); },
                  history: () => { setNodeId(id); setManaging(true); onHistory(); },
                } : undefined}/>}
            </div>;
          })}
        </div>
        {!library && <div className={styles.bottom}>{basket}</div>}
      </aside>
      <section className={styles.center} hidden={single} aria-label={t("database.basket.preview")}>
        <div className={styles.tabs}>
          {narrow && <Tool label={t(library ? "creator.library" : "creator.structure")} icon={IconLayoutSidebar}
            action={() => setPanel("left")}/>}
          {(["exercise", "latex", "pdf", "document"] as const).map(mode =>
            <button key={mode} aria-pressed={mode === view} disabled={busy && view === "document"} onClick={() => setView(mode)}>
              {mode === "latex" ? "LaTeX" : t(mode === "exercise" ? "draftPreview.exercise" :
                mode === "pdf" ? "draftPreview.document" : "composition.document")}
            </button>)}
          <div style={{ flex: 1 }}/>
          {compact && (narrow || !wide) && <Tool label={t("creator.properties")} icon={IconLayoutSidebarRight}
            pressed={right} action={() => setPanel(right ? undefined : "right")}/>}
          {!narrow && <Tool label={t("creator.wide")} icon={wide ? IconArrowsMinimize : IconArrowsMaximize}
            pressed={wide} action={() => { setWide(!wide); setPanel(undefined); }}/>}
        </div>
        <div className={styles.preview} tabIndex={-1} ref={preview}>
          {!changed && <DraftPreview key={mode} scope={scope} draft={draft} nodes={nodes}
            visible={view === "pdf" && !single} disabled={disabled} mode={mode} onMode={onMode}
            targetTitle={targetTitle} captureTarget={captureTarget} onSelect={id => select(id, false)}/>}
          {changed || view === "pdf" ? null : view === "document" ? <Stack className={styles.document}>
            <Group justify="space-between" gap="xs">
              <Text fw={600} size="lg">{draft.title}</Text>
              <Button variant="light" size="xs" disabled={disabled} onClick={() => setEditor("settings")}>
                {t("creator.page.settings")}
              </Button>
            </Group>
            {destination}
            <Group gap="xs">{checks}</Group>
            {plan && <CompositionReport plan={plan} nodes={nodes} onSelect={busy ? undefined : id => select(id, false)}/>}
            {!nodes.length && <Text>{t("creator.empty")}</Text>}
            {plan?.page && <Text component="pre" size="sm" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
              {plan.page.front}
            </Text>}
            {plan?.parts.map(part => <Text key={part.nodeId} component="pre" size="sm" ff="monospace"
              style={{ whiteSpace: "pre-wrap" }}>{part.prefix}{part.body}</Text>)}
          </Stack> : !selected ? empty : !library && (!node.resource || typeof local === "string") ?
            <Stack className={styles.document}>
              <Text fw={600}>{title}</Text>
              {node.kind === "answerSpace" && <>
                <Text size="sm">{t(`creator.${node.answerStyle ?? "lines"}`)} · {node.answerRows ?? 5}</Text>
                <div className={styles.answer} data-pattern={node.answerStyle ?? "lines"}
                  style={{ minHeight: `calc(${node.answerRows ?? 5} * var(--row-height))` }}/>
              </>}
              {node.kind === "pageBreak" && <hr style={{ width: "100%", borderStyle: "dashed" }}/>}
              {local && <Text component="pre" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>{local}</Text>}
            </Stack> : source && isImage(source.path) && !/\.pdf$/i.test(source.path) ?
              <FigurePreview key={source.path} path={source.path} title={title}/>
            : source ? <ExercisePreview key={source.path} item={source} mode={view === "latex" && !isImage(source.path) ? "code" : "pdf"}/>
            : <Text p="md">{t(busy ? "common.loading" : "creatorDrafts.missing")}</Text>}
        </div>
        {canBrowse && !!total && <div className={styles.bottom}>
          <Tool label={t("database.basket.prev")} icon={IconChevronLeft} action={() => step(index - 1)} disabled={!index}/>
          <Text truncate size="sm" aria-live="polite" title={title}>{index + 1}/{total} · {title}</Text>
          <Tool label={t("database.basket.next")} icon={IconChevronRight} action={() => step(index + 1)} disabled={index + 1 === total}/>
          {library && <Button size="xs" disabled={disabled} onClick={() => addResource(resource)}>{t("creator.add")}</Button>}
        </div>}
      </section>
      <aside className={styles.right} hidden={!right} ref={properties} tabIndex={-1} aria-label={t("creator.properties")}>
        <div className={styles.tabs}>
          {compact && <Tool label={t("creator.back")} icon={IconArrowLeft} action={focusPreview}/>}
          <Text size="sm" fw={600} px="xs">{t("creator.properties")}</Text>
        </div>
        <Stack className={styles.details}>
          {!selected ? empty : <>
            <Text fw={600}>{title}</Text>
            {library ? <>
              <Text size="sm">{resource.collection}</Text>
              <Text size="xs" c="dimmed">{resource.path}</Text>
              {resource.kind === "file" && <ExerciseSummary metadata={resource.metadata}/>}
            </> : <>
              {title !== t(`creator.kinds.${node.kind}`) &&
                <Text size="sm" c="dimmed">{t(`creator.kinds.${node.kind}`)}</Text>}
              {node.pointHundredths !== undefined && <Text size="sm">
                {t("exerciseMenu.points")}: {pointsText(node.pointHundredths, i18n.language.startsWith("el"))}
              </Text>}
              {node.kind !== "pageBreak" && <Button variant="light" disabled={disabled}
                onClick={() => setEditor("edit")}>{t("creator.editNode")}</Button>}
              {node.kind === "exercise" && <Button variant="default" disabled={disabled}
                onClick={() => setEditor("questions")}>{t("questions.title")}
                {node.questions && ` · ${node.questions.parts.filter(p => p.included).length}/${node.questions.parts.length}`}
              </Button>}
              {node.kind === "exercise" && <Button variant="default" disabled={disabled}
                onClick={() => setEditor("hints")}>{t("hints.title")}
                {node.hints && ` · ${node.hints.groups.length}`}
                {node.hints?.review && ` · ${t("hints.reviewShort")}`}
              </Button>}
              {node.kind === "exercise" && <>
                <Button variant="default" disabled={disabled} onClick={() => setEditor("mistakes")}>
                  {t("mistakes.title")}{node.mistakes && ` · ${node.mistakes.entries.length}`}
                </Button>
                {staleMistakes.includes(node.nodeId) && <Text size="sm" role="alert">{t("mistakes.stale")}</Text>}
                {node.mistakes?.activity && <Text size="sm">{t(draft.type === "exam" && node.mistakes.activity.mode === "revision"
                  ? "mistakes.exam" : `mistakes.${node.mistakes.activity.mode}`)}</Text>}
              </>}
              {(node.kind === "exercise" || node.kind === "theorem") && <>
                <Button variant="default" disabled={disabled} onClick={() => setEditor("answers")}>
                  {t("answers.title")}{node.answers && ` · ${node.answers.methods.length}`}
                </Button>
                {reviews.includes(node.nodeId) && <Text size="sm" role="alert">{t("answers.review")}</Text>}
                {questionReviews.includes(node.nodeId) && <Text size="sm" role="alert">{t("hints.reviewShort")}</Text>}
              </>}
              {position && <Group gap="xs">
                <Tool label={t("creator.up")} icon={IconArrowUp} disabled={disabled || !previous}
                  action={() => move(position.index - 1, position.parentId)}/>
                <Tool label={t("creator.down")} icon={IconArrowDown} disabled={disabled || position.index + 1 === position.siblings.length}
                  action={() => move(position.index + 1, position.parentId)}/>
                <Tool label={t("creator.outdent")} icon={IconIndentDecrease} disabled={disabled || !parent}
                  action={() => parent && move(parent.index + 1, parent.parentId)}/>
                <Tool label={t("creator.indent")} icon={IconIndentIncrease} disabled={disabled || !previous || !canNest(previous)}
                  action={() => move(undefined, previous?.nodeId)}/>
              </Group>}
              {sourceInfo(node)}
              <Checkbox checked={node.visible} disabled={disabled} label={t("creator.visible")}
                onChange={() => edit({ type: "edit", nodeId: node.nodeId, changes: { visible: !node.visible } })}/>
              <Button variant="default" disabled={disabled} onClick={() => edit({ type: "duplicate", nodeId: node.nodeId })}>
                {t("creatorDrafts.copy")}
              </Button>
              <Button color="red" variant="subtle" disabled={disabled} onClick={() => edit({ type: "remove", nodeId: node.nodeId })}>
                {t("database.basket.remove")}
              </Button>
            </>}
          </>}
        </Stack>
      </aside>
    </div>
  </>;
}
