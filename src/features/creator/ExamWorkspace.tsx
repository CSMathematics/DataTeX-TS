import { useId, type ReactNode } from "react";
import { Button, Group, NativeSelect, Select, Stack, Text, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { DocumentNode } from "./documentDraft";
import type { GradingRules } from "./gradingRules";
import { questionTypes, type QuestionType } from "./examStructure";
import { gradeTree, isTopic, pointsText, scaleOf, type Score } from "./points";
import styles from "./CreatorWorkspace.module.css";

const tabs = ["compose", "grading", "analysis", "versions", "preview"] as const;
export type ExamTab = typeof tabs[number];

export function ExamTabs({ value, onChange, panelId }: {
  value: ExamTab; onChange: (tab: ExamTab) => void; panelId: string;
}) {
  const { t } = useTranslation();
  return <div className={styles.examTabs} role="tablist" aria-label="Exam Creator">
    {tabs.map((tab, i) => <button key={tab} role="tab" id={`${panelId}-${tab}`} aria-controls={panelId}
      aria-selected={value === tab} tabIndex={value === tab ? 0 : -1} onClick={() => onChange(tab)}
      onKeyDown={event => {
        const index = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (index === undefined) return;
        event.preventDefault();
        const next = tabs[(index + tabs.length) % tabs.length];
        onChange(next);
        document.getElementById(`${panelId}-${next}`)?.focus();
      }}>{t(`exam.tabs.${tab}`)}</button>)}
  </div>;
}

export function QuestionTypeField({ value, onChange, part }: {
  value: QuestionType; onChange: (value: QuestionType) => void; part?: string;
}) {
  const { t } = useTranslation();
  return <NativeSelect label={[t("exam.type"), part].filter(Boolean).join(" · ")} value={value}
    data={questionTypes.map(type => ({ value: type, label: t(`exam.types.${type}`) }))}
    onChange={event => onChange(event.currentTarget.value as QuestionType)}/>;
}

export function ExamLabelField({ value, onChange, part }: {
  value?: string; onChange: (value: string) => void; part?: string;
}) {
  const { t } = useTranslation();
  return <TextInput label={[t("exam.label"), part].filter(Boolean).join(" · ")}
    maxLength={40} placeholder={t("exam.automatic")} value={value ?? ""}
    onChange={event => onChange(event.currentTarget.value.replace(/\p{Cc}/gu, ""))}/>;
}

export function ExamGroupPicker({ nodes, node, parentId, labels, disabled, move }: {
  nodes: DocumentNode[]; node: DocumentNode; parentId?: string; labels: Map<string, string>;
  disabled: boolean; move: (parentId?: string) => void;
}) {
  const { t } = useTranslation();
  const root = useId();
  const descendants = new Set([node.nodeId]);
  const groups = nodes.filter(n => {
    if (descendants.has(n.nodeId)) {
      for (const child of n.children) descendants.add(child.nodeId);
      return false;
    }
    return ["section", "subsection", "prompt"].includes(n.kind) || n.nodeId === parentId;
  });
  if (!groups.length) return null;
  return <Select label={t("exam.group")} searchable disabled={disabled} allowDeselect={false}
    value={parentId ?? root} onChange={id => { if (id && id !== parentId) move(id === root ? undefined : id); }}
    data={[{ value: root, label: t("exam.root") }, ...groups.map(n => ({
      value: n.nodeId, label: [labels.get(n.nodeId), n.title || t(`creator.kinds.${n.kind}`)].filter(Boolean).join(" · "),
    }))]}/>;
}

export function ScoreLine({ score, target, step }: { score: Score; target?: number | null; step: number | null }) {
  const { t, i18n } = useTranslation();
  const format = (n: number) => pointsText(n, i18n.language.startsWith("el"));
  const difference = target == null ? 0 : target - score.total;
  return <Text component="span" display="block" size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
    {[`${t("grading.sum")}: ${format(score.total)}${target == null ? "" : ` / ${format(target)}`}`,
      score.missing > 0 && t("grading.missing", { n: score.missing }),
      difference !== 0 && t(difference > 0 ? "grading.remaining" : "grading.excess", { n: format(Math.abs(difference)) }),
      score.offStep > 0 && t("grading.offStep", { n: score.offStep }),
      target != null && !!step && target % step !== 0 && t("grading.incompatible"),
    ].filter(Boolean).join(" · ")}
  </Text>;
}

export function ExamOverview({ nodes, labels, selected, grading, disabled, onSelect, onEdit, children, scale, grades, onSettings, onAllocate, onConvert, rules, onRules }: {
  nodes: DocumentNode[]; labels: Map<string, string>; selected?: string; grading: boolean;
  scale: ReturnType<typeof scaleOf>; grades: ReturnType<typeof gradeTree>; onSettings: () => void;
  onAllocate: () => void; onConvert: () => void;
  rules?: GradingRules; onRules: () => void;
  disabled: boolean; onSelect: (id: string) => void; onEdit: (id: string) => void; children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const greek = i18n.language.startsWith("el");
  const exercises = nodes.filter(n => n.kind === "exercise");
  const types = grading ? [] : exercises.flatMap(n => {
    const type = n.questionType ?? "extended";
    return n.questions?.parts.filter(p => p.included).map(p => p.questionType ?? type)
      ?? (grades.scores.get(n.nodeId)?.leaf ? [type] : []);
  });
  const rows = grading ? nodes.filter(n => n.kind === "exercise" || isTopic(n.kind)
    || grades.scores.get(n.nodeId)?.count) : exercises;
  return <Stack className={styles.document} gap="sm">
    {children}
    {grading ? <>
      <Group justify="space-between" gap="xs">
        <Text fw={600}>{t("grading.step")}: {pointsText(scale.step, greek) || "—"}</Text>
        <Group gap="xs">
          <Button size="xs" variant="default" disabled={disabled} onClick={onSettings}>{t("grading.scale")}</Button>
          <Button size="xs" variant="default" disabled={disabled} onClick={onAllocate}>{t("allocation.open")}</Button>
          <Button size="xs" variant="default" disabled={disabled} onClick={onConvert}>{t("allocation.convert")}</Button>
          <Button size="xs" variant="default" disabled={disabled} onClick={onRules}>{t("rules.title")}</Button>
        </Group>
      </Group>
      <div role="status" tabIndex={-1} data-exam-focus="grading"><ScoreLine score={grades.overall} target={scale.total} step={scale.step}/></div>
      {(!scale.total || !scale.step) && <Text size="sm" role="alert">{t("grading.incompatible")}</Text>}
      {!rows.length && <Text size="sm">{t("creator.empty")}</Text>}
    </> : <Text fw={600}>{t("exam.included", { n: exercises.length })}</Text>}
    {!grading && <Group gap="sm">{questionTypes.map(type => {
      const count = types.filter(value => type === value).length;
      return count ? <Text size="sm" key={type}>{t(`exam.types.${type}`)}: {count}</Text> : null;
    })}</Group>}
    {rows.map(n => {
      const score = grades.scores.get(n.nodeId)!;
      const group = rules?.groups.findIndex(g => g.ids.includes(n.nodeId)) ?? -1;
      const topic = isTopic(n.kind);
      const action = topic ? "grading.target" : n.questions ? "grading.parts" : "exerciseMenu.points";
      return <div key={n.nodeId} className={styles.examRow} data-active={selected === n.nodeId}>
        <button aria-pressed={selected === n.nodeId} onClick={() => onSelect(n.nodeId)}>
          <Text component="span" size="sm" fw={600}>
            {[labels.get(n.nodeId), n.title || t(`creator.kinds.${n.kind}`),
              rules?.bonus.includes(n.nodeId) && t("rules.bonus"),
              group >= 0 && t("rules.group", { n: group + 1 }),
              grading && score.leaf && n.pointsLocked && t("allocation.locked")].filter(Boolean).join(" · ")}
          </Text>
          {grading && (!score.leaf || !!score.offStep) && <ScoreLine score={score} target={n.targetHundredths} step={scale.step}/>}
          {n.kind === "exercise" && <Text component="span" display="block" size="xs">
            {t(`exam.types.${n.questionType ?? "extended"}`)}
            {!grading && ` · ${t("exam.methods", { n: n.answers?.methods.length ?? 0 })}`}
          </Text>}
          {n.questions?.parts.filter(p => p.included).map((part, i) =>
            <Text key={part.partId} component="span" display="block" size="xs">
              {labels.get(part.partId) ?? `${t("questions.part")} ${i + 1}`} · {t(`exam.types.${part.questionType ?? n.questionType ?? "extended"}`)}
              {grading && ` · ${pointsText(part.pointHundredths, greek) || "—"}`}
              {grading && part.pointsLocked && ` · ${t("allocation.locked")}`}
            </Text>)}
        </button>
        {grading && (topic || score.leaf || n.questions) && <Button variant="light" size="xs" disabled={disabled}
          aria-label={`${t(action)} · ${n.title}`} onClick={() => onEdit(n.nodeId)}>
          {score.leaf ? pointsText(n.pointHundredths, greek) || t("exam.unset") : t(action)}
        </Button>}
      </div>;
    })}
  </Stack>;
}
