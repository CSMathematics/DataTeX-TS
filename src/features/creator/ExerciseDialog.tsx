import { useEffect, useState } from "react";
import { Button, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { ExercisePreview } from "../../components/database/ExercisePreview";
import { HintReader } from "../../components/database/HintReader";
import { solutionInfo } from "../../components/database/solutionLinks";
import { getFileHistory, getSnapshotContent, parseHistoryTimestamp, type HistoryEntry } from "../../services/historyService";
import type { Resource } from "../../stores/databaseStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { CompositionReport, compositionDefaults, type Composition } from "./CompositionReport";
import { MistakeEditor } from "./MistakeEditor";
import type { ExerciseMenuProps, ExercisePanel } from "./ExerciseMenu";
import type { exerciseCandidates } from "./similarExercises";
import styles from "./ExerciseMenu.module.css";

type Props = ExerciseMenuProps & {
  panel: ExercisePanel;
  candidates: ReturnType<typeof exerciseCandidates>;
  onClose: () => void;
};

function SourceReport({ scope, resource, history }: { scope: string; resource: Resource; history: boolean }) {
  const { t } = useTranslation();
  const [report, setReport] = useState<Composition>();
  const [versions, setVersions] = useState<HistoryEntry[]>();
  const [snapshot, setSnapshot] = useState<string>();
  const [content, setContent] = useState<string>();
  const [failed, setFailed] = useState(false);
  const dirty = useTabsStore(s => s.tabs.some(tab => tab.id === resource.path && tab.isDirty));
  useEffect(() => {
    let active = true;
    const request = history ? getFileHistory(resource.path).then(rows => { if (active) setVersions(rows); })
      : invoke<Composition>("check_exercise_cmd", { scope, resourceId: resource.id, ...compositionDefaults() })
        .then(plan => { if (active) setReport(plan); });
    request.catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, resource.id, resource.path, history]);
  useEffect(() => {
    if (!snapshot) return;
    let active = true;
    setContent(undefined);
    getSnapshotContent(snapshot).then(value => { if (active) setContent(value); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [snapshot]);
  if (failed) return <Text role="alert">{t("exerciseMenu.failed")}</Text>;
  if (report) return <>
    {dirty && <Text role="status" size="sm">{t("database.basket.unsaved")}</Text>}
    <CompositionReport plan={report} nodes={[]} source={resource.path}/>
  </>;
  if (!versions) return <Text role="status">{t("common.loading")}</Text>;
  if (!versions.length) return <Text>{t("exerciseMenu.noHistory")}</Text>;
  return <Stack gap="xs" style={{ minWidth: 0 }}>
    <Select label={t("exerciseMenu.fileHistory")} placeholder={t("exerciseMenu.chooseVersion")} searchable clearable
      value={snapshot ?? null} onChange={value => setSnapshot(value ?? undefined)}
      data={versions.map(row => ({ value: row.id,
        label: `${parseHistoryTimestamp(row.createdAt)?.toLocaleString() ?? row.createdAt} ${row.summary ?? ""}` }))}/>
    {snapshot && <Text component="pre" size="sm" ff="monospace" style={{ whiteSpace: "pre-wrap", minWidth: 0 }}>
      {content ?? t("common.loading")}
    </Text>}
  </Stack>;
}

function Preview({ item }: { item: InsertBasketItem }) {
  const { t } = useTranslation();
  const [code, setCode] = useState(false);
  return <>
    <Group gap="xs">
      {["PDF", "LaTeX"].map(label => <Button key={label} size="compact-sm" aria-pressed={code === (label === "LaTeX")}
        variant={code === (label === "LaTeX") ? "light" : "subtle"} onClick={() => setCode(label === "LaTeX")}>{label}</Button>)}
      <Text size="xs" c="dimmed" style={{ flex: "1 1 150px" }}>{item.path}</Text>
    </Group>
    <div className={styles.preview} aria-label={t("database.basket.preview")}>
      <ExercisePreview key={item.path} item={item} mode={code ? "code" : "pdf"}/>
    </div>
  </>;
}

function Picker({ candidates, panel, occurrence, resource, basket, replaceBasket, add, onClose }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [id, setId] = useState("");
  const [target, setTarget] = useState("");
  const index = basket?.findIndex(row => row.id === resource?.id) ?? -1;
  const chooseSlot = basket && index < 0 && panel === "replace";
  const matches = candidates.filter(({ row, shared }) => (panel !== "similar" || shared.length)
    && `${row.title ?? ""} ${row.path} ${row.collection}`.toLowerCase().includes(query.trim().toLowerCase()));
  const chosen = matches.find(({ row }) => row.id === id) ?? matches[0];
  const row = chooseSlot ? resource : chosen?.row;
  const slot = chooseSlot ? basket.findIndex(item => item.id === target) : index;
  function replace() {
    if (!row) return;
    if (occurrence) occurrence.replace(row);
    else if (basket && replaceBasket && slot >= 0) replaceBasket(basket.map((item, i) => i === slot ? row : item));
    onClose();
  }
  return <Stack gap="xs" style={{ minWidth: 0 }}>
    {chooseSlot ? <>
      <Select label={t("database.basket.position")} placeholder={t("exerciseMenu.chooseSlot")} allowDeselect={false}
        value={target || null} onChange={value => setTarget(value ?? "")}
        data={basket.map((item, i) => ({ value: item.id, label: `${i + 1}. ${item.title || item.path}` }))}/>
      <Text size="sm">{t("exerciseMenu.replaceHelp")}</Text>
    {occurrence && <Text size="xs" c="dimmed">{t("exerciseMenu.keepPoints")}</Text>}
    </> : <>
      <TextInput aria-label={t("common.search")} placeholder={t("common.filterFiles")} value={query}
        onChange={e => { setQuery(e.currentTarget.value); setId(""); }}/>
      <Select label={t("exerciseMenu.candidate")} searchable allowDeselect={false} value={chosen?.row.id ?? null}
        onChange={value => setId(value ?? "")} nothingFoundMessage={t("common.noResults")}
        data={matches.map(({ row }) => ({ value: row.id, label: `${row.title || row.path} · ${row.collection}` }))}/>
      {!!chosen?.shared.length && <Text size="sm">{t("exerciseMenu.shared", { fields: chosen.shared.map(field =>
        t(`${field === "requiredConcepts" || field === "learningObjectives" ? "exerciseProfile" : "database.columns"}.${field}`)
      ).join(", ") })}</Text>}
      {occurrence && <Text size="sm">{t("exerciseMenu.replaceHelp")}</Text>}
    </>}
    {row && <>
      <Preview item={row}/>
      <Group gap="xs" justify="end">
        <Button size="sm" variant="default" onClick={onClose}>{t("common.cancel")}</Button>
        {panel === "similar" && <Button size="sm" variant="light" onClick={() => { add(row); onClose(); }}>
          {t(basket ? "database.basket.append" : "creator.add")}
        </Button>}
        {(occurrence || replaceBasket && (chooseSlot || slot >= 0)) &&
          <Button size="sm" disabled={!occurrence && slot < 0} onClick={replace}>{t("exerciseMenu.replace")}</Button>}
      </Group>
    </>}
  </Stack>;
}

function Solutions({ resource }: { resource: Resource }) {
  const { t } = useTranslation();
  const [id, setId] = useState("");
  const { active, preferred } = solutionInfo(resource);
  const item = active.find(link => link.id === id) ?? preferred ?? active[0];
  if (!item) return <Text>{t("answers.empty")}</Text>;
  return <Stack style={{ minWidth: 0 }}>
    <Select label={t("answers.title")} allowDeselect={false} value={item.id} onChange={value => setId(value ?? item.id)}
      data={active.map(link => ({ value: link.id, label: link.title || link.path }))}/>
    <Preview item={item}/>
  </Stack>;
}

export default function ExerciseDialog(props: Props) {
  const { t } = useTranslation();
  const { panel, resource, scope, title, onClose } = props;
  if (panel === "mistakes" && resource) return <MistakeEditor resource={resource} scope={scope} onClose={onClose}/>;
  const label = panel === "history" ? "exerciseMenu.fileHistory" : panel === "answers" || panel === "hints"
    ? `${panel}.title` : `exerciseMenu.${panel}`;
  return <Modal opened size="xl" title={`${t(label)} · ${title}`} onClose={onClose} closeOnClickOutside={panel !== "hints"}
    styles={{ body: { overflowWrap: "anywhere", minWidth: 0 }, title: { overflowWrap: "anywhere" }, content: { maxWidth: "100%" } }}>
    {panel === "replace" || panel === "similar" ? <Picker {...props}/> : resource && (
      panel === "answers" ? <Solutions resource={resource}/> :
      panel === "hints" ? <HintReader expanded scope={scope} resource={resource}/> :
      <SourceReport resource={resource} scope={scope} history={panel === "history"}/>
    )}
  </Modal>;
}
