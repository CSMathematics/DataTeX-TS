import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { levels, lines, listKeys, profileSnapshot, questionTypes, type ExerciseProfile } from "../../types/exerciseProfile";

export function profileSummary(t: TFunction, metadata?: ExerciseProfile, detailed = false) {
  const p = profileSnapshot(metadata);
  const parts: string[] = [];
  const label = (key: string) => t(`exerciseProfile.${key}`);
  if (typeof p.difficulty === "number" && Number.isInteger(p.difficulty) && p.difficulty >= 1 && p.difficulty <= 5) {
    parts.push(`${t("database.basket.level")}: ${p.difficulty}/5`);
  }
  if (typeof p.estimatedMinutes === "number" && Number.isSafeInteger(p.estimatedMinutes) && p.estimatedMinutes >= 0) {
    parts.push(`${p.estimatedMinutes}′`);
  }
  if (typeof p.suggestedPoints === "number" && Number.isFinite(p.suggestedPoints) && p.suggestedPoints >= 0) {
    parts.push(`${label("suggestedPoints")}: ${p.suggestedPoints}`);
  }
  if (detailed) {
    for (const [key, options] of [["cognitiveLevel", levels], ["questionType", questionTypes]] as const) {
      const value = p[key];
      if (typeof value === "string" && value) {
        parts.push(`${label(key)}: ${options.some(option => option === value) ? label(value) : value}`);
      }
    }
    if (typeof p.assessmentSuitable === "boolean") {
      parts.push(`${label("assessmentSuitable")}: ${label(p.assessmentSuitable ? "yes" : "no")}`);
    }
    for (const key of listKeys) {
      const items = lines(p[key]).filter(Boolean);
      if (items.length) parts.push(`${label(key)}: ${items.join(", ")}`);
    }
  }
  return parts;
}

export function ExerciseSummary({ metadata }: { metadata?: ExerciseProfile }) {
  const { t } = useTranslation();
  const parts = profileSummary(t, metadata, true);
  if (!parts.length) return null;
  return <Stack gap={3} style={{ overflowWrap: "anywhere" }}>
    <Text size="sm" fw={600}>{t("exerciseProfile.source")}</Text>
    {parts.map((part, i) => <Text key={i} size="xs">{part}</Text>)}
  </Stack>;
}
