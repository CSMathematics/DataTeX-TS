import { useEffect, useId, useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { v4 as uuid } from "uuid";
import { lines } from "../../types/exerciseProfile";
import type { Resource } from "../../stores/databaseStore";
import type { DocumentNode } from "./documentDraft";
import { activityModes, mistakeKinds, validEntry, validMistakes, type Activity, type Mistake,
  type Mistakes, type MistakeSource } from "./mistakes";
import styles from "./CreatorWorkspace.module.css";

type Props = {
  scope: string;
  resource?: Resource;
  onClose: () => void;
} & ({ node: DocumentNode; exam: boolean; disabled: boolean; onApply: (value?: Mistakes) => void }
  | { node?: undefined; exam?: undefined; disabled?: undefined; onApply?: undefined });

export function MistakeEditor(props: Props) {
  const { t } = useTranslation();
  const { scope, node, resource, onClose } = props;
  const resourceId = node ? node.resource?.id : resource?.id;
  const latex = node?.latex;
  const [source, setSource] = useState<MistakeSource>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    invoke<MistakeSource>("mistake_source_cmd", { scope, resourceId, latex })
      .then(result => { if (active) setSource(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, resourceId, latex]);
  return <Modal opened size="64rem" closeOnClickOutside={false} onClose={() => !saving && onClose()}
    closeButtonProps={{ "aria-label": t("common.cancel"), disabled: saving }}
    title={`${t("mistakes.title")} · ${node?.title || resource?.title || resource?.path || t("creator.kinds.exercise")}`}>
    {failed ? <Alert color="red" role="alert">{t("mistakes.failed")}</Alert>
      : source ? <MistakeForm {...props} source={source} saving={saving} setSaving={setSaving}/>
      : <Text role="status">{t("common.loading")}</Text>}
  </Modal>;
}

function MistakeForm({ scope, node, resource, onClose, exam, disabled, onApply, source, saving, setSaving }: Props & {
  source: MistakeSource; saving: boolean; setSaving: (value: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const conceptList = useId();
  const { library, fingerprint } = source;
  const original = node ? node.mistakes : library;
  const previous = node?.mistakes?.activity;
  const stale = !!original?.entries.length && (node?.mistakes?.review || original.fingerprint !== fingerprint);
  const [entries, setEntries] = useState<Mistake[]>(() => (original?.entries ?? []).map(e =>
    stale ? { ...e, reviewed: false } : e));
  const [active, setActive] = useState(entries[0]?.id);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Activity["mode"] | "none">(previous?.mode ?? "none");
  const [language, setLanguage] = useState<Activity["language"]>(previous?.language ?? (i18n.language.startsWith("el") ? "el" : "en"));
  const [target, setTarget] = useState(previous?.partId ?? "");
  const [ids, setIds] = useState(previous?.ids ?? []);
  const [answer, setAnswer] = useState(previous?.answer ?? "");
  const [position, setPosition] = useState(previous?.position ?? 0);
  const [error, setError] = useState("");
  const current = entries.find(e => e.id === active);
  const parts = node?.questions?.parts.filter(p => p.included) ?? [];
  const activity: Activity | undefined = mode === "none" ? undefined : {
    mode, language, ids, ...(target ? { partId: target } : {}),
    ...(mode === "choice" ? { answer, position: Math.min(position, ids.length) } : {}),
  };
  const desired = { entries, fingerprint, activity };
  const invalid = entries.some(e => !validEntry(e));
  const ready = !entries.length ? !activity : validMistakes(desired, node?.questions);
  const matches = (entry: Mistake) => [entry.concept, entry.criterion, entry.wrong, t(`mistakes.${entry.kind}`)]
    .some(field => field.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const available = node && library?.entries.filter(e => !entries.some(row => row.id === e.id));

  function add(entry?: Mistake) {
    const next: Mistake = entry ? { ...entry, origin: "library", reviewed: entry.reviewed && !node?.questions }
      : { id: uuid(), origin: "manual", kind: "conceptual", reviewed: false,
        wrong: "", correct: "", explanation: "", concept: "", criterion: "" };
    setEntries([...entries, next]);
    setQuery("");
    setActive(next.id);
  }
  function update(patch: Partial<Mistake>) {
    setEntries(entries.map(e => e.id !== active ? e :
      { ...e, ...("reviewed" in patch ? {} : { reviewed: false, origin: "manual" as const }), ...patch }));
  }
  function remove() {
    const remaining = entries.filter(e => e.id !== active);
    setEntries(remaining);
    setActive(remaining[0]?.id);
    setIds(ids.filter(id => id !== active));
    if (!remaining.length) setMode("none");
  }
  async function save() {
    if (!ready || saving || disabled) return;
    if (onApply) return onApply(entries.length ? desired : undefined);
    setSaving(true);
    setError("");
    try {
      await invoke("save_exercise_mistakes_cmd", {
        scope, resourceId: resource?.id, fingerprint, entries, expected: library?.revision ?? 0,
      });
      onClose();
    } catch (cause) {
      setError(String(cause) === "mistake_conflict" ? "mistakes.conflict" : "mistakes.failed");
    } finally { setSaving(false); }
  }

  return <Stack gap="sm" style={{ overflowWrap: "anywhere" }}>
    <Text size="sm" c="dimmed">{t(node ? "mistakes.local" : "mistakes.reusable")}</Text>
    <details>
      <summary>{t("hints.source")}</summary>
      <Textarea readOnly label={t("questions.body")} value={source.body} rows={6}/>
    </details>
    {stale && <Alert color="orange" role="alert">{t("mistakes.stale")}</Alert>}
    <fieldset disabled={saving} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <div className={styles.questions}>
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600} size="sm">{t(node ? "mistakes.draft" : "mistakes.title")} · {entries.length}/32</Text>
            <Button size="xs" variant="light" disabled={entries.length >= 32} onClick={() => add()}>{t("mistakes.add")}</Button>
          </Group>
          <TextInput label={t("common.search")} placeholder={t("mistakes.search")} value={query}
            onChange={event => setQuery(event.currentTarget.value)}/>
          {!entries.length && <Text size="sm" c="dimmed">{t("mistakes.empty")}</Text>}
          <div className={styles.questionList}>
            {entries.filter(matches).map(entry => <button key={entry.id} type="button" className={styles.mistakeRow}
              aria-pressed={entry.id === active} onClick={() => setActive(entry.id)}>
              <Text component="span" size="sm" fw={600}>{entry.concept || t("mistakes.add")} · {t(`mistakes.${entry.kind}`)}</Text>
              <Text component="span" size="sm" lineClamp={2}>{entry.wrong}</Text>
              <Text component="span" size="xs">{t(!validEntry(entry) ? "mistakes.incomplete"
                : entry.reviewed ? "mistakes.ready" : "mistakes.pending")} · {entry.criterion}</Text>
            </button>)}
          </div>
          {!!available?.length && <>
            <Text fw={600} size="sm">{t("mistakes.import")}</Text>
            {library?.fingerprint !== fingerprint && <Alert color="yellow">{t("mistakes.libraryStale")}</Alert>}
            <div className={styles.questionList}>
              {available.filter(matches).map(entry => <Group key={entry.id} className={styles.questionRow} gap="xs">
                <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                  <Text size="sm" fw={600}>{entry.concept} · {entry.criterion}</Text>
                  <Text size="sm" lineClamp={2}>{entry.wrong}</Text>
                  <Text size="xs">{t(entry.reviewed ? "mistakes.ready" : "mistakes.pending")}</Text>
                </Stack>
                <Button size="xs" variant="default" disabled={library?.fingerprint !== fingerprint || entries.length >= 32}
                  onClick={() => add(entry)}>{t("mistakes.copy")}</Button>
              </Group>)}
            </div>
          </>}
        </Stack>
        {current && <Stack gap="xs">
          <NativeSelect label={t("mistakes.kind")} value={current.kind}
            data={mistakeKinds.map(value => ({ value, label: t(`mistakes.${value}`) }))}
            onChange={e => update({ kind: e.currentTarget.value as Mistake["kind"] })}/>
          {(["wrong", "correct", "explanation"] as const).map(key =>
            <Textarea key={key} label={t(`mistakes.${key}`)} value={current[key]} autosize minRows={2} maxRows={5}
              onChange={event => update({ [key]: event.currentTarget.value })}/>)}
          <TextInput label={t("mistakes.concept")} value={current.concept} list={conceptList}
            onChange={e => update({ concept: e.currentTarget.value })}/>
          <datalist id={conceptList}>{lines(resource?.metadata?.requiredConcepts).map((value, i) => <option key={i} value={value}/>)}</datalist>
          <TextInput label={t("mistakes.criterion")} value={current.criterion} placeholder={t("mistakes.criterionHelp")}
            onChange={e => update({ criterion: e.currentTarget.value })}/>
          <Group justify="space-between" gap="xs">
            <Checkbox checked={current.reviewed} disabled={!validEntry(current)} label={t("mistakes.review")}
              onChange={e => update({ reviewed: e.currentTarget.checked })}/>
            <Button color="red" variant="subtle" size="xs" onClick={remove}>{t("common.delete")}</Button>
          </Group>
        </Stack>}
      </div>
      {node && !!entries.length && <Stack mt="md" gap="xs" className={styles.questionRow}>
        <NativeSelect label={t("mistakes.activity")} value={mode}
          data={["none", ...activityModes].map(value => ({ value, label: t(`mistakes.${value}`),
            disabled: exam && value === "revision" }))}
          onChange={event => setMode(event.currentTarget.value as typeof mode)}/>
        {activity && <>
          <Text size="sm">{t(exam && mode === "revision" ? "mistakes.exam" : `mistakes.${mode}Help`)}</Text>
          <Group grow>
            <NativeSelect label={t("mistakes.language")} value={language}
              data={["el", "en"].map(value => ({ value, label: t(`creator.page.hintLanguages.${value}`) }))}
              onChange={event => setLanguage(event.currentTarget.value as Activity["language"])}/>
            {!!parts.length && <NativeSelect label={t("mistakes.target")} value={target}
              data={[{ value: "", label: t("hints.whole") }, ...parts.map((p, index) =>
                ({ value: p.partId, label: `${t("hints.part")} ${index + 1}` }))]}
              onChange={event => setTarget(event.currentTarget.value)}/>}
          </Group>
          {entries.filter(e => e.reviewed || ids.includes(e.id)).map(e =>
            <Checkbox key={e.id} checked={ids.includes(e.id)} label={`${e.wrong} · ${e.concept}${e.reviewed ? "" : ` · ${t("mistakes.pending")}`}`}
              onChange={event => setIds(event.currentTarget.checked ? [...ids, e.id] : ids.filter(id => id !== e.id))}/>)}
          {mode === "choice" && <>
            <Textarea label={t("mistakes.answer")} value={answer} onChange={event => setAnswer(event.currentTarget.value)}/>
            <NativeSelect label={t("mistakes.position")} value={Math.min(position, ids.length)}
              data={Array.from({ length: ids.length + 1 }, (_, index) => ({ value: String(index), label: String(index + 1) }))}
              onChange={event => setPosition(Number(event.currentTarget.value))}/>
          </>}
        </>}
      </Stack>}
    </fieldset>
    {!ready && <Text role="alert" size="sm" c="var(--mantine-color-error)">
      {t(invalid ? "mistakes.invalid" : "mistakes.selectReviewed")}
    </Text>}
    {error && <Alert color="red" role="alert">{t(error)}</Alert>}
    <Group justify="flex-end" className={styles.settingsActions}>
      <Button variant="default" disabled={saving} onClick={onClose}>{t("common.cancel")}</Button>
      <Button loading={saving} disabled={disabled || !ready || (!entries.length && !original?.entries.length)}
        onClick={() => void save()}>{t(node ? "mistakes.saveDraft" : "mistakes.saveLibrary")}</Button>
    </Group>
  </Stack>;
}
