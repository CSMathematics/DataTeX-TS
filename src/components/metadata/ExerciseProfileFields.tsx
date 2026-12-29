import { Fieldset, Select, SimpleGrid, Stack, Textarea, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { profileEnabled } from "../../features/creator/availability";
import { levels, lines, listKeys, numericKeys, profileErrors, questionTypes, type ProfileInput } from "../../types/exerciseProfile";

export function ExerciseProfileFields({ value, onChange }: {
  value: ProfileInput & { goals?: unknown };
  onChange: (patch: ProfileInput) => void;
}) {
  const { t } = useTranslation();
  const errors = profileErrors(value);
  const label = (key: string) => t(`exerciseProfile.${key}`);
  const clear = (name: string) => ({
    "aria-label": `${t("common.clear")}: ${name}`, "aria-hidden": false, tabIndex: 0,
  });
  const difficulty = <Select label={t("database.columns.difficulty")} placeholder={label("unknown")} clearable
    clearButtonProps={clear(t("database.columns.difficulty"))}
    data={["1", "2", "3", "4", "5"]} value={value.difficulty ? String(value.difficulty) : null}
    onChange={next => onChange({ difficulty: next ? Number(next) : null })}/>;
  if (!profileEnabled) return difficulty;
  const choice = (key: "cognitiveLevel" | "questionType", options: readonly string[]) => {
    const current = value[key];
    const data = options.map(option => ({ value: option, label: label(option) }));
    if (typeof current === "string" && current && !options.includes(current)) {
      data.push({ value: current, label: current });
    }
    return <Select clearable label={label(key)} placeholder={label("unknown")} data={data}
      clearButtonProps={clear(label(key))}
      value={typeof current === "string" ? current : null} onChange={next => onChange({ [key]: next })}/>;
  };
  return <Fieldset legend={label("title")} p="sm" style={{ minWidth: 0 }}>
    <Stack gap="sm">
      {difficulty}
      <SimpleGrid type="container" cols={{ base: 1, "320px": 2 }} spacing="xs">
        {numericKeys.map(key => <TextInput key={key} label={label(key)} placeholder={label("unknown")}
          inputMode={key === "estimatedMinutes" ? "numeric" : "decimal"} value={value[key] ?? ""}
          error={errors[key] && label(errors[key])}
          onChange={event => onChange({ [key]: event.currentTarget.value })}/>)}
      </SimpleGrid>
      {choice("cognitiveLevel", levels)}
      {choice("questionType", questionTypes)}
      <Select clearable label={label("assessmentSuitable")} placeholder={label("unknown")}
        clearButtonProps={clear(label("assessmentSuitable"))}
        value={typeof value.assessmentSuitable === "boolean" ? String(value.assessmentSuitable) : null}
        data={[{ value: "true", label: label("yes") }, { value: "false", label: label("no") }]}
        onChange={next => onChange({ assessmentSuitable: next === null ? null : next === "true" })}/>
      {listKeys.map(key => <Textarea autosize minRows={2} maxRows={6} key={key}
        label={label(key)} description={label("perLine")} error={errors[key] && label(errors[key])}
        value={lines(key === "learningObjectives" ? value[key] ?? value.goals : value[key]).join("\n")}
        onChange={event => onChange({ [key]: event.currentTarget.value.split("\n") })}/>)}
    </Stack>
  </Fieldset>;
}
