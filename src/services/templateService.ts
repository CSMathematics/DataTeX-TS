import previewManifest from "../templates/generated/previewManifest.json";
import catalogFields from "../templates/catalogFields.json";

import examEl from "../templates/latex/exam/el.tex?raw";
import examEn from "../templates/latex/exam/en.tex?raw";
import worksheetEl from "../templates/latex/worksheet/el.tex?raw";
import worksheetEn from "../templates/latex/worksheet/en.tex?raw";
import notesEl from "../templates/latex/notes/el.tex?raw";
import notesEn from "../templates/latex/notes/en.tex?raw";
import lessonPlanEl from "../templates/latex/lesson-plan/el.tex?raw";
import lessonPlanEn from "../templates/latex/lesson-plan/en.tex?raw";
import formulaSheetEl from "../templates/latex/formula-sheet/el.tex?raw";
import formulaSheetEn from "../templates/latex/formula-sheet/en.tex?raw";
import homeworkEl from "../templates/latex/homework/el.tex?raw";
import homeworkEn from "../templates/latex/homework/en.tex?raw";
import presentationEl from "../templates/latex/presentation/el.tex?raw";
import presentationEn from "../templates/latex/presentation/en.tex?raw";
import articleEl from "../templates/latex/article/el.tex?raw";
import articleEn from "../templates/latex/article/en.tex?raw";
import thesisEl from "../templates/latex/thesis/el.tex?raw";
import thesisEn from "../templates/latex/thesis/en.tex?raw";
import bookEl from "../templates/latex/book/el.tex?raw";
import bookEn from "../templates/latex/book/en.tex?raw";
import labReportEl from "../templates/latex/lab-report/el.tex?raw";
import labReportEn from "../templates/latex/lab-report/en.tex?raw";
import technicalReportEl from "../templates/latex/technical-report/el.tex?raw";
import technicalReportEn from "../templates/latex/technical-report/en.tex?raw";
import letterEl from "../templates/latex/letter/el.tex?raw";
import letterEn from "../templates/latex/letter/en.tex?raw";
import cvEl from "../templates/latex/cv/el.tex?raw";
import cvEn from "../templates/latex/cv/en.tex?raw";
import posterEl from "../templates/latex/poster/el.tex?raw";
import posterEn from "../templates/latex/poster/en.tex?raw";
import meetingMinutesEl from "../templates/latex/meeting-minutes/el.tex?raw";
import meetingMinutesEn from "../templates/latex/meeting-minutes/en.tex?raw";
import standaloneEl from "../templates/latex/standalone/el.tex?raw";
import standaloneEn from "../templates/latex/standalone/en.tex?raw";

export type TemplateLanguage = "el" | "en";
export type TemplateCategory =
  | "education"
  | "academic"
  | "professional"
  | "graphics";
export type TemplateEngine = "pdflatex" | "xelatex" | "lualatex";

export interface LocalizedText {
  el: string;
  en: string;
}

export interface TemplatePreview {
  pdfUrl: string;
  thumbnailUrl: string;
  pages: string[];
  pageCount: number;
}

export interface TemplateField {
  key: string;
  token: string;
  label: LocalizedText;
  placeholder?: LocalizedText;
  defaultValue: LocalizedText;
  multiline?: boolean;
}

export type TemplateFieldValues = Record<string, string>;

export interface Template {
  id: string;
  category: TemplateCategory;
  tags: string[];
  icon: string;
  engine: TemplateEngine;
  packages: string[];
  featured: boolean;
  name: LocalizedText;
  description: LocalizedText;
  defaultFilename: LocalizedText;
  fields: TemplateField[];
  content: Record<TemplateLanguage, string>;
  preview: Record<TemplateLanguage, TemplatePreview>;
}

interface PreviewManifestEntry {
  pageCount: number;
  sourceHash: string;
}

const manifest = previewManifest as Record<
  string,
  Partial<Record<TemplateLanguage, PreviewManifestEntry>>
>;

const templateFields = catalogFields as Record<
  string,
  { fields: TemplateField[] }
>;

const buildPreview = (id: string, language: TemplateLanguage): TemplatePreview => {
  const base = `/template-previews/${id}/${language}`;
  const pageCount = manifest[id]?.[language]?.pageCount ?? 0;
  return {
    pdfUrl: `${base}/preview.pdf`,
    thumbnailUrl: `${base}/thumb.png`,
    pages: Array.from({ length: pageCount }, (_, index) => `${base}/page-${index + 1}.png`),
    pageCount,
  };
};

const createTemplate = (
  input: Omit<Template, "content" | "preview" | "featured" | "fields"> & {
    featured?: boolean;
    sources: Record<TemplateLanguage, string>;
  },
): Template => ({
  ...input,
  fields: templateFields[input.id]?.fields ?? [],
  featured: input.featured ?? false,
  content: input.sources,
  preview: {
    el: buildPreview(input.id, "el"),
    en: buildPreview(input.id, "en"),
  },
});

export const templates: Template[] = [
  createTemplate({
    id: "exam",
    category: "education",
    tags: ["math", "exam", "teacher", "test"],
    icon: "file-pen",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "geometry",
      "titlesec",
      "tcolorbox",
      "fancyhdr",
      "multicol",
      "enumitem",
    ],
    featured: true,
    name: { el: "Διαγώνισμα", en: "Exam Paper" },
    description: {
      el: "Πρότυπο για ωριαία τεστ ή τρίωρα διαγωνίσματα με θέματα και μονάδες.",
      en: "Template for timed tests or exams with structured parts and points.",
    },
    defaultFilename: { el: "diagonisma.tex", en: "exam.tex" },
    sources: { el: examEl, en: examEn },
  }),
  createTemplate({
    id: "worksheet",
    category: "education",
    tags: ["math", "practice", "worksheet", "teacher"],
    icon: "list-check",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "geometry",
      "titlesec",
      "tcolorbox",
      "enumitem",
      "fancyhdr",
    ],
    featured: true,
    name: { el: "Φυλλάδιο Ασκήσεων", en: "Practice Worksheet" },
    description: {
      el: "Λίστα ασκήσεων για φροντιστήριο ή εργασία στο σπίτι.",
      en: "A set of exercises for classroom practice or homework.",
    },
    defaultFilename: { el: "fylladio-askiseon.tex", en: "worksheet.tex" },
    sources: { el: worksheetEl, en: worksheetEn },
  }),
  createTemplate({
    id: "notes",
    category: "education",
    tags: ["math", "lecture", "notes", "theory"],
    icon: "book-open",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "setspace",
    ],
    featured: true,
    name: { el: "Σημειώσεις Μαθήματος", en: "Lecture Notes" },
    description: {
      el: "Θεωρία, ορισμοί, θεωρήματα και παραδείγματα ανά κεφάλαιο.",
      en: "Theory, definitions, theorems and examples organised by chapter.",
    },
    defaultFilename: { el: "simeioseis.tex", en: "lecture-notes.tex" },
    sources: { el: notesEl, en: notesEn },
  }),
  createTemplate({
    id: "lesson-plan",
    category: "education",
    tags: ["teacher", "lesson", "plan", "education"],
    icon: "clipboard-list",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "booktabs",
      "tabularx",
      "fancyhdr",
    ],
    featured: true,
    name: { el: "Σχέδιο Μαθήματος", en: "Lesson Plan" },
    description: {
      el: "Στόχοι, προαπαιτούμενες γνώσεις και πορεία διδασκαλίας σε πίνακα.",
      en: "Objectives, prerequisites and a timed lesson procedure table.",
    },
    defaultFilename: { el: "schedio-mathimatos.tex", en: "lesson-plan.tex" },
    sources: { el: lessonPlanEl, en: lessonPlanEn },
  }),
  createTemplate({
    id: "formula-sheet",
    category: "education",
    tags: ["math", "formulas", "revision", "reference"],
    icon: "square-root-variable",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "multicol",
    ],
    name: { el: "Τυπολόγιο", en: "Formula Sheet" },
    description: {
      el: "Συγκεντρωμένοι τύποι μαθηματικών σε δύο στήλες.",
      en: "Compact mathematics reference formulas in two columns.",
    },
    defaultFilename: { el: "typologio.tex", en: "formula-sheet.tex" },
    sources: { el: formulaSheetEl, en: formulaSheetEn },
  }),
  createTemplate({
    id: "homework",
    category: "education",
    tags: ["homework", "student", "assignment", "math"],
    icon: "house",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "enumitem",
      "fancyhdr",
    ],
    name: { el: "Εργασία για το Σπίτι", en: "Homework Assignment" },
    description: {
      el: "Εκφώνηση ασκήσεων με χώρο για απαντήσεις και ημερομηνία παράδοσης.",
      en: "Homework problems with answer boxes and a due-date header.",
    },
    defaultFilename: { el: "ergasia-spitiou.tex", en: "homework.tex" },
    sources: { el: homeworkEl, en: homeworkEn },
  }),
  createTemplate({
    id: "presentation",
    category: "academic",
    tags: ["beamer", "slides", "talk", "teaching"],
    icon: "person-chalkboard",
    engine: "pdflatex",
    packages: [
      "beamer",
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
    ],
    featured: false,
    name: { el: "Παρουσίαση (Beamer)", en: "Presentation (Beamer)" },
    description: {
      el: "Διαφάνειες για διδασκαλία ή ομιλία με θέματα και blocks.",
      en: "Slides for teaching or a talk, with sections and content blocks.",
    },
    defaultFilename: { el: "parousiasi.tex", en: "presentation.tex" },
    sources: { el: presentationEl, en: presentationEn },
  }),
  createTemplate({
    id: "article",
    category: "academic",
    tags: ["paper", "research", "math", "academic"],
    icon: "newspaper",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "amsthm",
      "hyperref",
    ],
    featured: true,
    name: { el: "Επιστημονικό Άρθρο", en: "Scientific Article" },
    description: {
      el: "Περίληψη, ενότητες, θεώρημα και βιβλιογραφία σε κλασική δομή.",
      en: "Abstract, sections, theorem and bibliography in a classic layout.",
    },
    defaultFilename: { el: "arthro.tex", en: "article.tex" },
    sources: { el: articleEl, en: articleEn },
  }),
  createTemplate({
    id: "thesis",
    category: "academic",
    tags: ["thesis", "university", "research", "academic"],
    icon: "graduation-cap",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "setspace",
      "graphicx",
    ],
    name: { el: "Πτυχιακή Εργασία", en: "Thesis" },
    description: {
      el: "Σελίδα τίτλου, περίληψη, ευχαριστίες, πίνακας περιεχομένων και κεφάλαια.",
      en: "Title page, abstract, acknowledgements, table of contents and chapters.",
    },
    defaultFilename: { el: "ptyxiaki.tex", en: "thesis.tex" },
    sources: { el: thesisEl, en: thesisEn },
  }),
  createTemplate({
    id: "book",
    category: "academic",
    tags: ["book", "chapters", "textbook", "academic"],
    icon: "book",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "amsthm",
    ],
    name: { el: "Βιβλίο", en: "Book" },
    description: {
      el: "Ολοκληρωμένη δομή βιβλίου με πρόλογο, περιεχόμενα και κεφάλαια.",
      en: "Complete book structure with preface, contents and chapters.",
    },
    defaultFilename: { el: "vivlio.tex", en: "book.tex" },
    sources: { el: bookEl, en: bookEn },
  }),
  createTemplate({
    id: "lab-report",
    category: "academic",
    tags: ["lab", "science", "report", "experiment"],
    icon: "flask",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "booktabs",
      "fancyhdr",
    ],
    name: { el: "Εργαστηριακή Αναφορά", en: "Lab Report" },
    description: {
      el: "Σκοπός, θεωρία, όργανα, μετρήσεις σε πίνακα και συμπεράσματα.",
      en: "Objective, theory, apparatus, data table and conclusions.",
    },
    defaultFilename: { el: "ergastiriaki-anafora.tex", en: "lab-report.tex" },
    sources: { el: labReportEl, en: labReportEn },
  }),
  createTemplate({
    id: "technical-report",
    category: "professional",
    tags: ["report", "engineering", "business", "document"],
    icon: "file-lines",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "booktabs",
      "tabularx",
      "fancyhdr",
    ],
    name: { el: "Τεχνική Έκθεση", en: "Technical Report" },
    description: {
      el: "Δομημένη έκθεση με στοιχεία έργου, σύνοψη, αποτελέσματα και προτάσεις.",
      en: "Structured report with document details, summary, results and recommendations.",
    },
    defaultFilename: { el: "texniki-ekthesi.tex", en: "technical-report.tex" },
    sources: { el: technicalReportEl, en: technicalReportEn },
  }),
  createTemplate({
    id: "letter",
    category: "professional",
    tags: ["letter", "formal", "correspondence"],
    icon: "envelope",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "setspace",
    ],
    name: { el: "Επιστολή", en: "Formal Letter" },
    description: {
      el: "Επίσημη επιστολή με στοιχεία αποστολέα, θέμα και υπογραφή.",
      en: "Formal letter with sender details, subject line and signature block.",
    },
    defaultFilename: { el: "epistoli.tex", en: "letter.tex" },
    sources: { el: letterEl, en: letterEn },
  }),
  createTemplate({
    id: "cv",
    category: "professional",
    tags: ["cv", "resume", "profile", "career"],
    icon: "id-card",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "booktabs",
      "tabularx",
    ],
    featured: true,
    name: { el: "Βιογραφικό Σημείωμα", en: "Curriculum Vitae" },
    description: {
      el: "Σύγχρονο βιογραφικό με προφίλ, εκπαίδευση, εμπειρία και δεξιότητες.",
      en: "Clean CV with profile, education, experience and skills sections.",
    },
    defaultFilename: { el: "viografiko.tex", en: "cv.tex" },
    sources: { el: cvEl, en: cvEn },
  }),
  createTemplate({
    id: "poster",
    category: "academic",
    tags: ["poster", "conference", "science", "design"],
    icon: "display",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "multicol",
    ],
    name: { el: "Ακαδημαϊκή Αφίσα", en: "Academic Poster" },
    description: {
      el: "Οριζόντια αφίσα τριών στηλών με χρωματιστά πλαίσια.",
      en: "Landscape three-column poster with colour-coded content boxes.",
    },
    defaultFilename: { el: "afisa.tex", en: "poster.tex" },
    sources: { el: posterEl, en: posterEn },
  }),
  createTemplate({
    id: "meeting-minutes",
    category: "professional",
    tags: ["minutes", "meeting", "office", "notes"],
    icon: "clipboard-check",
    engine: "pdflatex",
    packages: [
      "babel",
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "titlesec",
      "tcolorbox",
      "booktabs",
      "tabularx",
      "fancyhdr",
    ],
    name: { el: "Πρακτικά Συνεδρίασης", en: "Meeting Minutes" },
    description: {
      el: "Παρόντες, ημερήσια διάταξη, αποφάσεις και πίνακας ενεργειών.",
      en: "Attendees, agenda, decisions and an action-items table.",
    },
    defaultFilename: { el: "praktica-synedriasis.tex", en: "meeting-minutes.tex" },
    sources: { el: meetingMinutesEl, en: meetingMinutesEn },
  }),
  createTemplate({
    id: "standalone",
    category: "graphics",
    tags: ["tikz", "pgfplots", "graph", "figure"],
    icon: "image",
    engine: "pdflatex",
    packages: [
      "pxfonts",
      "nimbusserif",
      "xcolor",
      "pgfplots",
      "tikz",
    ],
    name: { el: "Αυτόνομο Σχήμα", en: "Standalone Figure" },
    description: {
      el: "Αυτόνομο γράφημα TikZ/PGFPlots για εικόνες και σχήματα.",
      en: "Standalone TikZ/PGFPlots figure ready for export.",
    },
    defaultFilename: { el: "sxima.tex", en: "figure.tex" },
    sources: { el: standaloneEl, en: standaloneEn },
  }),
];

export const templateCategories: TemplateCategory[] = [
  "education",
  "academic",
  "professional",
  "graphics",
];

export const getTemplateById = (id: string): Template | undefined =>
  templates.find((template) => template.id === id);

export const getFeaturedTemplates = (): Template[] =>
  templates.filter((template) => template.featured);

export const templateLanguageFromUi = (language: string): TemplateLanguage =>
  language.toLowerCase().startsWith("el") ? "el" : "en";

export const getLocalizedTemplateText = (
  text: LocalizedText,
  language: string,
): string => text[templateLanguageFromUi(language)];

/**
 * Replaces `<<TOKEN>>` placeholders with the values from the quick-fill form.
 * Missing or blank values fall back to the template's localized defaults.
 * Multiline values become LaTeX line breaks so addresses/contacts keep formatting.
 */
export const applyTemplateFields = (
  template: Template,
  language: TemplateLanguage,
  values: TemplateFieldValues = {},
): string => {
  let content = template.content[language];
  for (const templateField of template.fields) {
    const raw =
      values[templateField.key] ?? templateField.defaultValue[language];
    const value = templateField.multiline
      ? raw
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .join(" \\\\ ")
      : raw.trim();
    content = content.split(`<<${templateField.token}>>`).join(value);
  }
  return content;
};
