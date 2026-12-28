import { useState } from "react";
import { Alert, Button, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import type { DraftTarget } from "../../services/basketEditor";
import type { TextEdit } from "../../services/packageStudioService";
import type { Collection } from "../../stores/databaseStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { composeDraft, draftRequest, type Composition } from "./CompositionReport";
import type { DocumentDraft } from "./documentDraft";

export type OutputHost = {
  collections?: Collection[];
  targetTitle?: string;
  captureTarget?: () => DraftTarget;
  onCreated?: (path: string) => void;
};

type Props = OutputHost & {
  scope: string;
  draft: DocumentDraft;
  disabled: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
  showReport: (report?: Composition) => void;
  onClose: () => void;
};

type Mode = "insert" | "single" | "multiple";
type Result = { mode: "insert"; setup: TextEdit | null; body: string } | { mode: "saved"; path: string };
const join = (dir: string, name: string) => dir.replace(/[/\\]$/, "") + (dir.includes("\\") ? "\\" : "/") + name;

export function DraftOutput({ scope, draft, disabled, run, showReport, onClose, collections = [],
  targetTitle, captureTarget, onCreated }: Props) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>(captureTarget ? "insert" : "single");
  const [name, setName] = useState(draft.title.replace(/[\\/:*?"<>|\r\n]/g, "-"));
  const [selected, setSelected] = useState<string | null>(collections.length === 1 ? collections[0].name : null);
  const [error, setError] = useState("");
  const collection = collections.find(c => c.name === selected);
  const filename = name.trim().replace(/\.tex$/i, "");
  const valid = mode === "insert" ? !!captureTarget : !!collection && !!filename &&
    !/[\\/:*?"<>|\r\n]/.test(filename) && !/^\.+$/.test(filename);

  async function submit() {
    setError("");
    const target = mode === "insert" ? captureTarget?.() : undefined;
    if (mode === "insert" && !target) throw "draft_target";
    const plan = await composeDraft(scope, draft);
    showReport(plan);
    if (plan.blocked) throw "draft_blocked";
    const tabs = useTabsStore.getState();
    const dirty = [...plan.parts, ...plan.dependencies].some(p => p.path && tabs.getTabById(p.path)?.isDirty);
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
    } else if (collection && mode === "single") {
      const file = `${filename}.tex`;
      const path = await save({ defaultPath: collection.path ? join(collection.path, file) : file,
        filters: [{ name: "LaTeX", extensions: ["tex"] }] });
      if (!path) return;
      destination = { mode, path: /\.tex$/i.test(path) ? path : `${path}.tex`, collection: collection.name };
    } else return;

    const result = await invoke<Result>("draft_output_cmd", {
      request: { ...draftRequest(scope, draft), fingerprint: plan.fingerprint, destination },
    });
    if (result.mode === "insert" && target) {
      if (result.setup || target.destination.start !== target.destination.end) {
        const changes = result.setup ? `\n\n${t("draftOutput.setup")}\n${result.setup.replacement}` : "";
        if (!await ask(t("draftOutput.confirm", { path: target.destination.path }) + changes, { kind: "warning" })) return;
        if ((await composeDraft(scope, draft)).fingerprint !== plan.fingerprint) throw "draft_sources_changed";
      }
      if (!target.apply(result.body, result.setup)) throw "draft_target";
      onClose();
    } else if (result.mode === "saved") {
      onClose();
      onCreated?.(result.path);
    }
  }

  return <Stack gap="xs">
    <Select label={t("draftOutput.destination")} value={mode} disabled={disabled} allowDeselect={false}
      data={[
        { value: "insert", label: t("draftOutput.insert"), disabled: !captureTarget },
        { value: "single", label: t("draftOutput.single") },
        { value: "multiple", label: t("draftOutput.multiple") },
      ]} onChange={value => { setMode(value as Mode); setError(""); }}/>
    {mode === "insert" ? <Text size="sm" style={{ overflowWrap: "anywhere" }}>
      {targetTitle ? t("draftOutput.target", { title: targetTitle }) : t("database.basket.noTarget")}
      {draft.settings && ` ${t("creator.page.insertHint")}`}
    </Text> : <>
      <Group gap="xs" align="end">
        <TextInput style={{ flex: "1 1 210px" }} label={t(mode === "single" ? "database.basket.newDoc.name" : "draftOutput.folder")}
          value={name} disabled={disabled} onChange={e => setName(e.currentTarget.value)}/>
        <Select style={{ flex: "1 1 210px" }} label={t("draftOutput.collection")} data={collections.map(c => c.name)} searchable
          value={collection?.name ?? null} onChange={setSelected} disabled={disabled} allowDeselect={false}/>
      </Group>
      <Text size="sm">{t(mode === "single" ? "draftOutput.link" : "draftOutput.copy")} {t("draftOutput.unchecked")}</Text>
    </>}
    {error && <Alert color="red" role="alert" style={{ overflowWrap: "anywhere" }}>{error}</Alert>}
    <Button disabled={disabled || !valid} onClick={() => run(async () => {
      try { await submit(); }
      catch (cause) {
        const message = String(cause);
        if (message === "draft_conflict" || message === "draft_database_changed") throw cause;
        if (message === "draft_sources_changed") showReport(undefined);
        const [code, ...details] = message.split(": ");
        setError(t(`draftOutput.errors.${code}`, { defaultValue: code }) +
          (details.length ? `: ${details.join(": ")}` : ""));
      }
    })}>{t(`draftOutput.action.${mode}`)}</Button>
  </Stack>;
}
