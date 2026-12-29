import { NumberInput, SimpleGrid, Textarea, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { lines, profileErrors } from "../../types/exerciseProfile";
import type { SolutionMetadata } from "./useSolutionLibrary";

type Details = Pick<SolutionMetadata, "estimatedMinutes" | "requiredConcepts" | "solutionGrade" | "solutionExtent">;

export function MethodFields({ value, onChange }: { value: Details; onChange: (patch: Details) => void }) {
  const { t } = useTranslation();
  const errors = profileErrors(value);
  return <>
    <SimpleGrid type="container" cols={{ base: 1, "320px": 2 }} spacing="xs">
      <NumberInput label={t("exerciseProfile.estimatedMinutes")} placeholder={t("exerciseProfile.unknown")}
        value={value.estimatedMinutes ?? ""} allowDecimal={false} allowNegative={false} max={Number.MAX_SAFE_INTEGER}
        error={errors.estimatedMinutes && t(`exerciseProfile.${errors.estimatedMinutes}`)}
        onChange={minutes => onChange({ estimatedMinutes: minutes === "" ? null : Number(minutes) })}/>
      <TextInput label={t("answers.grade")} value={value.solutionGrade ?? ""} maxLength={200}
        onChange={event => onChange({ solutionGrade: event.currentTarget.value })}/>
    </SimpleGrid>
    <TextInput label={t("answers.extent")} placeholder={t("answers.extentHint")} maxLength={200}
      value={value.solutionExtent ?? ""} onChange={event => onChange({ solutionExtent: event.currentTarget.value })}/>
    <Textarea label={t("answers.concepts")} description={t("exerciseProfile.perLine")}
      value={lines(value.requiredConcepts).join("\n")} autosize minRows={2} maxRows={5}
      error={errors.requiredConcepts && t(`exerciseProfile.${errors.requiredConcepts}`)}
      onChange={event => onChange({ requiredConcepts: event.currentTarget.value.split("\n") })}/>
  </>;
}
