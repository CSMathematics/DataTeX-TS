import { describe, expect, it } from "vitest";
import {
  applyTemplateFields,
  getFeaturedTemplates,
  getLocalizedTemplateText,
  getTemplateById,
  templateCategories,
  templateLanguageFromUi,
  templates,
} from "./templateService";

describe("template catalog", () => {
  it("contains unique, bilingual templates with valid metadata", () => {
    const ids = templates.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(templates.length).toBeGreaterThanOrEqual(17);

    for (const template of templates) {
      expect(templateCategories).toContain(template.category);
      expect(template.name.el.trim()).not.toBe("");
      expect(template.name.en.trim()).not.toBe("");
      expect(template.description.el.trim()).not.toBe("");
      expect(template.description.en.trim()).not.toBe("");
      expect(template.defaultFilename.el).toMatch(/\.tex$/);
      expect(template.defaultFilename.en).toMatch(/\.tex$/);

      for (const language of ["el", "en"] as const) {
        const source = template.content[language];
        expect(source).toContain("\\documentclass");
        expect(source).toContain("\\begin{document}");
        expect(source).toContain("\\end{document}");

        const preview = template.preview[language];
        expect(preview.pageCount).toBeGreaterThan(0);
        expect(preview.pages).toHaveLength(preview.pageCount);
        expect(preview.thumbnailUrl).toBe(
          `/template-previews/${template.id}/${language}/thumb.png`,
        );
        expect(preview.pdfUrl).toBe(
          `/template-previews/${template.id}/${language}/preview.pdf`,
        );
      }
    }
  });

  it("keeps featured templates available for the start page", () => {
    const featured = getFeaturedTemplates();
    expect(featured.length).toBeGreaterThanOrEqual(4);
    expect(featured.some((template) => template.id === "exam")).toBe(true);
    expect(getTemplateById("exam")?.name.el).toBe("Διαγώνισμα");
  });

  it("resolves the template language from the UI language", () => {
    expect(templateLanguageFromUi("el")).toBe("el");
    expect(templateLanguageFromUi("el-GR")).toBe("el");
    expect(templateLanguageFromUi("en-US")).toBe("en");
    expect(templateLanguageFromUi("fr")).toBe("en");
    expect(
      getLocalizedTemplateText(getTemplateById("exam")!.description, "el"),
    ).toContain("Πρότυπο");
  });
});

describe("template quick-fill fields", () => {
  it("replaces every placeholder with a default value", () => {
    for (const template of templates) {
      for (const language of ["el", "en"] as const) {
        const content = applyTemplateFields(template, language);
        const leftover = content.match(/<<[A-Z_]+>>/g);
        expect(leftover, `${template.id}/${language}`).toBeNull();
      }
      const tokens = new Set(template.fields.map((field) => field.token));
      for (const language of ["el", "en"] as const) {
        const used = template.content[language].match(/<<([A-Z_]+)>>/g) ?? [];
        for (const match of used) {
          expect(tokens.has(match.slice(2, -2)), `${template.id}/${language} ${match}`).toBe(true);
        }
      }
    }
  });

  it("applies user values and turns multiline input into LaTeX line breaks", () => {
    const letter = getTemplateById("letter")!;
    const content = applyTemplateFields(letter, "en", {
      sender: "Ada Lovelace",
      senderAddress: "1 Computing Way\nLondon",
      subject: "Test subject",
    });
    expect(content).toContain("Ada Lovelace");
    expect(content).toContain("1 Computing Way \\\\ London");
    expect(content).toContain("Test subject");
    expect(content).toContain("Recipient Name");
  });
});
