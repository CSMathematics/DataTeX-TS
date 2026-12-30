import { useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, NumberInput, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import { nodeKinds, type DocumentNode, type NewNode, type NodeChanges } from "./documentDraft";
import { parsePoints, pointsText, type Score } from "./points";
import { ExamLabelField, QuestionTypeField } from "./ExamWorkspace";
import type { QuestionType } from "./examStructure";

type Kind = DocumentNode["kind"];
export const isImage = (path: string) => /\.(png|jpe?g|pdf)$/i.test(path);
export const canNest = (node: DocumentNode) => !["pageBreak", "answerSpace"].includes(node.kind);
const samples: Partial<Record<Kind, string>> = {
  figure: String.raw`\begin{tikzpicture}
  \draw (0,0) -- (3,0) -- (3,2) -- cycle;
\end{tikzpicture}`,
  table: String.raw`\begin{tabular}{c|c}
  $x$ & $y$ \\ \hline
  1 & 2
\end{tabular}`,
};

type Props = {
  exam?: boolean;
  focusScore?: { partId?: string };
  focusMinutes?: boolean;
  sourceMinutes?: number | null;
  grouped?: boolean;
  step: number | null;
  labels: Map<string, string>;
  score?: Score;
  node?: DocumentNode;
  selected?: DocumentNode;
  resources: Resource[];
  scope: string;
  sourcePath?: string;
  disabled: boolean;
  onCancel: () => void;
  onAdd: (node: NewNode, child: boolean) => void;
  onEdit: (changes: NodeChanges) => void;
};

export function NodeEditor(props: Props) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>(props.node?.kind ?? "section");
  return <Modal opened title={t(props.node ? "creator.editNode" : "creator.addNode")} size="lg"
    closeOnClickOutside={false} closeOnEscape={false} withCloseButton={false} onClose={props.onCancel}>
    <Stack gap="sm">
      {props.node ? <Text size="sm" fw={600}>{t(`creator.kinds.${kind}`)}</Text> :
        <NativeSelect label={t("creator.kind")} value={kind} onChange={e => setKind(e.currentTarget.value as Kind)}
          data={nodeKinds.map(value => ({ value, label: t(props.exam && value === "section" ? "exam.section" : `creator.kinds.${value}`) }))}/>}
      <NodeFields {...props} kind={kind}/>
    </Stack>
  </Modal>;
}

function NodeFields({ kind, node, selected, resources, scope, sourcePath, disabled, exam, step, labels, score,
  focusScore, focusMinutes, sourceMinutes, grouped, onCancel, onAdd, onEdit }: Props & { kind: Kind }) {
  const { t, i18n } = useTranslation();
  const section = kind === "section" || kind === "subsection";
  const format = (n?: number | null) => pointsText(n, i18n.language.startsWith("el"));
  const target = exam && section;
  const leaf = kind === "exercise" && (!exam || !score || score.leaf);
  const saved = target ? node?.targetHundredths : node?.pointHundredths;
  const [points, setPoints] = useState(() => format(node?.pointHundredths));
  const [minutes, setMinutes] = useState(String(node?.estimatedMinutes ?? ""));
  const timed = exam && !grouped && kind === "exercise" && (leaf || !!node?.questions);
  const invalidTime = timed && minutes !== "" && (!/^\d+$/.test(minutes) || Number(minutes) > 10080);
  const [goal, setGoal] = useState(() => format(node?.targetHundredths));
  const [locked, setLocked] = useState(node?.pointsLocked === true);
  const [edits, setEdits] = useState(() => new Map<string, string>());
  const [partLocks, setPartLocks] = useState(() => new Map<string, boolean>());
  const parse = (text: string) => text.trim() ? parsePoints(text) : undefined;
  const hundredths = parse(target ? goal : points);
  const scoreError = (value: number | null | undefined) => {
    if (value === null) return t("exerciseMenu.pointsError");
    if (exam && value !== undefined && step && value % step) {
      return t("grading.multiple", { n: format(step) });
    }
  };
  const parts = exam ? node?.questions?.parts.filter(p => p.included).map(p => {
    const text = edits.get(p.partId) ?? format(p.pointHundredths);
    const value = parse(text);
    const partLocked = (partLocks.get(p.partId) ?? p.pointsLocked === true) && typeof value === "number";
    return { partId: p.partId, text, value, locked: partLocked, error: scoreError(value),
      changed: value !== p.pointHundredths || partLocked !== (p.pointsLocked === true) };
  }) : undefined;
  const pointsError = (leaf || target) && scoreError(hundredths);
  const leafLocked = leaf && locked && typeof hundredths === "number";
  const [examLabel, setExamLabel] = useState(node?.examLabel ?? "");
  const [questionType, setQuestionType] = useState<QuestionType>(node?.questionType ?? "extended");
  const space = kind === "answerSpace";
  const page = kind === "pageBreak";
  const linked = node?.resource;
  const [customTitle, setTitle] = useState(node?.title);
  const defaultTitle = kind === "latex" ? "" : t(exam && kind === "section" ? "exam.section" : `creator.kinds.${kind}`);
  const title = page || space ? defaultTitle : customTitle ?? defaultTitle;
  const [child, setChild] = useState(false);
  const [content, setLatex] = useState(node?.latex);
  const latex = content ?? samples[kind] ?? "";
  const [override, setOverride] = useState(node?.latex !== undefined);
  const [numbering, setNumbered] = useState(node?.numbered);
  const numbered = numbering ?? (section || kind === "exercise");
  const [printTitle, setShowTitle] = useState(node?.showTitle);
  const showTitle = printTitle ?? (!linked && kind !== "latex");
  const [keep, setKeep] = useState(node?.keepWithNext ?? !node);
  const [newPage, setNewPage] = useState(node?.newPage ?? false);
  const [style, setStyle] = useState(node?.answerStyle ?? "lines");
  const [rows, setRows] = useState<number | string>(node?.answerRows ?? 5);
  const [imageId, setImageId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const image = kind === "figure" && imageId ? resources.find(r => r.id === imageId && isImage(r.path)) : undefined;
  const binary = !!linked && isImage(sourcePath ?? linked.path);
  const hasBody = !space && !page && !binary && !image && (!linked || override);
  // An existing score outside a newly chosen step must not block unrelated edits.
  const valid = !invalidTime && (!pointsError || hundredths === saved) && !parts?.some(p => p.error && p.changed)
    && (!section || title.trim()) && (!space || (Number.isInteger(rows) && +rows >= 1 && +rows <= 60))
    && (kind !== "figure" || !imageId || image) && (!hasBody || section || latex.trim());

  async function loadSource() {
    if (!sourcePath) return;
    setLoading(true);
    setError("");
    try {
      setLatex(await readTextFile(sourcePath));
      setOverride(true);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  }

  function submit() {
    const changes: NodeChanges = {
      title: title.trim(), numbered: !page && !space && numbered,
      showTitle: section || showTitle, newPage: !page && newPage,
      keepWithNext: !page && !space && keep,
      latex: hasBody && latex.trim() ? latex : undefined,
      ...(leaf ? { pointHundredths: hundredths ?? undefined } : {}),
      ...(timed ? { estimatedMinutes: minutes ? Number(minutes) : undefined } : {}),
      ...(exam && leaf ? { pointsLocked: leafLocked ? true : undefined } : {}),
      ...(target ? { targetHundredths: hundredths ?? undefined } : {}),
      ...(exam && (section || kind === "exercise") ? { examLabel: examLabel.trim() || undefined } : {}),
      ...(exam && kind === "exercise" ? { questionType } : {}),
      ...(space ? { answerStyle: style, answerRows: Number(rows) } : {}),
    };
    if (node?.questions && parts?.some(p => p.changed)) {
      const values = new Map(parts.map(p => [p.partId, p]));
      onEdit({ ...changes, questions: { ...node.questions, parts: node.questions.parts.map(p => {
        const value = values.get(p.partId);
        return value ? { ...p, pointHundredths: typeof value.value === "number" ? value.value : undefined,
          pointsLocked: value.locked ? true : undefined } : p;
      }) } });
    } else if (node) onEdit(changes);
    else onAdd({ kind, ...changes, resource: image && {
      database: scope, id: image.id, path: image.path, kind: image.kind,
    } }, child);
  }

  return <>
    {!page && !space && <>
      <TextInput label={t("creator.nodeTitle")} value={title} required={section}
        onChange={e => setTitle(e.currentTarget.value)}/>
      {exam && numbered && (section || kind === "exercise") && <ExamLabelField value={examLabel} onChange={setExamLabel}/>}
      {exam && kind === "exercise" && <QuestionTypeField value={questionType} onChange={setQuestionType}/>}
      {timed && <TextInput label={t("examSummary.minutes")} inputMode="numeric" value={minutes}
        data-autofocus={focusMinutes || undefined} placeholder={String(sourceMinutes ?? "—")}
        description={t("examSummary.minutesHelp")} error={invalidTime && t("examSummary.minutesError")}
        onChange={e => setMinutes(e.currentTarget.value)}/>}
      {exam && section && <Text size="sm" c="dimmed">{t("exam.shared")}</Text>}
      {(leaf || target || parts) && <>
        {exam && <Text size="sm">{t("grading.step")}: {format(step) || "—"}</Text>}
        {(leaf || target) && <TextInput label={t(target ? "grading.target" : "exerciseMenu.points")} inputMode="decimal" value={target ? goal : points}
          data-autofocus={focusScore ? true : undefined}
          description={t(target ? "grading.targetHelp" : "exerciseMenu.pointsHelp")} error={pointsError} readOnly={leafLocked}
          onChange={e => (target ? setGoal : setPoints)(e.currentTarget.value)}/>}
        {leaf && (exam || leafLocked) && <Checkbox label={t("allocation.lockValue")} checked={leafLocked}
          disabled={!exam || typeof hundredths !== "number"} onChange={e => setLocked(e.currentTarget.checked)}/>}
        {parts?.map((p, i) => <Stack key={p.partId} gap={4}>
          <TextInput inputMode="decimal" value={p.text} error={p.error} readOnly={p.locked}
            data-autofocus={focusScore?.partId === p.partId || undefined}
            label={`${t("grading.parts")} · ${labels.get(p.partId) ?? `${t("questions.part")} ${i + 1}`}`}
            onChange={e => setEdits(new Map(edits).set(p.partId, e.currentTarget.value))}/>
          <Checkbox label={`${t("allocation.lock")} · ${labels.get(p.partId) ?? `${t("questions.part")} ${i + 1}`}`}
            checked={p.locked} disabled={p.value === undefined || p.value === null}
            onChange={e => setPartLocks(new Map(partLocks).set(p.partId, e.currentTarget.checked))}/>
        </Stack>)}
      </>}
      {exam && !leaf && node?.pointHundredths !== undefined &&
        <Text size="sm">{t("grading.dormant", { n: format(node.pointHundredths) })}</Text>}
      {kind === "figure" && !node && <Select searchable clearable label={t("creator.image")} placeholder="TikZ"
        value={imageId} onChange={setImageId} nothingFoundMessage={t("common.noResults")}
        data={resources.filter(r => isImage(r.path)).map(r => ({ value: r.id, label: r.path }))}/>}
      {linked && !binary && <>
        <Text size="xs">{t("creator.overrideHint")}</Text>
        {override ? <Button variant="default" onClick={() => setOverride(false)}>{t("creator.resetSource")}</Button>
          : <Button variant="light" disabled={!sourcePath || disabled} loading={loading}
            styles={{ root: { height: "auto", minHeight: 36 }, label: { whiteSpace: "normal", paddingBlock: 8 } }}
            onClick={loadSource}>
            {t("creator.editSource")}
          </Button>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
      </>}
      {exam && kind === "exercise" && hasBody && !latex.trim() && <Button variant="light" size="xs"
        onClick={() => setLatex(t(`exam.samples.${questionType}`))}>{t("exam.sample")}</Button>}
      {hasBody && <Textarea label={t("creator.body")} autosize minRows={section ? 2 : 5} maxRows={14}
        required={!section} styles={{ input: { fontFamily: "monospace" } }} spellCheck={false}
        value={latex} onChange={e => setLatex(e.currentTarget.value)}/>}
      <Group gap="md">
        {!section && <Checkbox label={t("creator.showTitle")} checked={showTitle} onChange={e => setShowTitle(e.currentTarget.checked)}/>}
        <Checkbox label={t("creator.numbered")} checked={numbered} onChange={e => setNumbered(e.currentTarget.checked)}/>
      </Group>
      <Checkbox label={t("creator.keep")} checked={keep} disabled={!section && !numbered && (!showTitle || !title.trim())}
        onChange={e => setKeep(e.currentTarget.checked)}/>
    </>}
    {space && <Group align="start" grow>
      <NativeSelect label={t("creator.pattern")} value={style} onChange={e => setStyle(e.currentTarget.value as typeof style)}
        data={["lines", "grid", "blank"].map(value => ({ value, label: t(`creator.${value}`) }))}/>
      <NumberInput label={t("creator.rows")} min={1} max={60} allowDecimal={false} value={rows} onChange={setRows}/>
    </Group>}
    {!page && <Checkbox label={t("creator.newPage")} checked={newPage} onChange={e => setNewPage(e.currentTarget.checked)}/>}
    {!node && selected && <NativeSelect label={t("creator.position")} value={child ? "child" : "after"}
      onChange={e => setChild(e.currentTarget.value === "child")}
      data={[
        { value: "after", label: t("creator.after", { title: selected.title || t(`creator.kinds.${selected.kind}`) }) },
        { value: "child", disabled: !canNest(selected), label: t("creator.inside", { title: selected.title || t(`creator.kinds.${selected.kind}`) }) },
      ]}/>}
    <Group justify="end">
      <Button variant="default" onClick={onCancel}>{t("common.cancel")}</Button>
      <Button disabled={disabled || loading || !valid} onClick={submit}>{t(node ? "common.save" : "creator.add")}</Button>
    </Group>
  </>;
}
