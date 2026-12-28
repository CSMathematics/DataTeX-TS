const LATEX_LANGUAGE_IDS = new Set(["latex", "my-latex"]);

/** Both the plain "latex" tab language and Monaco's custom "my-latex" id
 *  represent LaTeX documents; the status bar must treat them the same. */
export const isLatexLanguage = (language?: string | null): boolean => {
  if (!language) return false;
  return LATEX_LANGUAGE_IDS.has(language.toLowerCase());
};

/** User-facing language name. Falls back to the raw id for unknown languages. */
export const getLanguageDisplayName = (
  language?: string | null,
): string | null => {
  if (!language) return null;
  return isLatexLanguage(language) ? "LaTeX" : language;
};
