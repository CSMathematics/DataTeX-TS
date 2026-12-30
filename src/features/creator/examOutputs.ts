import type { TFunction } from "i18next";
import type { DocumentDraft } from "./documentDraft";

export const examEditions = ["student", "teacher", "answers", "answerSheet", "scoreSheet"] as const;
export type ExamEdition = typeof examEditions[number];

export function activeEdition(draft: DocumentDraft, edition?: ExamEdition) {
  return draft.type === "exam" ? edition ?? "student" : undefined;
}

export function safeOutputName(value: string) {
  return value.trim().replace(/[\\/:*?"<>|\r\n]/g, "-");
}

export function defaultOutputName(draft: DocumentDraft, edition: ExamEdition | undefined, t: TFunction) {
  const title = safeOutputName(draft.title) || t("draftOutput.untitled");
  if (draft.type !== "exam" || !edition) return title;
  const group = safeOutputName(draft.settings?.group ?? "");
  return [title, t(`examOutput.files.${edition}`), group].filter(Boolean).join(" - ");
}

export function editionLabel(edition: ExamEdition | undefined, t: TFunction) {
  return t(`examOutput.editions.${edition ?? "student"}`);
}
