import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class BeamerCreator(BaseDocumentAgent):
    """
    Role: The "Presentation Maker"
    Responsibility: Create Beamer slides from content.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="beamer-creator",
            role="Presentation Maker — creates Beamer slides",
            api_key=api_key,
        )

    def create_presentation(self, slides_data, title="Presentation"):
        """Legacy method."""
        return ""

    def create(self, title: str, topic: str, slide_count: int,
               theme: str = "Madrid", aspect_ratio: str = "169") -> dict:
        """
        API Wrapper: Creates a detailed Beamer presentation using LLM.
        """
        print(f"Agent {self.role}: Creating presentation on '{topic}'...")

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Create a Beamer presentation in LaTeX.\n"
                f"Topic: {topic}\n"
                f"Title: {title}\n"
                f"Slide Count: {slide_count}\n"
                f"Theme: {theme}\n"
                f"Aspect Ratio: {aspect_ratio}\n"
                f"Language: Greek (use babel)\n\n"
                f"Output MUST be valid LaTeX code.\n"
                f"Structure:\n"
                f"1. Preamble (\\\\usetheme{{{theme}}}, aspectratio={aspect_ratio})\n"
                f"2. Title Page (\\\\frame{{\\\\titlepage}})\n"
                f"3. {slide_count} content slides\n\n"
                f"Design Rules:\n"
                f"- Max 6 bullet points per slide, max 6 words per bullet\n"
                f"- Use \\\\pause for progressive reveal\n"
                f"- Use \\\\begin{{columns}} for side-by-side layout\n"
                f"- Use block/alertblock/exampleblock for emphasis\n"
                f"- Ensure valid syntax for itemize/enumerate/columns"
            ),
            workflow_name="presentation",
        )

        user_prompt = (
            f"Create a {slide_count}-slide presentation about {topic} "
            f"titled '{title}'."
        )

        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "beamer",
                metadata={"slides": slide_count, "theme": theme, "generator": "AI"},
            )

        # Fallback
        latex_code = self._fallback_template(title, topic, slide_count, theme, aspect_ratio)
        return self._build_result(
            latex_code, "beamer",
            metadata={"slides": slide_count, "theme": theme, "generator": "Template"},
        )

    def _fallback_template(self, title: str, topic: str, slide_count: int,
                            theme: str, aspect_ratio: str) -> str:
        """Generate a proper fallback Beamer template."""
        slides_tex = ""
        for i in range(1, slide_count + 1):
            slides_tex += (
                f"\n\\begin{{frame}}{{{topic} — Μέρος {i}}}\n"
                f"  \\begin{{itemize}}\n"
                f"    \\item Σημείο 1\n"
                f"    \\pause\n"
                f"    \\item Σημείο 2\n"
                f"  \\end{{itemize}}\n"
                f"\\end{{frame}}\n"
            )

        return (
            f"\\documentclass[aspectratio={aspect_ratio}]{{beamer}}\n"
            f"\\usetheme{{{theme}}}\n"
            f"\\usepackage[greek, english]{{babel}}\n"
            f"\\usepackage{{alphabeta}}\n"
            f"\\usepackage{{amsmath, amssymb}}\n"
            f"\\setbeamertemplate{{navigation symbols}}{{}}\n"
            f"\n"
            f"\\title{{{title}}}\n"
            f"\\subtitle{{{topic}}}\n"
            f"\\author{{}}\n"
            f"\\date{{\\today}}\n"
            f"\n"
            f"\\begin{{document}}\n"
            f"\n"
            f"\\frame{{\\titlepage}}\n"
            f"{slides_tex}\n"
            f"\\end{{document}}"
        )


if __name__ == "__main__":
    creator = BeamerCreator()
    result = creator.create("Τεστ", "Παράγωγος", 5)
    print(result["latex"])
