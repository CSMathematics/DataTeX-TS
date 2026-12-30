import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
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
import { AllocationDialog } from "./AllocationDialog";
import { RulesDialog, RulesSummary } from "./RulesDialog";
import { analyzeRules, effectiveGrades, ruleItems } from "./gradingRules";
import { gradeTree, isTopic, pointsText, scaleOf } from "./points";
import { DocumentSettingsDialog } from "./DocumentSettingsDialog";
import { AssessmentSummary } from "./AssessmentFields";
import { ExamGroupPicker, ExamOverview, ExamTabs, ScoreLine, type ExamTab } from "./ExamWorkspace";
import { examLabels } from "./examStructure";
import { DraftPreview, type LastPdf, type PreviewOptions } from "./DraftPreview";
import { SavedPdf } from "./DraftOutput";
import { ExamSummary, examStats, type ExamField } from "./ExamSummary";
import type { draftSources } from "./draftStorage";
import styles from "./CreatorWorkspace.module.css";

export type WorkspaceEditor = "add" | "edit" | "settings" | "questions" | "answers" | "hints" | "mistakes" | "allocate" | "convert" | "rules";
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
  append: (rows: InsertBasketItem[], parentId?: string) => string | undefined;
  basketItems: InsertBasketItem[];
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
  lastPdf?: LastPdf;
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

type View = "exercise" | "latex" | "pdf" | "document" | "grading" | "analysis";
export function CreatorWorkspace({ scope, editor, setEditor, history, nodes, resources, sources, sourceInfo, edit, append, disabled,
  mode, onMode, edition, onEdition, captureTarget, targetTitle, reviews, questionReviews, staleMistakes, lastPdf, setLastPdf, showReport,
  busy, changed, status, alert, basket, basketItems, manage, checks, plan, destination, onClose, onRecent, onCheck, onHistory }: Props) {
  const { t, i18n } = useTranslation();
  const { current: draft } = history;
  const exam = draft.type === "exam";
  const currentEdition = exam ? edition ?? "student" : undefined;
  const panelId = useId();
  const [currentView, setView] = useState<View>("exercise");
  const view = !exam && (currentView === "grading" || currentView === "analysis") ? "exercise" : currentView;
  const tab: ExamTab = view === "document" ? "versions" : view === "pdf" ? "preview"
    : view === "grading" || view === "analysis" ? view : "compose";
  const greek = draft.assessment?.profile?.language !== "en";
  const scale = scaleOf(draft.assessment);
  const labels = useMemo(() => exam ? examLabels(draft.root, greek) : new Map<string, string>(), [exam, draft.root, greek]);
  const rawGrades = useMemo(() => exam ? gradeTree(draft.root, scale.step) : undefined, [exam, draft.root, scale.step]);
  const items = useMemo(() => rawGrades ? ruleItems(draft.root, rawGrades, labels, sources) : [],
    [draft.root, rawGrades, labels, sources]);
  const rules = exam ? draft.gradingRules : undefined;
  const reportRules = useMemo(() => rules && rawGrades && analyzeRules(draft, rawGrades, items, rules),
    [draft, rawGrades, items, rules]);
  const grades = useMemo(() => rawGrades && rules && reportRules
    ? effectiveGrades(rawGrades, items, rules, reportRules) : rawGrades, [rawGrades, items, rules, reportRules]);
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
  const visible = useMemo(() => nodes.filter(n => positions.get(n.nodeId)?.visible), [nodes, positions]);
  const stats = useMemo(() => grades && examStats(draft, visible, grades, items, reportRules, plan),
    [draft, visible, grades, items, reportRules, plan]);
  const byId = useMemo(() => new Map(resources.map(row => [row.id, row])), [resources]);
  const nodeIndex = Math.max(0, nodes.findIndex(n => n.nodeId === nodeId));
  const node = nodes[nodeIndex];
  const score = grades?.scores.get(node?.nodeId);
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
  const [field, setField] = useState<ExamField>();
  const [savedPdf, setSavedPdf] = useState(false);
  const dialogTrigger = useRef<HTMLButtonElement | null>(null);
  const [returnTo, setReturnTo] = useState<{
    view: View; panel: typeof panel; library: boolean; nodeId?: string; resourceId?: string;
    trigger: HTMLButtonElement; scroll: number;
  }>();
  const editing = field && "nodeId" in field ? nodes.find(n => n.nodeId === field.nodeId) : node;
  const editingSource = editing?.resource && sources?.get(editing.resource.id);
  const stalePdf = !!lastPdf && (!!lastPdf.stale || changed || lastPdf.revision !== draft.revision
    || !!currentEdition && (lastPdf.edition ?? "student") !== currentEdition
    || !!plan && plan.fingerprint !== lastPdf.fingerprint);
  useEffect(() => {
    if (editor || savedPdf || busy || !dialogTrigger.current) return;
    const trigger = dialogTrigger.current;
    dialogTrigger.current = null;
    if (trigger.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
    else preview.current?.focus();
  }, [editor, savedPdf, busy]);
  useEffect(() => {
    if (!exam) setReturnTo(undefined);
  }, [exam]);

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
  function select(id: string, fromLibrary: boolean, jump = false) {
    setLibrary(fromLibrary);
    if (fromLibrary) setResourceId(id);
    else setNodeId(id);
    if (!canBrowse && (!exam || fromLibrary || jump)) setView("exercise");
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
  function switchTab(next: ExamTab) {
    setPanel(undefined);
    if (next !== "compose") setLibrary(false);
    setView(next === "versions" ? "document" : next === "preview" ? "pdf"
      : next === "compose" ? (view === "latex" ? "latex" : "exercise") : next);
  }
  function closeEditor() {
    setField(undefined);
    setEditor();
  }
  function jump(field: ExamField, trigger: HTMLButtonElement) {
    trigger.focus();
    if (field.kind === "pages" && lastPdf?.exportedPath) {
      dialogTrigger.current = trigger;
      setSavedPdf(true);
      return;
    }
    if (field.kind === "pages" || field.kind === "findings" || field.kind === "grading") {
      setReturnTo(returnTo ?? { view, panel, library, nodeId, resourceId, trigger,
        scroll: preview.current?.querySelector(`.${styles.document}`)?.scrollTop ?? 0 });
      switchTab(field.kind === "pages" ? "preview" : field.kind === "findings" ? "analysis" : "grading");
      if (field.kind === "findings" && !plan && nodes.length) onCheck();
      requestAnimationFrame(() => {
        const target = preview.current?.querySelector<HTMLElement>(`[data-exam-focus="${field.kind}"]:not(:disabled)`);
        (target ?? preview.current)?.focus();
      });
      return;
    }
    dialogTrigger.current = trigger;
    setField(field);
    if (field.kind === "rules" || field.kind === "minutes" && rules?.groups.length) setEditor("rules");
    else if (field.kind === "total" || field.kind === "duration") setEditor("settings");
    else setEditor("edit");
  }
  function goBack() {
    if (!returnTo) return;
    setView(returnTo.view);
    setPanel(returnTo.panel);
    setLibrary(returnTo.library);
    setNodeId(returnTo.nodeId);
    setResourceId(returnTo.resourceId);
    setReturnTo(undefined);
    requestAnimationFrame(() => {
      const content = preview.current?.querySelector(`.${styles.document}`);
      if (content) content.scrollTop = returnTo.scroll;
      returnTo.trigger.focus();
    });
  }
  const jumpTo = (id: string) => select(id, false, true);
  const report = plan && <CompositionReport plan={plan} nodes={nodes} onSelect={busy ? undefined : jumpTo}/>;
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
        if (exam) setLibrary(false);
        setView("document"); focusPreview();
      }}>{t("creator.output")}</Button>
      <Tool label={t("common.close")} icon={IconX} disabled={busy} action={onClose}/>
    </header>
    {exam && <ExamTabs value={tab} onChange={switchTab} panelId={panelId}/>}
    {stats && grades && <ExamSummary stats={stats} score={grades.overall.total} lastPdf={lastPdf}
      stale={stalePdf} checked={!!plan} disabled={disabled} onJump={jump} onBack={returnTo && goBack}/>}
    {savedPdf && lastPdf?.exportedPath && <SavedPdf path={lastPdf.exportedPath} revision={lastPdf.revision}
      onClose={() => setSavedPdf(false)}/>}
    {alert && <div className={styles.alert}>{alert}</div>}
    {editor === "settings" ? <DocumentSettingsDialog scope={scope} resources={resources} disabled={disabled}
      focus={field?.kind === "duration" || field?.kind === "total" ? field.kind : undefined}
      draft={draft} onCancel={closeEditor} onApply={action => { edit(action); closeEditor(); }}/>
      : editor === "questions" ? <QuestionEditor key={node.nodeId} scope={scope} node={node} disabled={disabled} exam={exam}
        onCancel={() => setEditor()} onApply={(questions, mergedPoints, mergedLock) => {
          if (edit({ type: "edit", nodeId: node.nodeId, changes: { questions,
            ...(mergedPoints === undefined ? {} : { pointHundredths: mergedPoints, pointsLocked: mergedLock }) } })) setEditor();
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
      : editor === "rules" && rawGrades ? <RulesDialog draft={draft} grades={rawGrades} items={items}
        focusMinutes={field?.kind === "minutes" ? field.nodeId : undefined}
        disabled={disabled} onClose={closeEditor} onApply={rules => {
          if (edit({ type: "rules", rules })) closeEditor();
        }}/>
      : editor === "allocate" || editor === "convert" ? <AllocationDialog rules={rules}
        kind={editor} root={draft.root} labels={labels} sources={sources} scale={scale}
        initialScope={editor === "allocate" && node && isTopic(node.kind) ? node.nodeId : ""}
        disabled={disabled} onClose={() => setEditor()}
        onApply={(changes, scale) => {
          if (edit({ type: "scores", changes, scale })) setEditor();
        }}/>
      : editor && <NodeEditor scope={scope} resources={resources} disabled={disabled} exam={exam}
      step={scale.step} labels={labels} score={editor === "edit" && editing ? grades?.scores.get(editing.nodeId) : undefined}
      grouped={!!rules?.groups.length} sourceMinutes={editingSource?.metadata?.estimatedMinutes}
      focusMinutes={field?.kind === "minutes"} focusScore={field?.kind === "score" ? field : undefined}
      node={editor === "edit" ? editing : undefined} selected={node} sourcePath={editingSource?.path}
      onCancel={closeEditor} onEdit={changes => {
        if (editing) edit({ type: "edit", nodeId: editing.nodeId, changes });
        closeEditor();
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
    <div className={styles.panels} id={panelId} role={exam ? "tabpanel" : undefined}
      aria-labelledby={exam ? `${panelId}-${tab}` : undefined}>
      <aside className={styles.left} hidden={!left} aria-label={t("creator.structure")}>
        <div className={styles.tabs}>
          {narrow && <Tool label={t("creator.back")} icon={IconArrowLeft} action={focusPreview}/>}
          {[false, true].map(value => <button key={String(value)} aria-pressed={library === value} disabled={busy}
            onClick={() => { setLibrary(value); if (!canBrowse && (value || !exam)) setView("exercise"); }}>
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
              <span className={styles.number}>{occurrence && exam ? labels.get(id) || "·" : i + 1}</span>{" "}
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
          {(!exam || canBrowse) && (["exercise", "latex", "pdf", "document"] as const).filter(mode =>
            !exam || mode === "exercise" || mode === "latex").map(mode =>
            <button key={mode} aria-pressed={mode === view} disabled={busy && view === "document"} onClick={() => setView(mode)}>
              {mode === "latex" ? "LaTeX" : t(mode === "exercise" ? "draftPreview.exercise" :
                mode === "pdf" ? "draftPreview.document" : "composition.document")}
            </button>)}
          {exam && !canBrowse && <Text size="sm" fw={500} truncate style={{ minWidth: 0, flex: "1 1 80px" }} aria-live="polite">
            {[labels.get(node?.nodeId), title].filter(Boolean).join(" · ") || t("creator.empty")}
          </Text>}
          <div style={{ flex: 1 }}/>
          {compact && (narrow || !wide) && <Tool label={t("creator.properties")} icon={IconLayoutSidebarRight}
            pressed={right} action={() => setPanel(right ? undefined : "right")}/>}
          {!narrow && <Tool label={t("creator.wide")} icon={wide ? IconArrowsMinimize : IconArrowsMaximize}
            pressed={wide} action={() => { setWide(!wide); setPanel(undefined); }}/>}
        </div>
        <div className={styles.preview} tabIndex={-1} ref={preview}>
          {!changed && <DraftPreview key={`${mode}:${currentEdition ?? ""}`} scope={scope} draft={draft} nodes={nodes}
            showReport={exam ? showReport : undefined} setLastPdf={exam ? setLastPdf : undefined}
            edition={currentEdition} onEdition={onEdition}
            visible={view === "pdf" && !single} disabled={disabled} mode={mode} onMode={onMode}
            targetTitle={targetTitle} captureTarget={captureTarget} onSelect={jumpTo}/>}
          {changed || view === "pdf" ? null : grades && (view === "grading" || view === "analysis") ?
            <ExamOverview nodes={visible} labels={labels} selected={node?.nodeId}
              grades={grades} scale={scale} onSettings={() => setEditor("settings")}
              onAllocate={() => setEditor("allocate")} onConvert={() => setEditor("convert")}
              rules={rules} onRules={() => setEditor("rules")}
              grading={view === "grading"} disabled={disabled} onSelect={setNodeId}
              onEdit={id => { setNodeId(id); setEditor("edit"); }}>
              {draft.assessment && <AssessmentSummary assessment={draft.assessment}/>}
              {rules && reportRules && <RulesSummary rules={rules} report={reportRules}/>}
              {view === "analysis" && stats && <>
                <Stack gap={4} data-exam-focus="findings" tabIndex={-1}>
                  <Text size="sm" fw={600}>{t("examSummary.breakdown", {
                    points: stats.missing.length, times: stats.unknownTime,
                  })}</Text>
                  {stats.findings.map(({ key, field }, index) => <Button key={index} size="xs" variant="light"
                    color="orange" disabled={disabled} onClick={e => jump(field, e.currentTarget)}>
                    {field.kind === "score" && `${labels.get(field.partId ?? field.nodeId) ?? labels.get(field.nodeId)
                      ?? nodes.find(n => n.nodeId === field.nodeId)?.title} · `}
                    {t(key)}
                  </Button>)}
                  {!!reportRules?.issues.length && <Button size="xs" variant="light" disabled={disabled}
                    onClick={e => jump({ kind: "rules" }, e.currentTarget)}>{t("rules.title")}</Button>}
                  {!plan && <Text size="xs">{t("examSummary.unchecked")}</Text>}
                  <Group gap="xs">{checks}</Group>
                </Stack>
                {report}
                <Text size="sm" fw={600}>{t("examSummary.minutes")}</Text>
                <Group gap="xs">
                  {items.map(item => stats.times.has(item.id) && <Button key={item.id} variant="default" size="xs"
                    disabled={disabled} title={item.label} onClick={e => jump({ kind: "minutes", nodeId: item.id }, e.currentTarget)}>
                    {item.code ?? item.label} · {stats.times.get(item.id) ?? "—"}′
                  </Button>)}
                </Group>
              </>}
            </ExamOverview> : view === "document" ? <Stack className={styles.document}>
            <Group justify="space-between" gap="xs">
              <Text fw={600} size="lg">{draft.title}</Text>
              <Button variant="light" size="xs" disabled={disabled} onClick={() => setEditor("settings")}>
                {t("creator.page.settings")}
              </Button>
            </Group>
            {draft.type === "exam" && draft.assessment && <AssessmentSummary assessment={draft.assessment}/>}
            {exam && <>
              <Text fw={500} size="sm">{t("exam.student")}</Text>
              <Button variant="default" disabled={busy || changed} onClick={() => { setManaging(true); onHistory(); }}>
                {t("creatorDrafts.history")}
              </Button>
            </>}
            {destination}
            <Group gap="xs">{checks}</Group>
            {report}
            {!nodes.length && <Text>{t("creator.empty")}</Text>}
            {plan?.page && <Text component="pre" size="sm" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
              {plan.page.front}
            </Text>}
            {plan?.parts.map((part, index) => <Text key={`${part.nodeId}:${index}`} component="pre" size="sm" ff="monospace"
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
            <Text fw={600}>{[!library && labels.get(node?.nodeId), title].filter(Boolean).join(" · ")}</Text>
            {library ? <>
              <Text size="sm">{resource.collection}</Text>
              <Text size="xs" c="dimmed">{resource.path}</Text>
              {resource.kind === "file" && <ExerciseSummary metadata={resource.metadata}/>}
            </> : <>
              {exam && node.kind === "exercise" && <>
                <Text size="sm">{t(`exam.types.${node.questionType ?? "extended"}`)}</Text>
                <ExamGroupPicker nodes={nodes} node={node} labels={labels} parentId={position?.parentId}
                  disabled={disabled} move={id => move(undefined, id)}/>
                {node.questions?.parts.filter(p => p.included).map((part, i) =>
                  <Text key={part.partId} size="xs">{labels.get(part.partId) ?? `${t("questions.part")} ${i + 1}`} · {
                    t(`exam.types.${part.questionType ?? node.questionType ?? "extended"}`)}</Text>)}
              </>}
              {exam && ["section", "subsection", "prompt"].includes(node.kind) && !!basketItems.length &&
                <Button variant="light" disabled={disabled} onClick={() => {
                  const id = append(basketItems, node.nodeId);
                  if (id) select(id, false);
                }}>{t("exam.insert", { n: basketItems.length })}</Button>}
              {title !== t(`creator.kinds.${node.kind}`) &&
                <Text size="sm" c="dimmed">{t(`creator.kinds.${node.kind}`)}</Text>}
              {score && !score.leaf && (score.count > 0 || node.targetHundredths !== undefined)
                ? <ScoreLine score={score} target={node.targetHundredths} step={scale.step}/>
                : (!score || score.leaf) && node.pointHundredths !== undefined && <Text size="sm">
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
