import { useEffect, useState } from "react";
import { Alert, Button, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import type { DocumentNode } from "./documentDraft";
import { hintLevelKeys, hintTargets, buildHints, cleanLevels, validLevels, type HintOrigin, type HintSource, type Hints } from "./hints";
import styles from "./CreatorWorkspace.module.css";

type Row = { key: string; partId?: string; levels: [string, string, string]; origin: HintOrigin };

function pad(levels: readonly string[]): [string, string, string] {
  return [levels[0] ?? "", levels[1] ?? "", levels[2] ?? ""];
}

function initial(node: DocumentNode): Row[] {
  return hintTargets(node.hints, node.questions).map(target => ({
    key: target.key, partId: target.partId, levels: pad(target.levels), origin: target.origin,
  }));
}

function InvalidLabel({ row, partNumber, t }: { row: Row; partNumber: number; t: (key: string) => string }) {
  const invalid = row.levels.some(level => level.trim()) && !cleanLevels(row.levels);
  if (!invalid) return null;
  return <Text size="xs" c="var(--mantine-color-error)">{t("hints.invalid")} · {partNumber}</Text>;
}

export function HintEditor({ scope, node, disabled, onCancel, onApply }: {
  scope: string; node: DocumentNode; disabled: boolean; onCancel: () => void; onApply: (hints?: Hints) => void;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<HintSource>();
  const [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => initial(node));
  const [loaded, setLoaded] = useState(false);
  const resourceId = node.resource?.id;
  const latex = node.latex;
  useEffect(() => {
    let active = true;
    invoke<HintSource>("hint_source_cmd", { scope, resourceId, latex })
      .then(result => { if (active) { setSource(result); setLoaded(true); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, resourceId, latex]);

  const fingerprint = source?.fingerprint;
  const stale = !!node.hints && (!fingerprint || node.hints.review || node.hints.fingerprint !== fingerprint);
  const library = source?.library;
  const libraryCurrent = !!library && library.fingerprint === fingerprint && validLevels(library.levels);
  const invalid = rows.some(row => row.levels.some(level => level.trim()) && !cleanLevels(row.levels));
  const hasText = rows.some(row => row.levels.some(level => level.trim()));

  function update(index: number, value: number, text: string) {
    setRows(current => current.map((row, i) => {
      if (i !== index) return row;
      const levels = [...row.levels] as [string, string, string];
      levels[value] = text;
      return { ...row, levels, origin: "manual" };
    }));
  }
  function importLibrary() {
    if (!library || !libraryCurrent) return;
    setRows(current => current.map((row, index) => index === 0
      ? { ...row, levels: pad(library.levels), origin: "library" } : row));
  }

  const desired = source && !invalid
    ? buildHints(source.fingerprint, rows.filter(row => row.levels.some(level => level.trim()))
      .map(row => ({ ...(row.partId ? { partId: row.partId } : {}), origin: row.origin, levels: row.levels })))
    : undefined;
  const unchanged = !stale && JSON.stringify(node.hints) === JSON.stringify(desired);
  const canSave = loaded && !!source && !failed && !disabled && !invalid;

  return <Modal opened size="68rem" title={`${t("hints.title")} · ${node.title || t("creator.kinds.exercise")}`}
    onClose={onCancel} closeOnClickOutside={false} closeButtonProps={{ "aria-label": t("common.cancel") }}>
    {failed ? <Alert color="red" role="alert">{t("hints.failed")}</Alert>
      : !source ? <Text role="status">{t("common.loading")}</Text>
      : <Stack gap="md" style={{ overflowWrap: "anywhere" }}>
        <Text size="sm" c="dimmed">{t("hints.private")}</Text>
        {stale && <Alert color="orange" role="alert">{t("hints.stale")}</Alert>}
        {!libraryCurrent && library && library.levels.length > 0 && <Alert color="yellow">
          {t("hints.libraryStale")}
        </Alert>}
        <div className={styles.questions}>
          <Stack gap="sm">
            <details>
              <summary>{t("hints.source")}</summary>
              <Textarea mt="xs" label={t("questions.body")} value={source.body} readOnly rows={8} spellCheck={false}/>
            </details>
            {library && library.levels.length > 0 ? <Stack gap="xs">
              <Text size="sm" fw={600}>{t("hints.library")}</Text>
              <Text size="xs" c="dimmed">{t("hints.libraryInfo")}</Text>
              <Button variant="light" disabled={!libraryCurrent || disabled} onClick={importLibrary}>
                {t("hints.importLibrary")}
              </Button>
            </Stack> : <Text size="sm" c="dimmed">{t("hints.noLibrary")}</Text>}
          </Stack>
          <Stack gap="sm" className={styles.hintTargets}>
            {rows.map((row, index) => <Stack key={row.key || "whole"} gap="xs" className={styles.questionRow}>
              <Text fw={600} size="sm">{row.partId ? `${t("hints.part")} ${index}` : t("hints.whole")}</Text>
              {hintLevelKeys.map((key, level) => <Textarea key={key}
                label={t(`hints.${key}`)} description={t(`hints.${key}Help`)} value={row.levels[level]}
                autosize minRows={2} maxRows={5} spellCheck={false}
                onChange={event => update(index, level, event.currentTarget.value)}/>)}
              <InvalidLabel row={row} partNumber={index} t={t}/>
            </Stack>)}
            {!hasText && <Text size="sm" c="dimmed">{t("hints.empty")}</Text>}
            {invalid && <Text role="alert" size="sm" c="var(--mantine-color-error)">{t("hints.invalid")}</Text>}
          </Stack>
        </div>
        <Group justify="flex-end" className={styles.settingsActions}>
          <Button variant="default" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button disabled={!canSave} onClick={() => unchanged ? onCancel() : onApply(desired)}>
            {t(stale ? "hints.confirmSave" : "common.save")}
          </Button>
        </Group>
      </Stack>}
  </Modal>;
}
