export const levels = ["remember", "understand", "apply", "analyze", "evaluate", "create"] as const;
export const questionTypes = ["extended", "short", "trueFalse", "multipleChoice", "matching", "assignment", "other"] as const;

/** Reusable source suggestions. Null explicitly clears a saved value. */
export interface ExerciseProfile {
  difficulty?: number | null;
  estimatedMinutes?: number | null;
  suggestedPoints?: number | null;
  cognitiveLevel?: typeof levels[number] | null;
  questionType?: typeof questionTypes[number] | null;
  assessmentSuitable?: boolean | null;
  learningObjectives?: string[];
  requiredConcepts?: string[];
}

type RawProfile = Partial<Record<keyof ExerciseProfile | "goals", unknown>>;
export function profileSnapshot(metadata?: RawProfile | null) {
  const { difficulty, estimatedMinutes, suggestedPoints, cognitiveLevel, questionType,
    assessmentSuitable, learningObjectives, requiredConcepts, goals } = metadata ?? {};
  return { difficulty, estimatedMinutes, suggestedPoints, cognitiveLevel, questionType,
    assessmentSuitable, learningObjectives: learningObjectives ?? goals, requiredConcepts };
}

export function lines(value: unknown): string[] {
  if (typeof value === "string") return value.split(/\r?\n/);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export const numericKeys = ["estimatedMinutes", "suggestedPoints"] as const;
export const listKeys = ["learningObjectives", "requiredConcepts"] as const;
type NumericKey = typeof numericKeys[number];
export type ProfileInput = Omit<ExerciseProfile, NumericKey> &
  Partial<Record<NumericKey, string | number | null>>;

// Keep unfinished decimal input (including a trailing comma) until save.
function numberValue(key: NumericKey, value: ProfileInput[NumericKey]) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return value;
  const pattern = key === "estimatedMinutes" ? /^\d+$/ : /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
  return pattern.test(value) ? Number(value.replace(",", ".")) : NaN;
}

function uniqueLines(value: unknown) {
  return [...new Set(lines(value).map(text => text.trim()).filter(Boolean))];
}

export function profileErrors(input: ProfileInput) {
  const errors: Partial<Record<keyof ExerciseProfile, string>> = {};
  for (const key of numericKeys) {
    const n = numberValue(key, input[key]);
    if (n != null && (!(n >= 0 && n <= Number.MAX_SAFE_INTEGER)
      || (key === "estimatedMinutes" && !Number.isInteger(n)))) {
      errors[key] = key === "estimatedMinutes" ? "minutesError" : "pointsError";
    }
  }
  for (const key of listKeys) {
    const list = uniqueLines(input[key]);
    if (list.length > 100 || list.some(text => [...text].length > 500)) errors[key] = "listError";
  }
  return errors;
}

export function prepareProfile(input: ProfileInput & { goals?: unknown }) {
  const result = { ...input };
  for (const key of numericKeys) {
    if (key in input) result[key] = numberValue(key, input[key]);
  }
  for (const key of listKeys) {
    if (Array.isArray(input[key]) && input[key].every(item => typeof item === "string")) {
      result[key] = uniqueLines(input[key]);
    }
  }
  if ("learningObjectives" in input) delete result.goals;
  return result;
}
