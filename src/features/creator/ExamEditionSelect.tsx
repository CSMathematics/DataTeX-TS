import { NativeSelect, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { examEditions, type ExamEdition } from "./examOutputs";
import type { DocumentDraft } from "./documentDraft";

export function ExamEditionSelect({ draft, edition, onChange, disabled }: {
  draft: DocumentDraft; edition?: ExamEdition; onChange?: (edition: ExamEdition) => void; disabled?: boolean;
}) {
  const { t } = useTranslation();
  if (draft.type !== "exam") return null;
  const current = edition ?? "student";
  const group = draft.settings?.group.trim() || t("examOutput.generalGroup");
  return <Stack gap={2} style={{ minWidth: 0 }}>
    <NativeSelect size="xs" label={t("examOutput.edition")} value={current} disabled={disabled}
      data={examEditions.map(value => ({ value, label: t(`examOutput.editions.${value}`) }))}
      onChange={event => onChange?.(event.currentTarget.value as ExamEdition)}/>
    <Text size="xs" fw={600} role="status" data-exam-edition={current} style={{ overflowWrap: "anywhere" }}>
      {t("examOutput.label", { edition: t(`examOutput.editions.${current}`), group })}
    </Text>
  </Stack>;
}
