import { describe, expect, it } from "vitest";
import {
  checkLatexSpelling,
  extractLatexWords,
  maskLatexForSpellcheck,
} from "./latexSpellcheck";

const sample = [
  "\\documentclass{article}",
  "% a coment with a typo",
  "\\begin{document}",
  "\\section{Introducton}",
  "This is a tset with a currect sentence.",
  "\\label{sec:teh_label} See \\ref{sec:teh_label} and \\cite{knuth1984}.",
  "Math $e = mc^2 + x_{wrong}$ and",
  "\\begin{equation} \\frac{a}{b} + wrnog \\end{equation}",
  "\\textbf{Emphasized wrod} and \\href{https://example.com/typo}{Clik here}.",
  "Greek: Ελληνικά λάθος.",
  "\\includegraphics[width=4cm]{figures/tset_diagram.png}",
  "\\end{document}",
].join("\n");

describe("LaTeX spellcheck masking", () => {
  it("masks markup, math, comments and identifiers without changing offsets", () => {
    const masked = maskLatexForSpellcheck(sample);
    expect(masked).toHaveLength(sample.length);
    expect(masked).not.toContain("coment");
    expect(masked).not.toContain("equation");
    expect(masked).not.toContain("teh_label");
    expect(masked).not.toContain("knuth1984");
    expect(masked).not.toContain("wrong");
    expect(masked).not.toContain("example.com");
    expect(masked).not.toContain("tset_diagram");
    expect(masked).toContain("Introducton");
    expect(masked).toContain("Emphasized");
    expect(masked).toContain("Clik");
  });

  it("extracts only candidate prose words from LaTeX", () => {
    const words = extractLatexWords(sample).map((token) => token.word);
    expect(words).toContain("Introducton");
    expect(words).toContain("tset");
    expect(words).toContain("wrod");
    expect(words).toContain("Clik");
    expect(words).not.toContain("coment");
    expect(words).not.toContain("wrong");
    expect(words).not.toContain("teh_label");
    expect(words).not.toContain("knuth1984");
    expect(words).not.toContain("tset_diagram");
    expect(words).not.toContain("Ελληνικά");
  });

  it("reports misspellings with suggestions and ignores protected regions", async () => {
    const issues = await checkLatexSpelling(sample);
    const byWord = new Map(issues.map((issue) => [issue.word, issue]));

    expect(byWord.has("tset")).toBe(true);
    expect(byWord.get("tset")?.suggestions).toContain("test");
    expect(byWord.has("wrod")).toBe(true);
    expect(byWord.has("Introducton")).toBe(true);
    expect(byWord.has("Clik")).toBe(true);
    expect(byWord.has("coment")).toBe(false);
    expect(byWord.has("wrong")).toBe(false);
    expect(byWord.has("wrnog")).toBe(false);
    expect(byWord.has("Ελληνικά")).toBe(false);

    const tsetIssue = byWord.get("tset");
    expect(tsetIssue).toBeDefined();
    expect(sample.slice(tsetIssue!.start, tsetIssue!.end)).toBe("tset");
  });
});
