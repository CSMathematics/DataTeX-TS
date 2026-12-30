import { useEffect, useRef, useState } from "react";
import { ActionIcon, Alert, Button, Checkbox, Group, Modal, SimpleGrid, Stack, Text, Textarea, Tooltip } from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconArrowsJoin } from "@tabler/icons-react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import type { DocumentNode } from "./documentDraft";
import { ExamLabelField, QuestionTypeField } from "./ExamWorkspace";
import {
  canToggle, mark, mergeNext, movePart, sourceOrder, validRange, whole,
  type Mark, type Parts, type QuestionPart, type Questions, type QuestionSource,
} from "./questionParts";
import styles from "./CreatorWorkspace.module.css";

type Props = {
  exam?: boolean;
  scope: string;
  node: DocumentNode;
  disabled: boolean;
  onCancel: () => void;
  onApply: (questions?: Questions, mergedPoints?: number, mergedLock?: boolean) => void;
};

export function QuestionEditor(props: Props) {
  const { t } = useTranslation();
  const { scope, node, onCancel } = props;
  const [source, setSource] = useState<QuestionSource>();
  const [failed, setFailed] = useState(false);
  const resourceId = node.resource?.id;
  const latex = node.latex;
  useEffect(() => {
    let active = true;
    invoke<QuestionSource>("question_source_cmd", { scope, resourceId, latex })
      .then(result => { if (active) setSource(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, resourceId, latex]);
  return <Modal opened size="68rem" title={`${t("questions.title")} · ${node.title || t("creator.kinds.exercise")}`}
    onClose={onCancel} closeOnClickOutside={false} closeButtonProps={{ "aria-label": t("common.cancel") }}>
    {failed ? <Alert color="red" role="alert">{t("questions.failed")}</Alert>
      : source ? <Partition {...props} source={source}/> : <Text role="status">{t("common.loading")}</Text>}
  </Modal>;
}

function Partition({ node, disabled, exam, source: { body, fingerprint }, onCancel, onApply }: Props & { source: QuestionSource }) {
  const { t } = useTranslation();
  const input = useRef<HTMLTextAreaElement>(null);
  const saved = node.questions;
  const [numberParts, setNumberParts] = useState(saved?.numberParts ?? false);
  const [stale] = useState(() => !!saved && (saved.fingerprint !== fingerprint
    || saved.parts.some(p => !validRange(body, p.start, p.end))));
  const [parts, setParts] = useState<Parts>(() => saved?.parts ?? whole(body));
  const [mapped, setMapped] = useState<Parts>([]);
  const [review, setReview] = useState(stale);
  const [expanded, setExpanded] = useState<string>();
  const [reset, setReset] = useState(false);
  const [error, setError] = useState("");
  const sorted = sourceOrder(parts);
  const first = sorted[0], last = sorted[sorted.length - 1];
  const single = parts.length === 1 && !first.start && last.end === body.length;
  const included = parts.filter(p => p.included);
  const labels = new Map(parts.map((p, index) => [p.partId, `${t("questions.part")} ${index + 1}`]));
  const partName = (p: QuestionPart) => labels.get(p.partId)!;
  const current = sorted[mapped.length];

  function update(next: Parts) {
    setError("");
    setReset(false);
    setParts(next);
  }
  function change(p: QuestionPart, patch: Partial<QuestionPart>) {
    update(parts.map(item => item === p ? { ...p, ...patch } : item));
  }
  function select(mode: Mark | "map") {
    if (!input.current) return;
    const { selectionStart: start, selectionEnd: end } = input.current;
    if (mode === "map") {
      const from = mapped.length ? mapped[mapped.length - 1].end : start;
      if (from > start || body.slice(from, start).trim() || !validRange(body, start, end)) {
        setError("mapError");
        return;
      }
      const next = [...mapped, { ...current, start: from, end }];
      setError("");
      if (next.length === parts.length) {
        const byId = new Map(next.map(p => [p.partId, p]));
        update(parts.map(p => byId.get(p.partId)!));
        setReview(false);
      } else setMapped(next);
      return;
    }
    const next = mark(parts, body, start, end, mode);
    if (next === parts) setError("invalid");
    else update(next);
  }
  function show(start: number, end: number) {
    input.current?.focus();
    input.current?.setSelectionRange(start, end);
  }
  function excerpt(label: string, start: number, end: number) {
    return <button type="button" className={styles.excerpt} onClick={() => show(start, end)}>
      <strong>{label}</strong>
      <span>{body.slice(start, end).trim()}</span>
    </button>;
  }
  function action(label: string, Icon: typeof IconArrowUp, run: () => void, blocked: boolean) {
    return <Tooltip label={label}>
      <ActionIcon size={32} variant="default" aria-label={label} disabled={blocked} onClick={run}>
        <Icon size={17} stroke={1.7}/>
      </ActionIcon>
    </Tooltip>;
  }
  return <Stack gap="md">
    {stale && <Alert color="orange">{t(review ? "questions.stale" : "questions.confirm")}</Alert>}
    <div className={styles.questions}>
      <Stack gap="xs">
        <Textarea ref={input} label={t("questions.body")} readOnly value={body} spellCheck={false}
          styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)", lineHeight: 1.6,
            height: "clamp(12rem, 38vh, 32rem)", resize: "vertical" } }}/>
        {review ? <Button variant="light" onClick={() => select("map")}>
          {t("questions.map")} · {partName(current)}
        </Button> : <>
          <Text size="sm">{t("questions.instructions")}</Text>
          <Group gap="xs">
            {(["prompt", "split", "ending"] as const).map(mode =>
              <Button key={mode} size="xs" variant={mode === "split" ? "light" : "default"}
                onClick={() => select(mode)}>{t(`questions.${mode}`)}</Button>)}
          </Group>
        </>}
        {error && <Text role="alert" c="var(--mantine-color-error)" size="sm">{t(`questions.${error}`)}</Text>}
      </Stack>
      <Stack gap="xs">
        <Text fw={600} size="sm" aria-live="polite">
          {review ? `${t("questions.mapped")} ${mapped.length}/${parts.length}`
            : `${t("questions.order")} · ${included.length}/${parts.length}`}
        </Text>
        {exam && !review && !single && <Checkbox label={t("exam.numberParts")} description={t("exam.partHelp")}
          checked={numberParts} onChange={e => setNumberParts(e.currentTarget.checked)}/>}
        <div className={styles.questionList}>
          {review ? mapped.map(p => <div key={p.partId}>
            {excerpt(partName(p), p.start, p.end)}
          </div>) : <>
            {first.start > 0 && excerpt(t("questions.prompt"), 0, first.start)}
            {parts.map((p, index) => {
              const label = partName(p);
              const previous = parts.slice(0, index);
              return <div key={p.partId} className={styles.questionRow}>
                <Group gap={6} wrap="nowrap">
                  <Checkbox aria-label={`${t("creator.visible")} · ${label}`} checked={p.included}
                    disabled={!canToggle(parts, p)} onChange={() => change(p, { included: !p.included })}/>
                  {excerpt(label, p.start, p.end)}
                  {action(`${t("creator.up")} · ${label}`, IconArrowUp, () => update(movePart(parts, index, -1)),
                    !index || p.requires.includes(previous[index - 1].partId))}
                  {action(`${t("creator.down")} · ${label}`, IconArrowDown, () => update(movePart(parts, index, 1)),
                    !parts[index + 1] || parts[index + 1].requires.includes(p.partId))}
                  {action(`${t("questions.merge")} · ${label}`, IconArrowsJoin, () => update(mergeNext(parts, index)),
                    mergeNext(parts, index) === parts)}
                </Group>
                {exam && !single && <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" mt="xs">
                  <QuestionTypeField part={label} value={p.questionType ?? node.questionType ?? "extended"}
                    onChange={questionType => change(p, { questionType })}/>
                  {numberParts && <ExamLabelField part={label} value={p.examLabel}
                    onChange={examLabel => change(p, { examLabel: examLabel.trim() ? examLabel : undefined })}/>}
                </SimpleGrid>}
                {!!index && <div className={styles.requires}>
                  <button type="button" aria-expanded={expanded === p.partId}
                    onClick={() => setExpanded(expanded === p.partId ? undefined : p.partId)}>
                    {t("questions.requires")} · {previous.filter(item => p.requires.includes(item.partId))
                      .map(partName).join(", ") || t("questions.none")}
                  </button>
                  {expanded === p.partId && <Stack gap="xs" mt="xs">
                    {previous.map(item => <Checkbox key={item.partId} label={partName(item)}
                      checked={p.requires.includes(item.partId)} disabled={p.included && !item.included}
                      onChange={event => change(p, { requires: event.currentTarget.checked
                        ? [...p.requires, item.partId] : p.requires.filter(id => id !== item.partId) })}/>)}
                  </Stack>}
                </div>}
              </div>;
            })}
            {last.end < body.length && excerpt(t("questions.ending"), last.end, body.length)}
          </>}
        </div>
        {review ? <Button variant="default" disabled={!mapped.length}
          onClick={() => { setMapped(mapped.slice(0, -1)); setError(""); }}>{t("database.basket.undo")}</Button>
          : <Text size="sm" c="dimmed">{t(single ? "questions.single" : "questions.rules")}</Text>}
      </Stack>
    </div>
    {reset && <Alert color="orange" withCloseButton closeButtonLabel={t("common.cancel")}
      onClose={() => setReset(false)}>{t("questions.resetHint")}</Alert>}
    <Group justify="space-between" className={styles.settingsActions}>
      <div>
        {(review || !single) && <Button variant="subtle" color="red" onClick={() => {
          if (!reset) return setReset(true);
          setReview(false);
          update(whole(body));
        }}>{t(reset ? "questions.discard" : "questions.reset")}</Button>}
      </div>
      <Group gap="xs">
        <Button variant="default" onClick={onCancel}>{t("common.cancel")}</Button>
        <Button disabled={disabled || review || reset || (!saved && single)
          || (saved?.parts === parts && numberParts === !!saved?.numberParts)}
          onClick={() => single ? onApply(undefined, first.pointHundredths, first.pointsLocked)
            : onApply({ fingerprint, parts, numberParts: numberParts || undefined })}>
          {t(stale ? "questions.approve" : "common.save")}
        </Button>
      </Group>
    </Group>
  </Stack>;
}
