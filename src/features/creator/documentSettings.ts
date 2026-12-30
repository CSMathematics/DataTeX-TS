import { validAssessment, type Assessment } from "./assessment";

export const layouts = ["worksheet", "notes", "exam"] as const;
export type Layout = typeof layouts[number];
export const papers = ["A4", "A5", "Letter"] as const;
export const sides = ["top", "bottom", "left", "right"] as const;
export const textFields = ["subject", "grade", "group", "date", "author", "instructions", "header", "footer", "studentFields"] as const;
export type DocumentSettings = Record<typeof textFields[number], string> & {
  logoId: string;
  paper: typeof papers[number];
  margins: Record<typeof sides[number], number>;
  pageNumbers: boolean;
  font: string;
  fontSize: number;
};
export const engines = ["auto", "pdflatex", "xelatex", "lualatex"] as const;
export type Preset = { layout: Layout; settings: DocumentSettings; engine: typeof engines[number]; assessment?: Assessment };
export type PersonalTemplate = Preset & { name: string };

export function defaults(layout: Layout, studentName: string): DocumentSettings {
  return {
    subject: "", grade: "", group: "", date: "", author: "", instructions: "", header: "", footer: "",
    studentFields: layout === "notes" ? "" : studentName,
    logoId: "", paper: "A4", pageNumbers: true, font: "", fontSize: 11,
    margins: layout === "notes" ? { top: 24, bottom: 24, left: 24, right: 24 }
      : { top: 18, bottom: 18, left: 20, right: 20 },
  };
}

export function validSettings(value: unknown): value is DocumentSettings {
  if (!value || typeof value !== "object") return false;
  const s = value as DocumentSettings;
  return Object.keys(s).length === textFields.length + 6
    && textFields.every(k => typeof s[k] === "string")
    && typeof s.logoId === "string" && typeof s.pageNumbers === "boolean"
    && typeof s.font === "string" && /^[\p{L}\p{N} .()+-]{0,100}$/u.test(s.font)
    && papers.includes(s.paper) && [10, 11, 12, 14].includes(s.fontSize)
    && sides.every(k => Number.isInteger(s.margins?.[k]) && s.margins[k] >= 10 && s.margins[k] <= 50)
    && Object.keys(s.margins).length === sides.length;
}

// Scope logo IDs to their database. A draft embeds its own copy of the settings.
const storageKey = (scope: string) => `datatex:creator:templates:v1:${scope}`;
export function personalTemplates(scope: string): PersonalTemplate[] {
  const items = JSON.parse(localStorage.getItem(storageKey(scope)) ?? "[]");
  if (!Array.isArray(items) || !items.every(item => typeof item?.name === "string" && item.name.trim()
    && layouts.includes(item.layout) && engines.includes(item.engine) && validSettings(item.settings)
    && (item.assessment === undefined || item.layout === "exam" && validAssessment(item.assessment)))) throw Error("invalid_templates");
  return items;
}

export function saveTemplate(scope: string, preset: PersonalTemplate) {
  const items = personalTemplates(scope);
  const name = preset.name.trim();
  if (!name || !layouts.includes(preset.layout) || !engines.includes(preset.engine)
    || !validSettings(preset.settings) || (preset.assessment !== undefined &&
      (preset.layout !== "exam" || !validAssessment(preset.assessment)))) throw Error("invalid_template");
  if (items.some(item => item.name.toLowerCase() === name.toLowerCase())) return false;
  items.push({ name, layout: preset.layout, settings: preset.settings, engine: preset.engine, assessment: preset.assessment });
  localStorage.setItem(storageKey(scope), JSON.stringify(items));
  return true;
}
