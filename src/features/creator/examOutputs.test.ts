import type { TFunction } from "i18next";
import { expect, it } from "vitest";
import { createDocumentDraft } from "./documentDraft";
import { defaults } from "./documentSettings";
import { presetAssessment } from "./assessment";
import { activeEdition, defaultOutputName, safeOutputName } from "./examOutputs";

const names: Record<string, string> = {
  "draftOutput.untitled": "Document",
  "examOutput.files.student": "Student paper",
  "examOutput.files.teacher": "Teacher solutions",
  "examOutput.files.answers": "Short answers",
  "examOutput.files.answerSheet": "Answer sheet",
  "examOutput.files.scoreSheet": "Grade sheet",
};
const t = ((key: string) => names[key] ?? key) as unknown as TFunction;

it("defaults exams to the student edition and includes audience and group in filenames", () => {
  const base = createDocumentDraft("Εξετάσεις / 2026");
  expect(activeEdition(base)).toBeUndefined();
  expect(activeEdition(base, "teacher")).toBeUndefined();
  const exam = {
    ...base, type: "exam" as const, template: "exam", assessment: presetAssessment("hourly", true),
    settings: { ...defaults("exam", ""), group: "Γ2" },
  };
  expect(activeEdition(exam)).toBe("student");
  expect(activeEdition(exam, "teacher")).toBe("teacher");
  expect(defaultOutputName(exam, "student", t)).toBe("Εξετάσεις - 2026 - Student paper - Γ2");
  expect(defaultOutputName(exam, "teacher", t)).toBe("Εξετάσεις - 2026 - Teacher solutions - Γ2");
  expect(defaultOutputName({ ...exam, settings: { ...exam.settings, group: "" } }, "teacher", t))
    .toBe("Εξετάσεις - 2026 - Teacher solutions");
  expect(safeOutputName(" A/B:C? ")).toBe("A-B-C-");
  expect(defaultOutputName({ ...base, title: "" }, undefined, t)).toBe("Document");
});
