import { useState } from "react";
import { Alert, Button, Group, Modal, NativeSelect, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { DocumentDraft } from "./documentDraft";
import { gradeTree, parsePoints, pointsText } from "./points";
import { analyzeRules, savedMinutes, validRules, type GradingRules, type RuleItem, type RuleReport } from "./gradingRules";

const fields = ["wrong", "help", "floor", "cap"] as const;

export function RulesSummary({ rules, report }: { rules: GradingRules; report: RuleReport }) {
  const { t, i18n } = useTranslation();
  const fmt = (n: number) => pointsText(n, i18n.language.startsWith("el"));
  const span = (a: number, b: number) => a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`;
  return <Stack gap={4} style={{ overflowWrap: "anywhere" }}>
    <Text size="sm" fw={600} role="status">{t("rules.summary", {
      base: span(report.min, report.max), bonus: fmt(report.bonus),
      low: fmt(report.minimum), high: fmt(report.maximum),
    })}</Text>
    {report.groups.map((g, index) => <Text key={index} size="sm">
      {t("rules.choice", { index: index + 1, k: g.take, n: g.ids.length, points: span(g.points.min, g.points.max) })}
      {" · "}{g.members.map(m => m.code || m.label).join(", ")}
      {!g.members.some(m => !savedMinutes(rules, m.id)) && ` · ${g.time.min}–${g.time.max}′`}
    </Text>)}
    {!!report.groups.length && !report.missingTime.length && <Text size="sm">{t("rules.timeRange", {
      min: report.shortest, max: report.longest,
    })}</Text>}
    <Text size="xs">{fields.filter(key => rules[key] !== undefined)
      .map(key => `${t(`rules.${key}`)}: ${fmt(rules[key]!)}`).join(" · ")}</Text>
    {!!report.issues.length && <Alert role="alert" color="orange" title={t("rules.blocked")}>
      {report.issues.map(code => <div key={code}>{t(`rules.issue.${code}`)}
        {code === "time" && ` ${report.missingTime.map(item => item.label).join(", ")}`}
      </div>)}
    </Alert>}
  </Stack>;
}

export function RulesDialog({ draft, grades, items, disabled, onClose, onApply, focusMinutes }: {
  focusMinutes?: string;
  draft: DocumentDraft; grades: ReturnType<typeof gradeTree>; items: RuleItem[]; disabled: boolean;
  onClose: () => void; onApply: (rules?: GradingRules) => void;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (n?: number) => pointsText(n, i18n.language.startsWith("el"));
  const saved = draft.gradingRules;
  const [groups, setGroups] = useState(() => saved?.groups.map(g => ({ ...g, take: String(g.take) })) ?? []);
  const [bonus, setBonus] = useState(() => saved?.bonus ?? []);
  const [times, setTimes] = useState(() => new Map(items.map(item => [item.id,
    String((saved && savedMinutes(saved, item.id)) ?? item.minutes ?? "")])));
  const [amounts, setAmounts] = useState(() => Object.fromEntries(fields.map(key => [key, fmt(saved?.[key])])));
  const options = [{ value: "", label: t("rules.required") }, { value: "bonus", label: t("rules.bonus") },
    ...groups.map((_, i) => ({ value: String(i), label: t("rules.group", { n: i + 1 }) }))];
  const available = new Set(items.map(item => item.id));
  const stale = [...bonus, ...groups.flatMap(g => g.ids)].some(id => !available.has(id));
  function assign(id: string, value: string) {
    setBonus([...bonus.filter(key => key !== id), ...(value === "bonus" ? [id] : [])]);
    setGroups(groups.map((g, i) => ({ ...g,
      ids: [...g.ids.filter(key => key !== id), ...(value === String(i) ? [id] : [])],
    })));
  }
  const rules: GradingRules = {
    groups: groups.map(g => ({ take: /^\d+$/.test(g.take) ? Number(g.take) : 0, ids: g.ids })), bonus,
    minutes: Object.fromEntries(groups.length ? [...times].filter(([id, n]) => n && !bonus.includes(id))
      .map(([id, n]) => [id, /^\d+$/.test(n) ? Number(n) : 0]) : []),
  };
  const errors = new Set<string>();
  for (const key of fields) {
    const text = amounts[key].trim();
    if (!text) continue;
    const negative = key === "floor" && text.startsWith("-");
    const value = parsePoints(negative ? text.slice(1) : text);
    if (value === null || (key === "floor" ? !negative && value > 0 : !value)) errors.add(key);
    else rules[key] = negative ? -value : value;
  }
  const active = !!groups.length || !!bonus.length || fields.some(key => amounts[key].trim());
  const valid = !errors.size && validRules(rules);
  const report = active && valid ? analyzeRules(draft, grades, items, rules) : undefined;
  return <Modal opened size="xl" title={t("rules.title")} onClose={onClose} closeOnClickOutside={false}
    closeButtonProps={{ "aria-label": t("common.close") }}>
    <Stack gap="sm">
      <Text size="sm">{t("rules.intro")}</Text>
      <Group justify="space-between">
        <Button size="xs" variant="light" onClick={() => setGroups([...groups, { ids: [], take: "1" }])}>
          {t("rules.add")}
        </Button>
        {stale && <Button size="xs" variant="default" onClick={() => {
          setGroups(groups.map(g => ({ ...g, ids: g.ids.filter(id => available.has(id)) })));
          setBonus(bonus.filter(id => available.has(id)));
        }}>{t("rules.removeStale")}</Button>}
      </Group>
      {groups.map((g, i) => <Group key={i} align="end" gap="xs">
        <TextInput w={190} inputMode="numeric" label={t("rules.take", { n: i + 1, total: g.ids.length })}
          value={g.take} onChange={event => {
            const take = event.currentTarget.value;
            setGroups(groups.map((other, j) => i === j ? { ...g, take } : other));
          }}/>
        <Button variant="subtle" color="red" size="xs" onClick={() => setGroups(groups.filter(row => row !== g))}>
          {t("rules.remove", { n: i + 1 })}
        </Button>
      </Group>)}
      {groups.some((g, i) => rules.groups[i].take < 1 || rules.groups[i].take >= g.ids.length) &&
        <Text size="sm" c="red" role="alert">{t("rules.invalidGroup")}</Text>}
      {!!groups.length && <Text size="xs" c="dimmed">{t("rules.minutesHelp")}</Text>}
      <Stack gap="xs" mah={300} style={{ overflowY: "auto" }}>
        {items.map(item => {
          const index = groups.findIndex(g => g.ids.includes(item.id));
          const extra = bonus.includes(item.id);
          const time = times.get(item.id) ?? "";
          return <Group key={item.id} gap="xs" align="center">
            <Text size="sm" style={{ flex: "1 1 150px", overflowWrap: "anywhere" }}>{item.label} · {item.missing ? "—" : fmt(item.points)}</Text>
            <NativeSelect size="xs" w={154} aria-label={`${t("rules.role")} · ${item.label}`} data={options}
              value={extra ? "bonus" : index < 0 ? "" : String(index)}
              onChange={e => assign(item.id, e.currentTarget.value)}/>
            {!!groups.length && !extra && <TextInput w={85} size="xs" inputMode="numeric"
              data-autofocus={focusMinutes === item.id || undefined}
              placeholder={t("rules.minutes")} aria-label={`${t("rules.minutes")} · ${item.label}`} value={time}
              error={!!time && (!/^\d+$/.test(time) || +time < 1 || +time > 10080)}
              onChange={e => setTimes(new Map(times).set(item.id, e.currentTarget.value))}/>}
          </Group>;
        })}
      </Stack>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
        {fields.map(key => <TextInput key={key} label={t(`rules.${key}`)} inputMode={key === "floor" ? "text" : "decimal"}
          value={amounts[key]} error={errors.has(key) ? t("rules.invalidAmount") : undefined}
          onChange={e => setAmounts({ ...amounts, [key]: e.currentTarget.value })}/>)}
      </SimpleGrid>
      <Text size="xs" c="dimmed">{t("rules.policy")}</Text>
      {report && <RulesSummary rules={rules} report={report}/>}
      <Group justify="end">
        {saved && <Button color="red" variant="subtle" disabled={disabled} onClick={() => onApply()}>{t("rules.clear")}</Button>}
        <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
        <Button disabled={disabled || !valid || !active || !!report?.issues.length} onClick={() => onApply(rules)}>
          {t("common.save")}
        </Button>
      </Group>
    </Stack>
  </Modal>;
}
