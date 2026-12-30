import { ActionIcon, Button, Group, NativeSelect, SimpleGrid, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import {
  changeProfile, hasAssignment, profileKinds, validDeadline,
  type Assessment, type AssessmentForm, type ProfileKind,
} from "./assessment";
import { parsePoints, pointsText, scaleOf } from "./points";

export function ProfilePicker({ kind, disabled, onChange }: {
  kind?: ProfileKind; disabled?: boolean; onChange: (kind: ProfileKind) => void;
}) {
  const { t } = useTranslation();
  const options = profileKinds.map(value => ({ value, label: t(`assessment.kinds.${value}`) }));
  return <NativeSelect label={t("assessment.profile")} value={kind ?? ""} disabled={disabled}
    data={kind ? options : [{ value: "", label: t("assessment.choose") }, ...options]}
    onChange={e => onChange(e.currentTarget.value as ProfileKind)}/>;
}

export function AssessmentSummary({ assessment }: { assessment: Assessment }) {
  const { t, i18n } = useTranslation();
  const { profile } = assessment;
  if (!profile) return null;
  const { kind, minutes, questionCount, assignment } = profile;
  const greek = i18n.language.startsWith("el");
  const { total, step } = scaleOf(assessment);
  const each = total && step && questionCount > 1 && total % (step * questionCount) === 0
    ? ` (${questionCount} × ${pointsText(total / questionCount, greek)})` : "";
  return <Text size="sm" style={{ overflowWrap: "anywhere" }}>
    {[t(`assessment.kinds.${kind}`), minutes && `${minutes}′`, t("assessment.count", { n: questionCount }),
      t("assessment.total", { n: pointsText(total, greek) }) + each,
      hasAssignment(kind) && assignment?.deadline && `${t("assessment.deadline")}: ${assignment.deadline}`]
      .filter(Boolean).join(" · ")}
  </Text>;
}

type ScaleForm = Pick<AssessmentForm, "points" | "step">;
export function ScaleFields({ form, update, focusTotal }: { form: ScaleForm; update: (patch: Partial<ScaleForm>) => void; focusTotal?: boolean }) {
  const { t } = useTranslation();
  const total = parsePoints(form.points);
  const step = parsePoints(form.step);
  return <>
    <Group gap="xs" role="group" aria-label={t("grading.scale")}>
      <Text size="sm" fw={500}>{t("grading.scale")}</Text>
      {[10, 20, 100].map(n => <Button key={n} size="xs" variant={total === n * 100 ? "light" : "default"}
        aria-pressed={total === n * 100} onClick={() => update({ points: String(n) })}>{n}</Button>)}
    </Group>
    <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
      <TextInput data-autofocus={focusTotal} label={t("assessment.points")} required inputMode="decimal" value={form.points}
        error={!total ? t("assessment.pointsError") : undefined}
        onChange={e => update({ points: e.currentTarget.value })}/>
      <TextInput label={t("grading.step")} required inputMode="decimal" value={form.step}
        error={!step ? t("assessment.pointsError") : total && total % step ? t("grading.incompatible") : undefined}
        onChange={e => update({ step: e.currentTarget.value })}/>
    </SimpleGrid>
  </>;
}

export function AssessmentFields({ form, onChange, focus }: {
  focus?: "total" | "duration";
  form: AssessmentForm; onChange: (form: AssessmentForm) => void;
}) {
  const { t, i18n } = useTranslation();
  const label = (key: string) => t(`assessment.${key}`);
  const update = (patch: Partial<AssessmentForm>) => onChange({ ...form, ...patch });
  const { weights } = form;
  const percentages = weights.map(w => parsePoints(w.percent) ?? 0);
  const sum = percentages.reduce((n, value) => n + value, 0);
  const greek = i18n.language.startsWith("el");
  const weight = (index: number, patch: Partial<typeof weights[number]>) =>
    update({ weights: weights.map((w, i) => i === index ? { ...w, ...patch } : w) });
  const numberField = (key: "minutes" | "questions", max: number) => (
    <TextInput label={label(key)} inputMode="numeric" value={form[key]} required={key === "questions"}
      data-autofocus={key === "minutes" && focus === "duration" || undefined}
      error={key === "minutes" && !form[key] || /^\d+$/.test(form[key]) && +form[key] > 0 && +form[key] <= max
        ? undefined : t("assessment.range", { max })}
      onChange={e => update({ [key]: e.currentTarget.value })}/>
  );
  return <Stack gap="xs">
    <ProfilePicker kind={form.kind} onChange={kind => onChange(changeProfile(form, kind, greek))}/>
    <Text size="xs" c="dimmed">{label("presetHelp")}</Text>
    {form.kind && <>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
        <TextInput label={label("topic")} value={form.topic} onChange={e => update({ topic: e.currentTarget.value })}/>
        <NativeSelect label={label("language")} value={form.language}
          data={["el", "en"].map(value => ({ value, label: t(`creator.page.hintLanguages.${value}`) }))}
          onChange={e => update({ language: e.currentTarget.value as AssessmentForm["language"] })}/>
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
        {numberField("minutes", 10080)}
        {numberField("questions", 1000)}
      </SimpleGrid>
    </>}
    <ScaleFields form={form} update={update} focusTotal={focus === "total" || undefined}/>
    <Text size="xs" c="dimmed">{t("grading.scaleHelp")}</Text>
    {form.kind && <>
      {hasAssignment(form.kind) && <>
        <TextInput type="date" label={label("deadline")} value={form.deadline} min="0001-01-01" max="9999-12-31"
          error={!validDeadline(form.deadline) ? label("invalidDate") : undefined}
          onChange={e => update({ deadline: e.currentTarget.value })}/>
        <Textarea label={label("deliverables")} value={form.deliverables} autosize minRows={2} maxRows={6}
          onChange={e => update({ deliverables: e.currentTarget.value })}/>
        <Textarea label={label("instructions")} value={form.instructions} autosize minRows={2} maxRows={6}
          onChange={e => update({ instructions: e.currentTarget.value })}/>
        <Group justify="space-between" gap="xs">
          <Text size="sm" fw={500}>{label("weights")}</Text>
          <Button size="compact-sm" variant="subtle" disabled={weights.length >= 100}
            onClick={() => update({ weights: [...weights, { label: "", percent: "" }] })}>{label("add")}</Button>
        </Group>
        {weights.map((w, i) => <Group key={i} gap="xs" align="start" wrap="nowrap">
          <TextInput style={{ flex: 1, minWidth: 0 }} aria-label={t("assessment.criterion", { n: i + 1 })}
            placeholder={t("assessment.criterion", { n: i + 1 })} value={w.label} error={!w.label.trim()}
            onChange={e => weight(i, { label: e.currentTarget.value })}/>
          <TextInput w={90} aria-label={t("assessment.percent", { n: i + 1 })} rightSection="%" inputMode="decimal"
            value={w.percent} error={!percentages[i] || percentages[i] > 10000}
            onChange={e => weight(i, { percent: e.currentTarget.value })}/>
          <ActionIcon size="lg" variant="subtle" color="red" aria-label={t("assessment.remove", { n: i + 1 })}
            onClick={() => update({ weights: weights.filter((_, j) => i !== j) })}><IconTrash size={16}/></ActionIcon>
        </Group>)}
        {!!weights.length && <Text size="sm" role="status" c={sum === 10000 ? undefined : "orange"}>
          {t("assessment.sum", { n: pointsText(sum, greek) })} {sum !== 10000 && label("pending")}
        </Text>}
      </>}
      <Text size="xs" c="dimmed">{label("outputHelp")}</Text>
    </>}
  </Stack>;
}
