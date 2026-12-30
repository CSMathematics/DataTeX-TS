import { describe, expect, it } from "vitest";
import {
  assessmentForm, changeProfile, presetAssessment, profileKinds, readAssessment, validAssessment,
} from "./assessment";
import { applyDraftAction, createDocumentDraft, parseDraft, serializeDraft, startDraft } from "./documentDraft";
import { defaults, personalTemplates, saveTemplate } from "./documentSettings";

describe("assessment profiles", () => {
  it.each(profileKinds)("round trips %s in either input locale", kind => {
    for (const greek of [true, false]) {
      const preset = presetAssessment(kind, greek);
      expect(validAssessment(preset)).toBe(true);
      const form = assessmentForm(preset, greek);
      expect(readAssessment(form)).toEqual(preset);
      const custom = readAssessment({ ...form, topic: "Όρια", minutes: "75", questions: "8",
        step: greek ? "0,05" : "0.05", points: greek ? "20,05" : "20.05" });
      expect(custom).toMatchObject({ totalPoints: 20.05, profile: { kind, topic: "Όρια", minutes: 75, questionCount: 8 } });
      expect(assessmentForm(custom!, greek).points).toBe(greek ? "20,05" : "20.05");
    }
  });

  it("keeps the assignment in the draft through switching, saving and undoing", () => {
    const form = {
      ...assessmentForm(presetAssessment("assignment", true), true),
      deadline: "2028-02-29", instructions: "Μία σελίδα", deliverables: "PDF", topic: "Όρια",
      weights: ["40", "25", "20", "15"].map((percent, i) => ({ label: `K${i}`, percent })),
    };
    const assessment = readAssessment(form)!;
    expect(assessment.profile?.assignment?.weights.map(w => w.basisPoints)).toEqual([4000, 2500, 2000, 1500]);
    expect(readAssessment(changeProfile(form, "quiz", true))?.profile?.assignment).toEqual(assessment.profile?.assignment);
    const changed = changeProfile({ ...form, points: "21", step: "0,3" }, "quiz", true);
    expect(changed.step).toBe("0,25");
    expect(readAssessment(changed)?.profile?.assignment).toEqual(assessment.profile?.assignment);
    expect(changeProfile({ ...form, step: "0.05" }, "hourly", false).step).toBe("0.05");
    const draft = createDocumentDraft("Εργασία", { scope: "db", items: [{ id: "q", path: "q.tex", collection: "x" }] });
    const exam = applyDraftAction(startDraft(draft), { type: "configure", layout: "exam",
      engine: "auto", title: draft.title, assessment, settings: defaults("exam", "") });
    const notes = applyDraftAction(exam, { type: "configure", layout: "notes", engine: "auto", title: draft.title });
    expect(notes.current.root).toBe(draft.root);
    expect(parseDraft(serializeDraft(notes.current)).assessment).toEqual(assessment);
    expect(applyDraftAction(notes, { type: "undo" }).current).toMatchObject({ type: "exam", assessment });
    const template = { name: "Εργασία", layout: "exam" as const, engine: "auto" as const,
      settings: defaults("exam", ""), assessment };
    expect(saveTemplate("assessments", template)).toBe(true);
    expect(personalTemplates("assessments")).toEqual([template]);
    expect(personalTemplates("another")).toEqual([]);
  });

  it("accepts unfinished totals and rejects malformed profile data on reload", () => {
    const form = assessmentForm(presetAssessment("project", false), false);
    const weights = [{ label: "Analysis", percent: "33.33" }];
    const a = readAssessment({ ...form, weights })!;
    expect(a.profile?.assignment?.weights[0].basisPoints).toBe(3333);
    for (const fields of [{ questions: "0" }, { questions: "1.1" }, { minutes: "10081" }, { minutes: "4e2" },
      { deadline: "2027-02-29" }, { deadline: "2027-04-31" }, { points: "0" }, { points: "10.999" },
      { weights: [{ label: " ", percent: "20" }] }, { weights: [{ label: "A", percent: "100.01" }] }]) {
      expect(readAssessment({ ...form, ...fields })).toBeUndefined();
    }
    for (const fields of [{ kind: "official" }, { language: "bad" }, { assignment: null },
      { questionCount: 1001 }, { minutes: 0 }, { topic: 123 }]) {
      expect(() => parseDraft(serializeDraft({ ...createDocumentDraft("A"),
        assessment: { ...a, profile: Object.assign({}, a.profile!, fields) } }))).toThrow();
    }
  });
});
