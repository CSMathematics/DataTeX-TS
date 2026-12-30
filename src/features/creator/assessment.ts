import { parsePoints, pointsText } from "./points";

// Planning targets only. Applying a preset never edits the exercise tree.
export const profiles = {
  quiz: { minutes: 15, questions: 3, points: 20 },
  hourly: { minutes: 45, questions: 4, points: 20 },
  review: { minutes: 90, questions: 4, points: 20 },
  panhellenic: { minutes: 180, questions: 4, points: 100 },
  university: { minutes: 120, questions: 5, points: 10 },
  diagnostic: { minutes: 30, questions: 10, points: 20 },
  assignment: { minutes: undefined, questions: 1, points: 20 },
  project: { minutes: undefined, questions: 1, points: 100 },
  custom: { minutes: undefined, questions: 1, points: 20 },
} as const;
export type ProfileKind = keyof typeof profiles;
export const profileKinds = Object.keys(profiles) as ProfileKind[];
export const hasAssignment = (kind: ProfileKind) => kind === "assignment" || kind === "project";

interface Assignment {
  deadline: string;
  deliverables: string;
  instructions: string;
  weights: { label: string; basisPoints: number }[];
}
interface Profile {
  kind: ProfileKind;
  language: "el" | "en";
  topic: string;
  minutes?: number;
  questionCount: number;
  assignment?: Assignment;
}
// Older v1 drafts contain just the scale and step, including on worksheets.
export interface Assessment {
  totalPoints: number;
  step: number;
  profile?: Profile;
}

export function presetAssessment(kind: ProfileKind, greek: boolean): Assessment {
  const { minutes, questions, points } = profiles[kind];
  return {
    totalPoints: points, step: 0.25,
    profile: { kind, language: greek ? "el" : "en", topic: "", minutes, questionCount: questions },
  };
}

export function validDeadline(value: string) {
  if (value === "") return true;
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

const integer = (n: number, max: number) => Number.isInteger(n) && n > 0 && n <= max;
const onlyKeys = (value: object, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
export function validAssessment(value: unknown): value is Assessment {
  if (!value || typeof value !== "object") return false;
  const { totalPoints, step, profile: p } = value as Assessment;
  if (![totalPoints, step].every(n => Number.isFinite(n) && n > 0)) return false;
  if (p === undefined) return true;
  if (!p || !onlyKeys(p, ["kind", "language", "topic", "minutes", "questionCount", "assignment"])
    || !profileKinds.includes(p.kind) || !["el", "en"].includes(p.language)
    || typeof p.topic !== "string" || !integer(p.questionCount, 1000)
    || (p.minutes !== undefined && !integer(p.minutes, 10080))
    || !parsePoints(String(totalPoints)) || !parsePoints(String(step))) return false;
  const a = p.assignment;
  return a === undefined || (!!a && onlyKeys(a, ["deadline", "deliverables", "instructions", "weights"])
    && typeof a.deadline === "string" && validDeadline(a.deadline)
    && typeof a.deliverables === "string" && typeof a.instructions === "string"
    && Array.isArray(a.weights) && a.weights.length <= 100 && a.weights.every(w =>
      w && onlyKeys(w, ["label", "basisPoints"]) && typeof w.label === "string"
      && !!w.label.trim() && integer(w.basisPoints, 10000)));
}

export function assessmentForm(assessment: Assessment, greek: boolean) {
  const { profile: p, totalPoints, step } = assessment;
  const a = p?.assignment;
  return {
    kind: p?.kind, language: p?.language ?? (greek ? "el" as const : "en" as const),
    topic: p?.topic ?? "", minutes: String(p?.minutes ?? ""), questions: String(p?.questionCount ?? ""),
    points: pointsText(parsePoints(String(totalPoints)), greek),
    step: pointsText(parsePoints(String(step)), greek),
    deadline: a?.deadline ?? "", deliverables: a?.deliverables ?? "", instructions: a?.instructions ?? "",
    weights: a?.weights.map(w => ({ label: w.label, percent: pointsText(w.basisPoints, greek) })) ?? [],
  };
}
export type AssessmentForm = ReturnType<typeof assessmentForm>;

export function changeProfile(form: AssessmentForm, kind: ProfileKind, greek: boolean) {
  const preset = profiles[kind];
  const step = parsePoints(form.step);
  return {
    ...form, kind, minutes: String(preset.minutes ?? ""), questions: String(preset.questions),
    points: String(preset.points),
    step: pointsText(step && (preset.points * 100) % step === 0 ? step : 25, greek),
  };
}

export function readAssessment(form: AssessmentForm): Assessment | undefined {
  const { kind, language, topic, minutes, questions, points, step, deadline, deliverables, instructions, weights } = form;
  const total = parsePoints(points);
  const increment = parsePoints(step);
  if (!total || !increment || total % increment !== 0) return;
  const scale = { totalPoints: total / 100, step: increment / 100 };
  if (!kind) return scale;
  if (!/^\d+$/.test(questions) || !/^\d*$/.test(minutes)) return;
  const assessment: Assessment = {
    ...scale,
    profile: {
      kind, language, topic, minutes: minutes ? Number(minutes) : undefined, questionCount: Number(questions),
      assignment: deadline || deliverables || instructions || weights.length ? {
        deadline, deliverables, instructions,
        weights: weights.map(w => ({ label: w.label.trim(), basisPoints: parsePoints(w.percent) ?? 0 })),
      } : undefined,
    },
  };
  return validAssessment(assessment) ? assessment : undefined;
}
