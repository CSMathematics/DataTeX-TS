import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { MethodFields } from "../../components/workspace/MethodFields";
import type { Resource } from "../../stores/databaseStore";
import type { DocumentNode } from "./documentDraft";
import { readSnapshot } from "./draftStorage";
import {
  available, cleanMethod, currentMethod, loadAnswers, methodError, newMethod, preferred, validAnswers,
  type AnswerCatalog, type AnswerMethod, type AnswerOption, type Answers,
} from "./answers";
import styles from "./CreatorWorkspace.module.css";

type Props = {
  scope: string;
  node: DocumentNode;
  resources: Resource[];
  disabled: boolean;
  onCancel: () => void;
  onApply: (answers: Answers) => void;
};

function PreviousAnswer({ scope, hash }: { scope: string; hash: string }) {
  const { t } = useTranslation();
  const [text, setText] = useState<string>();
  return text === undefined
    ? <Button size="xs" variant="default" onClick={() => readSnapshot(scope, hash)
      .then(setText).catch(() => setText(t("answers.noSnapshot")))}>{t("answers.previous")}</Button>
    : <Textarea label={t("answers.previous")} value={text} readOnly rows={4}/>;
}

export function AnswerEditor(props: Props) {
  const { scope, node, onCancel } = props;
  const { t } = useTranslation();
  const [catalog, setCatalog] = useState<AnswerCatalog>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    loadAnswers(scope, node, node.answers?.methods ?? [], node.resource?.id)
      .then(data => { if (active) setCatalog(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, node]);
  return <Modal opened size="68rem" title={`${t("answers.title")} · ${node.title || t(`creator.kinds.${node.kind}`)}`}
    onClose={onCancel} closeOnClickOutside={false} closeButtonProps={{ "aria-label": t("common.cancel") }}>
    {failed ? <Alert color="red">{t("answers.failed")}</Alert>
      : catalog ? <Methods {...props} initial={catalog}/> : <Text role="status">{t("common.loading")}</Text>}
  </Modal>;
}

function Methods({ scope, node, resources, disabled, onCancel, onApply, initial }: Props & { initial: AnswerCatalog }) {
  const { t } = useTranslation();
  const [catalog, setCatalog] = useState(initial);
  const [owner, setOwner] = useState(node.resource?.id);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [methods, setMethods] = useState(() => {
    const suggested = preferred(node, initial);
    return node.answers?.methods ?? (suggested ? [newMethod(suggested)] : []);
  });
  const { items, sourceHash, source } = catalog;
  const candidates = items.filter(item => item.ownerId === owner);
  const owners = resources.filter(r => r.kind === "file" && /\.tex$/i.test(r.path))
    .map(r => ({ value: r.id, label: r.title ? `${r.title} · ${r.path}` : r.path }));
  if (node.resource && !owners.some(o => o.value === node.resource?.id)) {
    owners.unshift({ value: node.resource.id, label: node.resource.path });
  }
  const stale = node.answers?.review || (node.answers?.methods.length && node.answers.sourceHash !== sourceHash)
    || initial.sourceHash !== sourceHash;
  const invalid = methods.some(m => methodError(m) || !currentMethod(m, items));
  const next = { sourceHash: sourceHash ?? node.answers?.sourceHash ?? "", methods: methods.map(cleanMethod) };
  const unchanged = node.answers && !node.answers.review && node.answers.sourceHash === next.sourceHash
    && JSON.stringify(node.answers.methods) === JSON.stringify(next.methods);
  const canSave = !disabled && !busy && !failed && !invalid && (!!sourceHash || !methods.length)
    && validAnswers(next, node.questions);

  async function changeOwner(id: string) {
    setBusy(true);
    setFailed(false);
    try {
      setCatalog(await loadAnswers(scope, node, methods, id));
      setOwner(id);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  function remove(id: string) {
    setMethods(methods.filter(m => m.id !== id));
  }
  function label(item: AnswerOption) {
    return `${t(`solution.${item.kind}`)} ${item.number}${item.title ? ` · ${item.title}` : ""}`;
  }

  return <Stack style={{ overflowWrap: "anywhere" }}>
    <Text size="sm" c="dimmed">{t("answers.private")}</Text>
    {!sourceHash && <Alert color="orange">{t("answers.noSource")}</Alert>}
    {!!stale && <Alert color="orange" role="alert">{t("answers.stale")}</Alert>}
    <div className={styles.questions}>
      <Stack gap="sm">
        {source && <Textarea label={t("questions.body")} value={source} readOnly rows={6} spellCheck={false}/>}
        <Select searchable label={t("answers.owner")} description={t("answers.manual")}
          data={owners} value={owner ?? null} disabled={busy} limit={50} allowDeselect={false}
          onChange={id => { if (id) void changeOwner(id); }}/>
        {failed && <Alert color="red">{t("answers.failed")}</Alert>}
        {busy ? <Text role="status">{t("common.loading")}</Text> : !candidates.length
          ? <Text size="sm" c="dimmed">{t("answers.empty")}</Text>
          : <Stack gap="xs" className={styles.questionList}>
            {candidates.map(item => {
              const checked = methods.some(m => m.id === item.id);
              const status = item.archived ? "solution.archived" : !item.finalized ? "solution.draft"
                : !available(item) ? "answers.unavailable" : item.preferred ? "solution.preferred" : "solution.final";
              return <Checkbox key={item.id} label={label(item)} checked={checked}
                description={[t(status), typeof item.metadata.solutionMethod === "string" && item.metadata.solutionMethod]
                  .filter(Boolean).join(" · ")}
                disabled={!checked && (!available(item) || methods.length >= 32)}
                onChange={() => checked ? remove(item.id) : setMethods([...methods, newMethod(item)])}/>;
            })}
          </Stack>}
        <Button variant="light" disabled={busy || methods.length >= 32}
          onClick={() => setMethods([...methods, newMethod()])}>{t("answers.addShort")}</Button>
      </Stack>
      <Stack gap="xs">
        <Text fw={600} size="sm" aria-live="polite">{t("answers.selected")} · {methods.length}/32</Text>
        {!methods.length && <Text size="sm" c="dimmed">{t("answers.none")}</Text>}
        {methods.map((method, index) => {
          const item = items.find(row => row.id === method.id);
          const changed = !currentMethod(method, items);
          const replace = (value: AnswerMethod) => setMethods(methods.map(m => m === method ? value : m));
          return <Stack key={method.id} gap="xs" className={styles.questionRow}>
            <Group gap="xs" justify="space-between">
              <Text fw={500} size="sm">{index + 1}. {method.kind === "short" ? t("answers.short")
                : item ? label(item) : method.solutionMethod || t(`solution.${method.kind}`)}</Text>
              <Button size="compact-xs" color="red" variant="subtle" disabled={busy}
                onClick={() => remove(method.id)}>{t("database.basket.remove")}</Button>
            </Group>
            {method.kind === "short" ? <Textarea label={t("answers.short")} required value={method.text}
              autosize minRows={2} maxRows={8} maxLength={4000} onChange={e => replace({ ...method, text: e.currentTarget.value })}/>
              : <>
                {item?.path && <Text size="xs" c="dimmed">{item.path}</Text>}
                {item?.content && <Textarea label={t("solution.editor")} value={item.content} readOnly rows={5}/>}
                {changed && <>
                  <Alert color="orange" role="alert">{t("answers.changed")}</Alert>
                  <PreviousAnswer key={method.hash} scope={scope} hash={method.hash}/>
                  {item && available(item) && <Button variant="light" disabled={busy}
                    onClick={() => replace({ ...method, ownerId: item.ownerId, hash: item.hash!, kind: item.kind })}>
                    {t("answers.accept")}
                  </Button>}
                </>}
              </>}
            {node.questions && <NativeSelect label={t("answers.target")} value={method.partId ?? ""}
              onChange={e => replace({ ...method, partId: e.currentTarget.value || undefined })}
              data={[{ value: "", label: t("answers.whole") }, ...node.questions.parts.map((part, i) => ({
                value: part.partId, label: `${t("questions.part")} ${i + 1}${part.included ? "" : ` · ${t("creator.hidden")}`}`,
              }))]}/>}
            <TextInput label={t("solution.method")} value={method.solutionMethod} maxLength={200}
              onChange={e => replace({ ...method, solutionMethod: e.currentTarget.value })}/>
            <MethodFields value={method} onChange={patch => replace({ ...method, ...patch })}/>
          </Stack>;
        })}
      </Stack>
    </div>
    <Group justify="flex-end" className={styles.settingsActions}>
      <Button variant="default" onClick={onCancel}>{t("common.cancel")}</Button>
      <Button disabled={!canSave} onClick={() => unchanged ? onCancel() : onApply(next)}>
        {t(stale ? "questions.approve" : "common.save")}
      </Button>
    </Group>
  </Stack>;
}
