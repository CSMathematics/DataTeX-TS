import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from typing import Optional
from agents.documents.base_agent import BaseDocumentAgent


class DocumentBuilder(BaseDocumentAgent):
    """
    Role: The "Typesetter" (D)
    Responsibility: Assemble final PDFs from various components.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="document-builder",
            role="Typesetter — builds complete LaTeX documents",
            api_key=api_key,
        )

    def build_document(self, content, title="Document", output_filename="output.tex"):
        """Legacy method (kept for potential script usage)."""
        return self.build("article", title, content)

    def build(self, doc_type: str, title: str, content: str) -> dict:
        """
        API Wrapper: Builds a document and returns the LaTeX code using LLM.
        """
        print(f"Agent {self.role}: Building {doc_type} '{title}'...")

        # Try LLM generation
        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Create a valid {doc_type} document.\n"
                f"Title: {title}\n"
                f"Language: Greek (use babel).\n\n"
                f"Output MUST be valid LaTeX code starting with \\\\documentclass "
                f"and ending with \\\\end{{document}}.\n"
                f"Ensure all packages (amsmath, geometry, hyperref, etc.) are included.\n"
                f"Follow the cross-reference protocol: every section/figure/table "
                f"must have a \\\\label{{}}.\n"
                f"hyperref must be the LAST package loaded.\n"
                f"The user provided content/outline is:"
            ),
            workflow_name="document",
        )

        latex_code = self._generate_with_llm(content, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, doc_type,
                metadata={"title": title, "generator": "AI"},
            )

        # Fallback to template
        latex_code = self._fallback_template(doc_type, title, content)
        return self._build_result(
            latex_code, doc_type,
            metadata={"title": title, "generator": "Template"},
        )

    def _fallback_template(self, doc_type: str, title: str, content: str) -> str:
        """Generate a proper fallback template following best practices."""
        if doc_type == "article":
            return (
                f"\\documentclass[a4paper,12pt]{{article}}\n"
                f"\\usepackage[utf8]{{inputenc}}\n"
                f"\\usepackage[a4paper, margin=2.5cm]{{geometry}}\n"
                f"\\usepackage{{amsmath, amssymb}}\n"
                f"\\usepackage[greek, english]{{babel}}\n"
                f"\\usepackage{{alphabeta}}\n"
                f"\\usepackage{{graphicx}}\n"
                f"\\usepackage{{hyperref}}\n"
                f"\n"
                f"\\title{{{title}}}\n"
                f"\\author{{}}\n"
                f"\\date{{\\today}}\n"
                f"\n"
                f"\\begin{{document}}\n"
                f"\\maketitle\n"
                f"\n"
                f"{content}\n"
                f"\n"
                f"\\end{{document}}"
            )
        elif doc_type == "report":
            return (
                f"\\documentclass[a4paper,12pt]{{report}}\n"
                f"\\usepackage[utf8]{{inputenc}}\n"
                f"\\usepackage[a4paper, margin=2.5cm]{{geometry}}\n"
                f"\\usepackage{{amsmath, amssymb}}\n"
                f"\\usepackage[greek, english]{{babel}}\n"
                f"\\usepackage{{alphabeta}}\n"
                f"\\usepackage{{graphicx}}\n"
                f"\\usepackage{{hyperref}}\n"
                f"\n"
                f"\\title{{{title}}}\n"
                f"\\author{{}}\n"
                f"\\date{{\\today}}\n"
                f"\n"
                f"\\begin{{document}}\n"
                f"\\maketitle\n"
                f"\\tableofcontents\n"
                f"\n"
                f"\\chapter{{Εισαγωγή}}\\label{{ch:intro}}\n"
                f"{content}\n"
                f"\n"
                f"\\end{{document}}"
            )
        else:
            return (
                f"\\documentclass[a4paper,12pt]{{article}}\n"
                f"\\usepackage[utf8]{{inputenc}}\n"
                f"\\usepackage[greek, english]{{babel}}\n"
                f"\\usepackage{{hyperref}}\n"
                f"\n"
                f"\\title{{{title}}}\n"
                f"\\begin{{document}}\n"
                f"\\maketitle\n"
                f"% Type: {doc_type}\n"
                f"{content}\n"
                f"\\end{{document}}"
            )


if __name__ == "__main__":
    builder = DocumentBuilder()
    result = builder.build("article", "Test Document", "Hello World")
    print(result["latex"])
    print("Validation:", result["validation"])
