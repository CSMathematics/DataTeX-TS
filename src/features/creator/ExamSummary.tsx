import { IconArrowBackUp } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Composition } from "./CompositionReport";
import type { DocumentDraft, DocumentNode } from "./documentDraft";
import type { LastPdf } from "./DraftPreview";
import { savedMinutes, type RuleItem, type RuleReport } from "./gradingRules";
import { gradeTree, pointsText, scaleOf } from "./points";
import styles from "./CreatorWorkspace.module.css";

type Grades = ReturnType<typeof gradeTree>;
export type ExamField =
  | { kind: "score"; nodeId: string; partId?: string }
  | { kind: "minutes"; nodeId: string }
  | { kind: "total" | "duration" | "rules" | "grading" | "pages" | "findings" };

// Count minutes once per visible exercise and marks once per included part.
export function examStats(draft: DocumentDraft, visible: DocumentNode[], grades: Grades, items: RuleItem[],
  report?: RuleReport, plan?: Composition) {
  const { step, total } = scaleOf(draft.assessment);
  const { overall } = grades;
  const missing: ExamField[] = [];
  const findings: { key: string; field: ExamField }[] = [];
  const rules = draft.gradingRules;
  const choices = !!rules?.groups.length;
  const times = new Map<string, number | undefined>();
  const bonus = new Set(rules?.bonus);
  const limit = draft.assessment?.profile?.minutes;
  let known = 0;
  let unknownTime = 0;
  let firstTime: ExamField | undefined;
  for (const item of items) {
    if (bonus.has(item.id)) continue;
    const time = choices ? savedMinutes(rules, item.id) : item.minutes;
    times.set(item.id, time);
    if (time === undefined) {
      firstTime ??= { kind: "minutes", nodeId: item.id };
      unknownTime++;
    } else known += time;
  }
  const longest = choices ? report?.longest : known;
  const shortest = choices ? report?.shortest : known;
  const stale = report?.issues.includes("stale");
  const overTime = !stale && !!limit && longest !== undefined && longest > limit;
  const gap = total === null ? null : total - overall.total;
  if (!total || !step || total % step) findings.push({ key: "grading.incompatible", field: { kind: "total" } });
  if (gap && !overall.missing && !report) findings.push({ key: "examSummary.mismatch", field: { kind: "grading" } });
  if (overTime && !choices) findings.push({ key: "rules.issue.duration", field: { kind: "duration" } });
  for (const n of visible) {
    const nodeId = n.nodeId;
    const score = grades.scores.get(nodeId)!;
    if (n.targetHundredths !== undefined && (n.targetHundredths !== score.total || step && n.targetHundredths % step)) {
      findings.push({ key: "examSummary.topic", field: { kind: "score", nodeId } });
    }
    const mark = (value?: number, partId?: string) => {
      const field = { kind: "score", nodeId, partId } as const;
      if (value === undefined) missing.push(field);
      else if (step && value % step) findings.push({ key: "examSummary.offStep", field });
    };
    if (score.leaf) mark(n.pointHundredths);
    for (const p of n.questions?.parts ?? []) if (p.included) mark(p.pointHundredths, p.partId);
  }
  const diagnostics = plan?.diagnostics.filter(d => d.code !== "gradingRules" || !report?.issues.includes(d.detail));
  const count = findings.length + (report?.issues.length ?? 0) + (diagnostics?.length ?? 0);
  const complete = times.size > 0 && !unknownTime && !stale;
  return { total, gap, missing, unknownTime, firstTime, times, limit, overTime, findings, count,
    shortest: complete ? shortest : undefined, longest: complete ? longest : undefined,
    lowerBound: !stale && unknownTime && shortest ? shortest : undefined };
}

type Stats = ReturnType<typeof examStats>;
export function ExamSummary({ stats, score, lastPdf, stale, checked, disabled, onJump, onBack }: {
  stats: Stats; score: number; lastPdf?: LastPdf; stale: boolean; checked: boolean; disabled: boolean;
  onJump: (field: ExamField, trigger: HTMLButtonElement) => void; onBack?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (n: number | null) => pointsText(n, i18n.language.startsWith("el")) || "—";
  const { total, gap, shortest, longest, lowerBound, limit, unknownTime, firstTime, missing, count } = stats;
  const time = shortest == null ? (lowerBound ? `≥${lowerBound}′` : "—")
    : shortest === longest ? `${shortest}′` : `${shortest}–${longest}′`;
  const unknown = missing.length + unknownTime;
  const metric = (key: string, value: string, field: ExamField, warn = false, hint?: string) =>
    <button type="button" disabled={disabled} data-warning={warn} title={hint}
      onClick={e => onJump(field, e.currentTarget)}>
      <span>{t(`examSummary.${key}`)}</span><strong>{value}</strong>
    </button>;
  return <nav className={styles.examSummary} aria-label={t("examSummary.title")}>
    {onBack && <button type="button" disabled={disabled} onClick={onBack} aria-label={t("examSummary.back")}
      title={t("examSummary.back")}><IconArrowBackUp size={19} aria-hidden/></button>}
    <div aria-live="polite">
      {metric("points", `${fmt(score)} / ${fmt(total)}`, { kind: "total" })}
      {metric(gap !== null && gap < 0 ? "excess" : "remaining", fmt(gap === null ? null : Math.abs(gap)),
        missing[0] ?? { kind: "grading" }, !!gap)}
      {metric("time", time + (limit ? ` / ${limit}′` : ""), firstTime ?? (limit ? { kind: "duration" }
        : stats.times.size ? { kind: "minutes", nodeId: stats.times.keys().next().value! } : { kind: "findings" }),
        stats.overTime, t("examSummary.timeHelp"))}
      {metric("unknown", String(unknown), missing[0] ?? firstTime ?? { kind: "findings" }, !!unknown,
        t("examSummary.breakdown", { points: missing.length, times: unknownTime }))}
      {metric(stale ? "oldPages" : "pages", String(lastPdf?.pages ?? "—"), { kind: "pages" }, stale,
        lastPdf ? t("examSummary.revision", { n: lastPdf.revision }) : t("draftPreview.refresh"))}
      {metric("findings", checked ? String(count) : count ? `${count} + ?` : "—", { kind: "findings" },
        !!count, checked ? t("examSummary.findings") : t("examSummary.unchecked"))}
    </div>
  </nav>;
}
