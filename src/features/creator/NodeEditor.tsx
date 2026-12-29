import { useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, NumberInput, Select, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import { nodeKinds, type DocumentNode, type NewNode, type NodeChanges } from "./documentDraft";
import { parsePoints, pointsText } from "./points";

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
          data={nodeKinds.map(value => ({ value, label: t(`creator.kinds.${value}`) }))}/>}
      <NodeFields {...props} kind={kind}/>
    </Stack>
  </Modal>;
}

function NodeFields({ kind, node, selected, resources, scope, sourcePath, disabled, onCancel, onAdd, onEdit }: Props & { kind: Kind }) {
  const { t, i18n } = useTranslation();
  const [points, setPoints] = useState(() => pointsText(node?.pointHundredths, i18n.language.startsWith("el")));
  const hundredths = kind === "exercise" && points.trim() ? parsePoints(points) : undefined;
  const section = kind === "section" || kind === "subsection";
  const space = kind === "answerSpace";
  const page = kind === "pageBreak";
  const linked = node?.resource;
  const [customTitle, setTitle] = useState(node?.title);
  const defaultTitle = kind === "latex" ? "" : t(`creator.kinds.${kind}`);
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
  const valid = hundredths !== null && (!section || title.trim()) && (!space || (Number.isInteger(rows) && +rows >= 1 && +rows <= 60))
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
      ...(kind === "exercise" ? { pointHundredths: hundredths ?? undefined } : {}),
      ...(space ? { answerStyle: style, answerRows: Number(rows) } : {}),
    };
    if (node) onEdit(changes);
    else onAdd({ kind, ...changes, resource: image && {
      database: scope, id: image.id, path: image.path, kind: image.kind,
    } }, child);
  }

  return <>
    {!page && !space && <>
      <TextInput label={t("creator.nodeTitle")} value={title} required={section}
        onChange={e => setTitle(e.currentTarget.value)}/>
      {kind === "exercise" && <TextInput label={t("exerciseMenu.points")} inputMode="decimal" value={points}
        description={t("exerciseMenu.pointsHelp")} error={hundredths === null && t("exerciseMenu.pointsError")}
        onChange={e => setPoints(e.currentTarget.value)}/>}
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
