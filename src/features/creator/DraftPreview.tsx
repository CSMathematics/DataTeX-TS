import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Group, NativeSelect, Stack, Text } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { v4 as uuid } from "uuid";
import type { PdfViewMemory } from "../../components/database/PdfViewerContainer";
import { localPdfUrl } from "../../hooks/usePdfState";
import type { DraftTarget } from "../../services/basketEditor";
import { useTabsStore } from "../../stores/useTabsStore";
import { composeDraft, compositionInputs, draftRequest, inputSummary, withCompileError, type Composition } from "./CompositionReport";
import type { DocumentDraft, DocumentNode } from "./documentDraft";
import type { OutputHost, OutputMode } from "./DraftOutput";
import { ExamEditionSelect } from "./ExamEditionSelect";
import { activeEdition as editionOf, type ExamEdition } from "./examOutputs";
import styles from "./CreatorWorkspace.module.css";

export const CreatorPdfViewer = lazy(() => import("../../components/database/PdfViewerContainer")
  .then(module => ({ default: module.PdfViewerContainer })));

export type LastPdf = {
  revision: number; fingerprint: string; pages?: number; stale?: boolean;
  previewId?: string; exportedPath?: string; edition?: ExamEdition;
};
export type PreviewOptions = Pick<OutputHost, "targetTitle" | "captureTarget"> & {
  mode: OutputMode;
  edition?: ExamEdition;
  onMode: (value: OutputMode) => void;
  onEdition?: (edition: ExamEdition) => void;
  setLastPdf?: React.Dispatch<React.SetStateAction<LastPdf | undefined>>;
  showReport?: (plan?: Composition) => void;
};
type Props = PreviewOptions & {
  scope: string; draft: DocumentDraft; nodes: readonly DocumentNode[]; visible: boolean; disabled: boolean;
  onSelect: (id: string) => void;
};
type Result = {
  pdfPath: string | null; engine: string; error: string | null; log: string; nodeId: string | null; line: number | null;
};
type Pdf = { id: string; path: string; revision: number; stamp: string; engine: string };
type Feedback = { stamp: string; error?: string | null; log?: string; nodeId?: string | null; dirty?: boolean };
type Job = { id: string; started: boolean };
const release = (compilationId: string) =>
  void invoke("release_draft_preview_cmd", { compilationId }).catch(() => undefined);

export function DraftPreview({ scope, draft, nodes, visible, disabled, mode, edition, onMode, onEdition,
  captureTarget, targetTitle, onSelect, setLastPdf, showReport }: Props) {
  const { t } = useTranslation();
  const [localEdition, setLocalEdition] = useState<ExamEdition>("student");
  const currentEdition = editionOf(draft, edition ?? localEdition);
  const selectEdition = (value: ExamEdition) => {
    if (edition === undefined) setLocalEdition(value);
    onEdition?.(value);
  };
  const [pdf, setPdf] = useState<Pdf>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [generation, setGeneration] = useState(0);
  const stamp = `${draft.revision}:${generation}`;
  const memory = useRef<PdfViewMemory>({ zoom: "fit-width" });
  const active = useRef<Job | null>(null);
  const verified = useRef<{ stamp: string; fingerprint: string; target: DraftTarget; fresh: boolean } | null>(null);
  const approved = useRef<Set<string> | null>(null);
  const enabled = visible && !disabled && !!nodes.length && draft.savedAt !== null;
  const previewId = pdf?.id;
  const recordPages = useCallback((pages: number) => {
    setLastPdf?.(last => last && last.previewId === previewId && pages !== last.pages ? { ...last, pages } : last);
  }, [setLastPdf, previewId]);
  const markStale = useCallback(() => {
    setLastPdf?.(last => last?.previewId && !last.stale ? { ...last, stale: true } : last);
  }, [setLastPdf]);

  const cancel = useCallback(() => {
    const job = active.current;
    active.current = null;
    if (job?.started) void invoke("stop_compile", { compilationId: job.id }).catch(() => undefined);
    setBusy(false);
  }, []);
  useLayoutEffect(() => cancel, [cancel, stamp, visible, captureTarget]);
  useEffect(() => {
    if (pdf) return () => release(pdf.id);
  }, [pdf]);

  // Recheck on returning from the editor, another tab, or an external file edit.
  useEffect(() => {
    const last = verified.current;
    if (!visible || !last || last.stamp !== stamp) return;
    let disposed = false;
    const invalidate = () => {
      if (!disposed && verified.current === last) {
        verified.current = null;
        markStale();
        showReport?.(undefined);
        setGeneration(n => n + 1);
      }
    };
    const check = () => {
      if (active.current) return;
      if (last.target && !last.target.current()) return invalidate();
      void composeDraft(scope, draft, currentEdition).then(plan => {
        if (plan.fingerprint !== last.fingerprint) invalidate();
      }).catch(invalidate);
    };
    const unwatch = last.target?.watch(invalidate);
    window.addEventListener("focus", check);
    // Rust already rechecked the inputs before returning the new result.
    if (!last.fresh) check();
    last.fresh = false;
    return () => {
      disposed = true;
      unwatch?.();
      window.removeEventListener("focus", check);
    };
  }, [visible, scope, draft, stamp, feedback, captureTarget, markStale, showReport, currentEdition]);

  const refresh = useCallback(async (auto: boolean) => {
    if (!enabled || active.current) return;
    const job = { id: uuid(), started: false };
    active.current = job;
    setBusy(true);
    const current = () => active.current === job;
    try {
      const target = mode === "insert" ? captureTarget?.() : undefined;
      if (mode === "insert" && !target) throw "draft_target";
      const plan = await composeDraft(scope, draft, currentEdition);
      if (!current()) return;
      showReport?.(plan);
      const paths = compositionInputs(plan);
      const dirty = paths.some(path => useTabsStore.getState().getTabById(path)?.isDirty);
      if (plan.blocked) {
        markStale();
        verified.current = { stamp, fingerprint: plan.fingerprint, target, fresh: true };
        const issues = plan.diagnostics.map(d => d.code === "gradingRules" ? t(`rules.issue.${d.detail}`)
          : d.code === "answers" ? `${t("composition.problem.answers")}: ${t(`answers.outputIssue.${d.detail}`, { defaultValue: d.detail })}`
          : d.code === "rubric" ? t("composition.problem.rubric")
          : `${t(`composition.problem.${d.code}`)}: ${d.detail}`);
        const index = plan.firstError ?? -1;
        setFeedback({ stamp, error: issues[index] ?? t("draftOutput.errors.draft_blocked"),
          log: issues.join("\n"), nodeId: plan.diagnostics[index]?.origin.nodeId, dirty });
        return;
      }
      if (target) paths.unshift(target.destination.path);
      if (!auto || !approved.current || paths.some(p => !approved.current?.has(p))) {
        const trust = t(auto ? "draftPreview.trustAuto" : "draftPreview.trust", { title: draft.title });
        const list = inputSummary(paths);
        const ok = await ask([trust, list, dirty && t("database.basket.unsaved")].filter(Boolean).join("\n\n"), { kind: "warning" });
        if (!current()) return;
        if (!ok) { approved.current = null; setAutomatic(false); return; }
        if (auto) {
          approved.current = new Set(paths);
          setAutomatic(true);
        }
      }
      if (target && !target.current()) throw "draft_target";
      job.started = true;
      const result = await invoke<Result>("draft_preview_cmd", {
        compilationId: job.id, request: { ...draftRequest(scope, draft, currentEdition), trusted: true,
          fingerprint: plan.fingerprint, target: target?.destination, multiple: mode === "multiple" },
      });
      if (!current() || target && !target.current()) {
        if (result.pdfPath) release(job.id);
        if (current()) throw "draft_target";
        return;
      }
      verified.current = { stamp, fingerprint: plan.fingerprint, target, fresh: true };
      setFeedback({ stamp, error: result.error, log: result.log, nodeId: result.nodeId, dirty });
      if (result.pdfPath) {
        setLastPdf?.({ previewId: job.id, revision: draft.revision, fingerprint: plan.fingerprint,
          ...(currentEdition ? { edition: currentEdition } : {}) });
        setPdf({ id: job.id, path: result.pdfPath, revision: draft.revision, stamp, engine: result.engine });
      } else {
        markStale();
        if (result.error) showReport?.(withCompileError(plan, result.error, result.nodeId, result.line));
      }
    } catch (cause) {
      if (!current()) return;
      verified.current = null;
      markStale();
      const [code, ...details] = String(cause).split(": ");
      const key = ["draft_database_changed", "draft_conflict"].includes(code) ? "draftPreview.changed" : `draftOutput.errors.${code}`;
      setFeedback({ stamp, error: [t(key, { defaultValue: code }), ...details].join(": ") });
    } finally {
      if (current()) { active.current = null; setBusy(false); }
    }
  }, [captureTarget, draft, enabled, mode, scope, stamp, t, setLastPdf, showReport, markStale, currentEdition]);

  useEffect(() => {
    if (!enabled || !automatic || busy || feedback?.stamp === stamp) return;
    const timer = window.setTimeout(() => void refresh(true), 850);
    return () => window.clearTimeout(timer);
  }, [enabled, automatic, busy, feedback, refresh, stamp]);

  if (!visible) return null;
  const info = feedback?.stamp === stamp ? feedback : undefined;
  const node = nodes.find(n => n.nodeId === info?.nodeId);
  const stale = pdf && (pdf.stamp !== stamp || !!info?.error);
  return <>
    <Stack gap="xs" className={styles.previewBar}>
      <Group gap="xs">
        <NativeSelect size="xs" aria-label={t("draftOutput.destination")} value={mode}
          style={{ flex: "1 1 165px", minWidth: 0 }} disabled={busy}
          data={["single", "multiple", "pdf", "insert"].map(value => ({ value, disabled: value === "insert" && !captureTarget,
            label: value === "insert" && targetTitle ? `${t("draftOutput.insert")} · ${targetTitle}` : t(`draftOutput.${value}`) }))}
          onChange={event => onMode(event.currentTarget.value as OutputMode)}/>
        <Checkbox size="xs" label={t("draftPreview.auto")} checked={automatic} disabled={!enabled || busy}
          onChange={event => {
            if (event.currentTarget.checked) void refresh(true);
            else { approved.current = null; setAutomatic(false); }
          }}/>
        {busy ? <Button size="xs" variant="default" onClick={() => {
          setAutomatic(false); approved.current = null; cancel();
        }}>{t("common.cancel")}</Button> :
          <Button data-exam-focus="pages" size="xs" leftSection={<IconRefresh size={15}/>} disabled={!enabled}
            onClick={() => void refresh(automatic)}>{t("draftPreview.refresh")}</Button>}
      </Group>
      {currentEdition && <ExamEditionSelect draft={draft} edition={currentEdition} onChange={selectEdition} disabled={busy}/>}
      <Group gap="xs" justify="space-between">
        <Text size="xs" role="status" fw={stale ? 600 : 400}>
          {busy && `${t("draftPreview.busy")} `}
          {pdf ? t(stale ? "draftPreview.stale" : "draftPreview.revision",
            { n: pdf.revision, engine: pdf.engine }) : !busy && (nodes.length ? t(mode === "insert" ? "draftPreview.buffer" : "draftPreview.hint") : t("creator.empty"))}
        </Text>
        {info?.dirty && <Text size="xs">{t("database.basket.unsaved")}</Text>}
      </Group>
      {info?.error && <Alert color="red" role="alert" p="xs">
        <Text size="sm">{info.error}</Text>
        {node && <Button variant="default" size="xs" mt="xs" maw="100%" onClick={() => onSelect(node.nodeId)}>
          {t("draftPreview.goto", { n: nodes.indexOf(node) + 1, title: node.title || t(`creator.kinds.${node.kind}`) })}
        </Button>}
      </Alert>}
      {info?.log && <details className={styles.previewLog}>
        <summary>{t("draftPreview.log")}</summary>
        <pre tabIndex={0}>{info.log}</pre>
      </details>}
    </Stack>
    {pdf && <div className={styles.pdf}>
      <Suspense fallback={<Text size="sm">{t("common.loading")}</Text>}>
        <CreatorPdfViewer pdfPath={pdf.path} documentKey={`creator:${scope}:${draft.id}:${mode}`}
          viewMemory={memory.current} onPageCount={recordPages} pdfUrl={localPdfUrl(pdf.path, pdf.revision)}/>
      </Suspense>
    </div>}
  </>;
}
