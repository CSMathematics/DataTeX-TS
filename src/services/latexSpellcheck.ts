import type NSpell from "nspell";

export const LATEX_SPELLCHECK_MARKER_OWNER = "datatex-spellcheck";
const MAX_DOCUMENT_CHARS = 400_000;
const MAX_ISSUES = 300;

export interface LatexSpellingIssue {
  word: string;
  start: number;
  end: number;
  suggestions: string[];
}

type NSpellInstance = Pick<NSpell, "correct" | "suggest">;

const SKIP_ENVIRONMENTS = new Set([
  "equation",
  "equation*",
  "align",
  "align*",
  "alignat",
  "alignat*",
  "flalign",
  "flalign*",
  "gather",
  "gather*",
  "multline",
  "multline*",
  "eqnarray",
  "eqnarray*",
  "math",
  "displaymath",
  "tikzpicture",
  "pgfpicture",
  "picture",
  "verbatim",
  "verbatim*",
  "lstlisting",
  "minted",
  "comment",
]);

// Commands whose brace arguments are identifiers, file names, keys, URLs or
// styling metadata rather than prose. The command name itself is always
// masked; only the listed arguments are skipped.
const SKIP_COMMAND_ARGS: Record<string, number> = {
  begin: 1,
  end: 1,
  label: 1,
  ref: 1,
  eqref: 1,
  pageref: 1,
  autoref: 1,
  cref: 1,
  Cref: 1,
  cite: 1,
  citep: 1,
  citet: 1,
  citealp: 1,
  citealt: 1,
  citeauthor: 1,
  citeyear: 1,
  nocite: 1,
  bibliography: 1,
  bibliographystyle: 1,
  addbibresource: 1,
  usepackage: 1,
  documentclass: 1,
  includegraphics: 1,
  input: 1,
  include: 1,
  includeonly: 1,
  url: 1,
  nolinkurl: 1,
  href: 1,
  hypersetup: 1,
  geometry: 1,
  definecolor: 3,
  color: 1,
  textcolor: 1,
  setlength: 2,
  setcounter: 2,
  addtolength: 2,
  setmainfont: 1,
  setsansfont: 1,
  setmonofont: 1,
  author: 1,
  date: 1,
  address: 1,
  email: 1,
  affiliation: 1,
  orcid: 1,
  doi: 1,
  isbn: 1,
  issn: 1,
  newcommand: 2,
  renewcommand: 2,
  providecommand: 2,
  DeclareMathOperator: 2,
  newenvironment: 3,
  renewenvironment: 3,
  lstset: 1,
  tikzset: 1,
  pgfplotsset: 1,
};

const IGNORED_WORDS = new Set([
  "tex",
  "latex",
  "pdflatex",
  "xelatex",
  "lualatex",
  "bibtex",
  "biber",
  "biblatex",
  "tikz",
  "pgf",
  "pgfplots",
  "amsmath",
  "amssymb",
  "amsthm",
  "mathtools",
  "geometry",
  "hyperref",
  "graphicx",
  "inputenc",
  "fontenc",
  "babel",
  "polyglossia",
  "tcolorbox",
  "booktabs",
  "enumitem",
  "fancyhdr",
  "microtype",
  "csquotes",
  "hyperref",
  "natbib",
  "xcolor",
  "multicol",
  "subcaption",
  "siunitx",
  "dtx",
  "ins",
  "sty",
  "cls",
  "bib",
  "def",
  "let",
  "emph",
  "textbf",
  "textit",
  "texttt",
  "frac",
  "begin",
  "end",
  "item",
]);

const isEscaped = (source: string, index: number): boolean => {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
};

const maskRange = (chars: string[], start: number, end: number) => {
  const limit = Math.min(chars.length, end);
  for (let index = Math.max(0, start); index < limit; index += 1) {
    if (chars[index] !== "\n" && chars[index] !== "\r") chars[index] = " ";
  }
};

const findClosingBrace = (source: string, openIndex: number): number => {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
};

const findClosingBracket = (source: string, openIndex: number): number => {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "[") depth += 1;
    else if (char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
};

const maskCommandArguments = (
  source: string,
  chars: string[],
  from: number,
  count: number,
): number => {
  let index = from;
  let masked = 0;
  while (masked < count) {
    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (source[index] === "[") {
      const close = findClosingBracket(source, index);
      if (close < 0) break;
      maskRange(chars, index, close + 1);
      index = close + 1;
      continue;
    }
    if (source[index] === "{") {
      const close = findClosingBrace(source, index);
      if (close < 0) break;
      maskRange(chars, index, close + 1);
      index = close + 1;
      masked += 1;
      continue;
    }
    break;
  }
  return index;
};

const maskRegexMatches = (masked: string, pattern: RegExp): string => {
  const chars = masked.split("");
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(masked))) {
    maskRange(chars, match.index, match.index + match[0].length);
    if (match[0].length === 0) pattern.lastIndex += 1;
  }
  return chars.join("");
};

/**
 * Replaces LaTeX markup that should never be spellchecked (comments, math,
 * environment names, command names, citation/label keys, URLs, file paths)
 * with spaces while preserving every character offset in the document.
 */
export const maskLatexForSpellcheck = (source: string): string => {
  const chars = source.split("");
  const length = source.length;
  let index = 0;

  while (index < length) {
    const char = source[index];

    if (char === "%" && !isEscaped(source, index)) {
      const newline = source.indexOf("\n", index);
      const end = newline < 0 ? length : newline;
      maskRange(chars, index, end);
      index = end;
      continue;
    }

    if (char === "\\") {
      const next = source[index + 1];
      if (next === "(" || next === "[") {
        const closeToken = next === "(" ? "\\)" : "\\]";
        const close = source.indexOf(closeToken, index + 2);
        const end = close < 0 ? length : close + closeToken.length;
        maskRange(chars, index, end);
        index = end;
        continue;
      }

      let nameEnd = index + 1;
      while (nameEnd < length && /[A-Za-z@]/.test(source[nameEnd])) {
        nameEnd += 1;
      }
      if (nameEnd === index + 1) {
        // Control symbol such as \%, \$, \\, or \,
        maskRange(chars, index, Math.min(length, index + 2));
        index += 2;
        continue;
      }

      const name = source.slice(index + 1, nameEnd);
      if (name === "verb" || name === "lstinline") {
        let delimiterIndex = nameEnd;
        if (source[delimiterIndex] === "*") delimiterIndex += 1;
        if (source[delimiterIndex] === "[") {
          const close = findClosingBracket(source, delimiterIndex);
          delimiterIndex = close >= 0 ? close + 1 : delimiterIndex;
        }
        const delimiter = source[delimiterIndex];
        if (delimiter) {
          const close = source.indexOf(delimiter, delimiterIndex + 1);
          const end = close < 0 ? length : close + 1;
          maskRange(chars, index, end);
          index = end;
          continue;
        }
      }

      if (name === "begin" || name === "end") {
        let braceIndex = nameEnd;
        while (braceIndex < length && /\s/.test(source[braceIndex])) {
          braceIndex += 1;
        }
        if (source[braceIndex] === "{") {
          const close = findClosingBrace(source, braceIndex);
          const envName =
            close >= 0 ? source.slice(braceIndex + 1, close) : "";
          if (name === "begin" && SKIP_ENVIRONMENTS.has(envName)) {
            const endTag = `\\end{${envName}}`;
            const closeEnv = source.indexOf(endTag, nameEnd);
            const end = closeEnv < 0 ? length : closeEnv + endTag.length;
            maskRange(chars, index, end);
            index = end;
            continue;
          }
        }
        maskRange(chars, index, nameEnd);
        index = maskCommandArguments(source, chars, nameEnd, 1);
        continue;
      }

      maskRange(chars, index, nameEnd);
      const skipCount = SKIP_COMMAND_ARGS[name];
      index =
        skipCount === undefined
          ? nameEnd
          : maskCommandArguments(source, chars, nameEnd, skipCount);
      continue;
    }

    if (char === "$" && !isEscaped(source, index)) {
      const delimiter = source[index + 1] === "$" ? "$$" : "$";
      let close = index + delimiter.length;
      while (close < length) {
        close = source.indexOf(delimiter, close);
        if (close < 0 || !isEscaped(source, close)) break;
        close += delimiter.length;
      }
      const end = close < 0 ? length : close + delimiter.length;
      maskRange(chars, index, end);
      index = end;
      continue;
    }

    index += 1;
  }

  let masked = chars.join("");
  masked = maskRegexMatches(masked, /https?:\/\/[^\s}]+/g);
  masked = maskRegexMatches(masked, /www\.[^\s}]+/g);
  masked = maskRegexMatches(
    masked,
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  );
  masked = maskRegexMatches(
    masked,
    /(?:[A-Za-z]:)?[A-Za-z0-9_./\\-]+\.(?:tex|bib|sty|cls|png|jpe?g|pdf|svg|eps|dat|csv|txt|md|ya?ml|json|xml|ltx|dtx|ins)\b/gi,
  );
  return masked;
};

export interface LatexWordToken {
  word: string;
  start: number;
  end: number;
}

export const extractLatexWords = (source: string): LatexWordToken[] => {
  const masked = maskLatexForSpellcheck(source);
  const tokens: LatexWordToken[] = [];
  const wordPattern = /\p{L}+(?:['’]\p{L}+)*/gu;
  let match: RegExpExecArray | null;
  while ((match = wordPattern.exec(masked))) {
    const word = match[0];
    if (word.length < 2) continue;
    // The bundled dictionary is English. Words containing non-Latin letters
    // (Greek, Cyrillic, CJK, accented forms absent from the dictionary) are
    // left untouched instead of producing noise on every word.
    if (!/^[A-Za-z][A-Za-z'’]*$/.test(word)) continue;
    if (IGNORED_WORDS.has(word.toLowerCase())) continue;
    if (/^[A-Z]{2,5}$/.test(word)) continue;
    tokens.push({ word, start: match.index, end: match.index + word.length });
  }
  return tokens;
};

let checkerPromise: Promise<NSpellInstance> | null = null;
const checkedWords = new Map<string, string[] | null>();

const loadChecker = (): Promise<NSpellInstance> => {
  if (!checkerPromise) {
    checkerPromise = Promise.all([
      import("nspell"),
      import("../assets/dictionaries/en.aff?raw"),
      import("../assets/dictionaries/en.dic?raw"),
    ])
      .then(([nspellModule, affModule, dicModule]) => {
        const factory =
          (nspellModule as { default?: typeof NSpell }).default ??
          (nspellModule as unknown as typeof NSpell);
        return factory(affModule.default, dicModule.default);
      })
      .catch((error) => {
        checkerPromise = null;
        throw error;
      });
  }
  return checkerPromise;
};

const suggestionsFor = (
  checker: NSpellInstance,
  word: string,
): string[] | null => {
  const cacheKey = word.toLowerCase();
  const cached = checkedWords.get(cacheKey);
  if (cached !== undefined) return cached;
  const correct = checker.correct(word);
  const suggestions = correct ? null : checker.suggest(word).slice(0, 5);
  checkedWords.set(cacheKey, suggestions);
  return suggestions;
};

export const isSpellcheckableDocument = (source: string): boolean =>
  source.length <= MAX_DOCUMENT_CHARS;

export const checkLatexSpelling = async (
  source: string,
): Promise<LatexSpellingIssue[]> => {
  if (!isSpellcheckableDocument(source)) return [];
  const tokens = extractLatexWords(source);
  if (tokens.length === 0) return [];
  const checker = await loadChecker();
  const issues: LatexSpellingIssue[] = [];
  for (const token of tokens) {
    const suggestions = suggestionsFor(checker, token.word);
    if (!suggestions) continue;
    issues.push({
      word: token.word,
      start: token.start,
      end: token.end,
      suggestions,
    });
    if (issues.length >= MAX_ISSUES) break;
  }
  return issues;
};
