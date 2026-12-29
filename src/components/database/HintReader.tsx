import { useEffect, useState, type Ref } from "react";
import { Alert, Button, Group, Stack, Text, Textarea } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import type { Resource } from "../../stores/databaseStore";
import { cleanLevels, hintLevelKeys, validLevels, type HintSource } from "../../features/creator/hints";
import styles from "./Basket.module.css";

function useHintSource(scope: string, resourceId: string, open: boolean) {
  const [source, setSource] = useState<HintSource>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setSource(undefined);
    setError("");
    setLoading(false);
    setRetry(0);
  }, [open, scope, resourceId]);
  useEffect(() => {
    if (!open || source || loading) return;
    let active = true;
    setLoading(true);
    setError("");
    invoke<HintSource>("hint_source_cmd", { scope, resourceId, latex: null })
      .then(result => { if (active) setSource(result); })
      .catch(() => { if (active) setError("hints.failed"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // `retry` retries only the failed request; loading/source prevent duplicates.
  }, [open, source, retry, scope, resourceId]);
  return { source, loading, error, retry: () => setRetry(value => value + 1), setSource };
}

function MarkdownHint({ text }: { text: string }) {
  return <div className={styles.hintText}>
    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}>
      {text}
    </ReactMarkdown>
  </div>;
}

export function HintReader({ scope, resource, expanded, buttonRef }: {
  scope: string; resource: Resource; expanded?: boolean; buttonRef?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { source, loading, error, retry, setSource } = useHintSource(scope, resource.id, open || !!expanded);
  const [revealed, setRevealed] = useState(0);
  const [editing, setEditing] = useState(false);
  const [levels, setLevels] = useState<[string, string, string]>(["", "", ""]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    setOpen(false);
    setRevealed(0);
    setEditing(false);
    setSaveError("");
  }, [resource.id, scope]);

  const library = source?.library;
  const current = library && source && library.fingerprint === source.fingerprint && validLevels(library.levels)
    ? library.levels : [];
  const stale = !!library && library.levels.length > 0 && !!source && library.fingerprint !== source.fingerprint;

  function beginEdit() {
    const values = library?.levels ?? [];
    setLevels([values[0] ?? "", values[1] ?? "", values[2] ?? ""]);
    setSaveError("");
    setEditing(true);
    setRevealed(0);
  }
  async function persist(clear = false) {
    if (!source || !scope) return;
    const hasText = levels.some(level => level.trim());
    const clean = cleanLevels(levels);
    if (!clear && hasText && !clean) return;
    setSaving(true);
    setSaveError("");
    try {
      await invoke("save_exercise_hints_cmd", {
        scope, resourceId: resource.id, fingerprint: source.fingerprint,
        levels: clear || !hasText ? [] : clean!, expected: library?.revision ?? 0,
      });
      const fresh = await invoke<HintSource>("hint_source_cmd", { scope, resourceId: resource.id, latex: null });
      setSource(fresh);
      setEditing(false);
      setRevealed(0);
    } catch (cause) {
      const code = String(cause);
      setSaveError(t(code === "hint_conflict" ? "hints.conflict" : code === "invalid_draft" ? "hints.invalid" : "hints.saveFailed"));
    } finally { setSaving(false); }
  }

  const hasText = levels.some(level => level.trim());
  const clean = cleanLevels(levels);
  const canSave = !saving && (!hasText || clean !== null);

  return <div className={styles.hints}>
    {!expanded && <Button ref={buttonRef} size="compact-sm" variant="subtle" aria-expanded={open} aria-controls={`hints-${resource.id}`}
      onClick={() => setOpen(value => !value)}>{t("hints.reading")}</Button>}
    {(open || expanded) && <div id={expanded ? undefined : `hints-${resource.id}`} className={styles.hintsPanel}>
      {loading && !source ? <Text size="sm" role="status">{t("common.loading")}</Text> : null}
      {error && !source ? <Alert color="red" role="alert" p="xs">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t(error)}</Text>
          <Button size="compact-xs" variant="default" onClick={retry}>{t("hints.retry")}</Button>
        </Stack>
      </Alert> : null}
      {source ? <>
        {stale && <Alert color="orange" role="alert" p="xs"><Text size="sm">{t("hints.readingStale")}</Text></Alert>}
        {editing ? <Stack gap="xs">
          {hintLevelKeys.map((key, index) => <Textarea key={key}
            label={t(`hints.${key}`)} description={t(`hints.${key}Help`)} value={levels[index]}
            autosize minRows={2} maxRows={4} spellCheck={false}
            onChange={event => {
              const next = [...levels] as [string, string, string];
              next[index] = event.currentTarget.value;
              setLevels(next);
              setSaveError("");
            }}/>)}
          {(hasText && !clean || saveError) && <Text size="sm" role="alert" c="var(--mantine-color-error)">
            {saveError || t("hints.invalid")}
          </Text>}
          <Group gap="xs">
            <Button size="xs" disabled={!canSave || !clean && hasText} loading={saving}
              onClick={() => void persist()}>{t("hints.save")}</Button>
            <Button size="xs" variant="default" disabled={saving} onClick={() => {
              setEditing(false); setSaveError("");
            }}>{t("common.cancel")}</Button>
            {!!library?.levels.length && <Button size="xs" variant="subtle" color="red" disabled={saving}
              onClick={() => void persist(true)}>{t("hints.remove")}</Button>}
          </Group>
        </Stack> : <Stack gap="xs">
          {!stale && current.length === 0 && <Text size="sm" c="dimmed">{t("hints.none")}</Text>}
          {!stale && current.slice(0, revealed).map((text, index) => <div key={index} className={styles.hintLevel}>
            <Text size="sm" fw={600}>{t(`hints.${hintLevelKeys[index]}`)}</Text>
            <MarkdownHint text={text}/>
          </div>)}
          <Group gap="xs">
            {!stale && revealed < current.length && <Button size="compact-sm" variant="light"
              onClick={() => setRevealed(value => value + 1)}>
              {t("hints.reveal", { level: t(`hints.${hintLevelKeys[revealed]}`) })}
            </Button>}
            {revealed > 0 && <Button size="compact-sm" variant="subtle"
              onClick={() => setRevealed(0)}>{t("hints.hide")}</Button>}
            <Button size="compact-sm" variant="default" onClick={beginEdit}>{t("hints.edit")}</Button>
          </Group>
        </Stack>}
      </> : null}
    </div>}
  </div>;
}
