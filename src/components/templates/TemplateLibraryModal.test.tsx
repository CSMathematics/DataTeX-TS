import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import el from "../../locales/el/translation.json";
import { TemplateLibraryModal } from "./TemplateLibraryModal";

vi.mock("../../services/monacoLoader", () => ({
  loadLocalMonaco: async () => {
    const React = await import("react");
    return {
      reactMonaco: {
        default: (props: {
          value?: string;
          options?: { minimap?: { enabled?: boolean }; readOnly?: boolean };
        }) =>
          React.createElement(
            "pre",
            {
              "data-testid": "template-monaco",
              "data-minimap": String(Boolean(props.options?.minimap?.enabled)),
              "data-readonly": String(Boolean(props.options?.readOnly)),
            },
            props.value ?? "",
          ),
      },
    };
  },
}));

const renderModal = (
  props: Partial<React.ComponentProps<typeof TemplateLibraryModal>> = {},
) => {
  const onCreateTemplate = vi.fn();
  const onClose = vi.fn();
  render(
    <MantineProvider>
      <TemplateLibraryModal
        opened
        onClose={onClose}
        onCreateTemplate={onCreateTemplate}
        initialTemplateId="exam"
        {...props}
      />
    </MantineProvider>,
  );
  return { onCreateTemplate, onClose };
};

void i18n.init({
  lng: "en",
  fallbackLng: "en",
  detection: { order: [], caches: [] },
  resources: { en: { translation: en }, el: { translation: el } },
  interpolation: { escapeValue: false },
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TemplateLibraryModal", () => {
  it("shows the selected template preview and creates it in the selected language", async () => {
    const { onCreateTemplate } = renderModal();
    expect(await screen.findByAltText("Exam Paper — page 1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create document" }));

    expect(onCreateTemplate).toHaveBeenCalledTimes(1);
    const [template, language] = onCreateTemplate.mock.calls[0];
    expect(template.id).toBe("exam");
    expect(language).toBe("en");
  });

  it("switches the preview and creation language to Greek", async () => {
    const { onCreateTemplate } = renderModal();
    const greekOption = await screen.findByRole("radio", { name: "Ελληνικά" });
    fireEvent.click(greekOption);

    expect(await screen.findByAltText("Διαγώνισμα — σελίδα 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create document" }));

    const [template, language] = onCreateTemplate.mock.calls[0];
    expect(template.id).toBe("exam");
    expect(language).toBe("el");
  });

  it("filters templates by search query", async () => {
    renderModal();
    const search = await screen.findByRole("textbox", {
      name: "Search templates...",
    });
    fireEvent.change(search, { target: { value: "beamer" } });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Select template Presentation (Beamer)" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Select template Exam Paper" }),
    ).not.toBeInTheDocument();
  });

  it("filters templates by category and can clear an empty result", async () => {
    renderModal();
    fireEvent.click(await screen.findByRole("button", { name: "Education" }));

    expect(
      screen.getByRole("button", { name: "Select template Lesson Plan" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Select template Curriculum Vitae" }),
    ).not.toBeInTheDocument();

    const search = screen.getByRole("textbox", { name: "Search templates..." });
    fireEvent.change(search, { target: { value: "no-such-template-xyz" } });
    expect(await screen.findByText("No templates match your filters.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      await screen.findByRole("button", { name: "Select template Exam Paper" }),
    ).toBeInTheDocument();
  });

  it("selects another template before creating it", async () => {
    const { onCreateTemplate } = renderModal();
    fireEvent.click(
      await screen.findByRole("button", { name: "Select template Lesson Plan" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create document" }));
    expect(onCreateTemplate.mock.calls[0][0].id).toBe("lesson-plan");
  });

  it("prefills document details and passes edited values to the create callback", async () => {
    const { onCreateTemplate } = renderModal();
    const titleInput = await screen.findByLabelText("Title");
    expect(titleInput).toHaveValue("Mathematics Exam");

    fireEvent.change(titleInput, { target: { value: "Midterm Exam" } });
    const classInput = screen.getByLabelText("Class");
    fireEvent.change(classInput, { target: { value: "Grade 12" } });

    fireEvent.click(screen.getByRole("button", { name: "Create document" }));
    const [template, language, values] = onCreateTemplate.mock.calls[0];
    expect(template.id).toBe("exam");
    expect(language).toBe("en");
    expect(values.title).toBe("Midterm Exam");
    expect(values.class).toBe("Grade 12");
    expect(values.subject).toBe("Mathematics");
  });

  it("does not show a details form for templates without editable fields", async () => {
    renderModal({ initialTemplateId: "standalone" });
    expect(
      await screen.findByRole("button", { name: "Select template Standalone Figure" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Document details")).not.toBeInTheDocument();
  });

  it("shows generated LaTeX code and keeps it in sync with the quick-fill form", async () => {
    renderModal();
    fireEvent.click(await screen.findByRole("radio", { name: "LaTeX code" }));

    const code = await screen.findByTestId("template-monaco");
    expect(code).toHaveAttribute("data-minimap", "true");
    expect(code).toHaveAttribute("data-readonly", "true");
    expect(code.textContent).toContain("\\documentclass");
    expect(code.textContent).toContain("\\begin{document}");
    expect(code.textContent).toContain("Mathematics Exam");

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Midterm Exam" },
    });
    await waitFor(() => {
      expect(screen.getByTestId("template-monaco").textContent).toContain("Midterm Exam");
    });
    expect(screen.queryByAltText("Exam Paper — page 1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Preview" }));
    expect(await screen.findByAltText("Exam Paper — page 1")).toBeInTheDocument();
  });
});
