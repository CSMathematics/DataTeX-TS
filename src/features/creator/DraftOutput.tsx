import { Suspense, useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { v4 as uuid } from "uuid";
import { useTranslation } from "react-i18next";
import { localPdfUrl } from "../../hooks/usePdfState";
import type { DraftTarget } from "../../services/basketEditor";
import type { TextEdit } from "../../services/packageStudioService";
import type { Collection } from "../../stores/databaseStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { composeDraft, compositionInputs, draftRequest, inputSummary, withCompileError, type Composition } from "./CompositionReport";
import type { DocumentDraft } from "./documentDraft";
import { CreatorPdfViewer, type LastPdf } from "./DraftPreview";
import { ExamEditionSelect } from "./ExamEditionSelect";
import { activeEdition as editionOf, defaultOutputName, type ExamEdition } from "./examOutputs";

export type OutputHost = {
  collections?: Collection[];
  targetTitle?: string;
  captureTarget?: () => DraftTarget;
  onCreated?: (path: string) => void;
  onRegistered?: () => void;
};

type Props = OutputHost & {
  mode?: OutputMode;
  edition?: ExamEdition;
  onMode?: (value: OutputMode) => void;
  onEdition?: (edition: ExamEdition) => void;
  scope: string;
  draft: DocumentDraft;
  disabled: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
  showReport: (report?: Composition) => void;
  onPdf?: (pdf: LastPdf) => void;
  onClose: () => void;
};

export type OutputMode = "insert" | "single" | "multiple" | "pdf";
type Result = { mode: "insert"; setup: TextEdit | null; body: string } | { mode: "saved"; path: string }
  | { mode: "pdf"; path: string | null; pages?: number; error: string | null; log: string };
const join = (dir: string, name: string) => dir.replace(/[/\\]$/, "") + (dir.includes("\\") ? "\\" : "/") + name;

export function SavedPdf({ path, revision, onClose }: { path: string; revision: number; onClose: () => void }) {
  const { t } = useTranslation();
  return <Modal opened fullScreen title={path} onClose={onClose}
    closeButtonProps={{ "aria-label": t("common.close") }} styles={{ title: { overflowWrap: "anywhere" } }}>
    <div style={{ position: "relative", height: "calc(100dvh - 100px)", overflow: "hidden" }}>
      <Suspense fallback={<Text>{t("common.loading")}</Text>}>
        <CreatorPdfViewer pdfPath={path} pdfUrl={localPdfUrl(path, revision)}/>
      </Suspense>
    </div>
  </Modal>;
}

export function DraftOutput({ scope, draft, disabled, run, showReport, onPdf, onClose, collections = [],
  targetTitle, captureTarget, onCreated, onRegistered, mode: selectedMode, onMode,
  edition, onEdition }: Props) {
  const { t } = useTranslation();
  const [localMode, setMode] = useState<OutputMode>(captureTarget ? "insert" : "single");
  const mode = selectedMode ?? localMode;
  const [localEdition, setLocalEdition] = useState<ExamEdition>("student");
  const currentEdition = editionOf(draft, edition ?? localEdition);
  function changeEdition(value: ExamEdition) {
    if (edition === undefined) setLocalEdition(value);
    onEdition?.(value);
  }
  const defaultName = defaultOutputName(draft, currentEdition, t);
  const [name, setName] = useState(defaultName);
  const editedName = useRef(false);
  useEffect(() => {
    if (!editedName.current) setName(defaultName);
  }, [defaultName]);
  const [selected, setSelected] = useState<string | null>(collections.length === 1 ? collections[0].name : null);
  const [error, setError] = useState("");
  const [openEditor, setOpenEditor] = useState(true);
  const [savedPath, setSavedPath] = useState("");
  const [viewPdf, setViewPdf] = useState(false);
  const [log, setLog] = useState("");
  const [building, setBuilding] = useState(false);
  const active = useRef<string | null>(null);
  useEffect(() => () => {
    if (active.current) void invoke("stop_compile", { compilationId: active.current }).catch(() => undefined);
  }, []);
  const collection = collections.find(c => c.name === selected);
  const filename = name.trim().replace(mode === "pdf" ? /\.(tex|pdf)$/i : /\.tex$/i, "");
  const valid = mode === "insert" ? !!captureTarget : (mode === "pdf" || !!collection) && !!filename &&
    !/[\\/:*?"<>|\r\n]/.test(filename) && !/^\.+$/.test(filename);

  function reset() {
    setError("");
    setSavedPath("");
    setLog("");
  }

  async function submit() {
    reset();
    const target = mode === "insert" ? captureTarget?.() : undefined;
    if (mode === "insert" && !target) throw "draft_target";
    const plan = await composeDraft(scope, draft, currentEdition);
    showReport(plan);
    if (plan.blocked) throw "draft_blocked";
    const tabs = useTabsStore.getState();
    const paths = compositionInputs(plan);
    const dirty = paths.some(path => tabs.getTabById(path)?.isDirty);
    const warnings = [...new Set(plan.diagnostics.map(d => `${t(`composition.problem.${d.code}`)}: ${d.detail}`))];
    if (dirty) warnings.unshift(t("database.basket.unsaved"));
    if (warnings.length && !await ask(`${warnings.slice(0, 8).join("\n")}\n\n${t("draftOutput.proceed", { n: warnings.length })}`,
      { kind: "warning" })) return;

    let destination;
    if (target) {
      destination = target.destination;
    } else if (collection && mode === "multiple") {
      const parent = await open({ directory: true, multiple: false, defaultPath: collection.path || undefined,
        title: t("draftOutput.parent", { name: filename }) });
      if (!parent) return;
      destination = { mode, folder: join(parent, filename), collection: collection.name };
    } else if (mode === "pdf" || (collection && mode === "single")) {
      const ext = mode === "pdf" ? "pdf" : "tex";
      const file = `${filename}.${ext}`;
      const path = await save({ defaultPath: collection?.path ? join(collection.path, file) : file,
        filters: [{ name: mode === "pdf" ? "PDF" : "LaTeX", extensions: [ext] }] });
      if (!path) return;
      const output = path.toLowerCase().endsWith(`.${ext}`) ? path : `${path}.${ext}`;
      destination = mode === "pdf" ? { mode, path: output, trusted: true, compilationId: uuid() }
        : { mode, path: output, collection: collection!.name };
    } else return;

    const rightsConfirmed = mode === "multiple" || mode === "pdf";
    if (rightsConfirmed) {
      const font = draft.settings?.font || plan.definitions?.setmainfont;
      const review = [mode === "pdf" && t("draftPreview.trust", { title: draft.title }),
        inputSummary(paths), font, t("draftOutput.rights")].filter(Boolean).join("\n\n");
      if (!await ask(review, { kind: "warning" })) return;
    }
    if ("compilationId" in destination && destination.compilationId) {
      active.current = destination.compilationId;
      setBuilding(true);
    }
    let result: Result;
    try {
      result = await invoke<Result>("draft_output_cmd", {
        request: { ...draftRequest(scope, draft, currentEdition), fingerprint: plan.fingerprint, destination, rightsConfirmed },
      });
    } finally {
      active.current = null;
      setBuilding(false);
    }
    if (result.mode === "insert" && target) {
      if (result.setup || target.destination.start !== target.destination.end) {
        const changes = result.setup ? `\n\n${t("draftOutput.setup")}\n${result.setup.replacement}` : "";
        if (!await ask(t("draftOutput.confirm", { path: target.destination.path }) + changes, { kind: "warning" })) return;
        if ((await composeDraft(scope, draft, currentEdition)).fingerprint !== plan.fingerprint) throw "draft_sources_changed";
      }
      if (!target.apply(result.body, result.setup)) throw "draft_target";
      onClose();
    } else if (result.mode === "pdf") {
      setLog(result.log);
      if (result.path) {
        setSavedPath(result.path);
        onPdf?.({ exportedPath: result.path, pages: result.pages, revision: draft.revision, fingerprint: plan.fingerprint,
          ...(currentEdition ? { edition: currentEdition } : {}) });
      } else {
        const message = result.error || t("draftOutput.errors.draft_incomplete");
        setError(message);
        if (draft.type === "exam") showReport(withCompileError(plan, message));
      }
    } else if (result.mode === "saved") {
      onRegistered?.();
      if (openEditor && onCreated) {
        onClose();
        onCreated(result.path);
      } else setSavedPath(result.path);
    }
  }

  return <Stack gap="xs">
    <ExamEditionSelect draft={draft} edition={currentEdition} onChange={changeEdition} disabled={disabled}/>
    <Select label={t("draftOutput.destination")} value={mode} disabled={disabled} allowDeselect={false}
      data={[
        { value: "insert", label: t("draftOutput.insert"), disabled: !captureTarget },
        { value: "single", label: t("draftOutput.single") },
        { value: "pdf", label: t("draftOutput.pdf") },
        { value: "multiple", label: t("draftOutput.multiple") },
      ]} onChange={value => {
        if (value) (onMode ?? setMode)(value as OutputMode);
        reset();
      }}/>
    {mode === "insert" ? <Text size="sm" style={{ overflowWrap: "anywhere" }}>
      {targetTitle ? t("draftOutput.target", { title: targetTitle }) : t("database.basket.noTarget")}
      {draft.settings && ` ${t("creator.page.insertHint")}`}
    </Text> : <>
      <Group gap="xs" align="end">
        <TextInput style={{ flex: "1 1 210px" }} label={t(mode === "multiple" ? "draftOutput.folder" : "database.basket.newDoc.name")}
            value={name} disabled={disabled} onChange={e => { editedName.current = true; setName(e.currentTarget.value); reset(); }}/>
        {mode !== "pdf" && <Select style={{ flex: "1 1 210px" }} label={t("draftOutput.collection")} data={collections.map(c => c.name)} searchable
          value={collection?.name ?? null} onChange={value => { setSelected(value); reset(); }} disabled={disabled} allowDeselect={false}/>}
      </Group>
      {mode === "pdf" ? <Text size="sm">{t("draftOutput.pdfHint")}</Text> : <>
        <Text size="sm">{t(mode === "single" ? "draftOutput.link" : "draftOutput.copy")} {t("draftOutput.unchecked")}</Text>
        {onCreated && <Checkbox label={t("draftOutput.openEditor")} checked={openEditor} disabled={disabled}
          onChange={event => setOpenEditor(event.currentTarget.checked)}/>}
      </>}
    </>}
    {savedPath && <Alert color="green" role="status" style={{ overflowWrap: "anywhere" }}>
      {t("draftOutput.saved", { path: savedPath })}
      {mode === "pdf" && <Button size="xs" variant="default" ml="xs" onClick={() => setViewPdf(true)}>
        {t("draftOutput.openPdf")}
      </Button>}
    </Alert>}
    {viewPdf && savedPath && <SavedPdf path={savedPath} revision={draft.revision} onClose={() => setViewPdf(false)}/>}
    {error && <Alert color="red" role="alert" style={{ overflowWrap: "anywhere" }}>{error}</Alert>}
    {log && <details><summary style={{ cursor: "pointer" }}>{t("draftPreview.log")}</summary>
      <Text component="pre" size="xs" mah={220} tabIndex={0} style={{ overflow: "auto", whiteSpace: "pre-wrap" }}>{log}</Text>
    </details>}
    {building ? <Group justify="space-between">
      <Text role="status" size="sm">{t("draftPreview.busy")}</Text>
      <Button variant="default" onClick={() => void invoke("stop_compile", { compilationId: active.current })
        .catch(cause => setError(String(cause)))}>{t("common.cancel")}</Button>
    </Group> : <Button disabled={disabled || !valid} onClick={() => run(async () => {
      try { await submit(); }
      catch (cause) {
        const message = String(cause);
        if (message === "Compilation stopped by user") return;
        if (message === "draft_conflict" || message === "draft_database_changed") throw cause;
        if (message === "draft_sources_changed") showReport(undefined);
        const [code, ...details] = message.split(": ");
        setError(t(`draftOutput.errors.${code}`, { defaultValue: code }) +
          (details.length ? `: ${details.join(": ")}` : ""));
      }
    })}>{t(`draftOutput.action.${mode}`)}</Button>}
  </Stack>;
}
