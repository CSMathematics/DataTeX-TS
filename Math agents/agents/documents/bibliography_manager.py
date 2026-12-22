import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class BibliographyManager(BaseDocumentAgent):
    """
    Role: The "Citation Manager"
    Responsibility: Handle references and bibliography.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="bibliography-manager",
            role="Citation Manager — manages BibTeX/BibLaTeX references",
            api_key=api_key,
        )

    def format_citation(self, source: str, style: str = "authoryear",
                         backend: str = "biblatex") -> dict:
        """
        Formats a citation using LLM if available, or fallback.

        Args:
            source:  Source description or identifier.
            style:   Citation style (authoryear, numeric, alphabetic, apa, ieee).
            backend: Bibliography backend (biblatex or bibtex).
        """
        print(f"Agent {self.role}: formatting citation for '{source}'...")

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Format a bibliography entry for '{source}'.\n"
                f"Backend: {backend}\n"
                f"Style: {style}\n\n"
                f"If backend is 'biblatex' (preferred/modern):\n"
                f"- Use @article, @book, @inproceedings, @thesis, @online, etc.\n"
                f"- Include: author, title, year, doi (if available)\n"
                f"- For Greek entries: add langid = {{greek}}\n"
                f"- Document usage: \\\\usepackage[backend=biber, style={style}]{{biblatex}}\n\n"
                f"If backend is 'bibtex' (legacy):\n"
                f"- Use standard BibTeX format\n"
                f"- Supported styles: plain, alpha, apa, ieee\n\n"
                f"Return ONLY the BibTeX/BibLaTeX entry code."
            ),
            workflow_name="bibliography",
        )

        user_prompt = (
            f"Format the citation for '{source}' using {backend} "
            f"with '{style}' style. Return the LaTeX/BibTeX code."
        )

        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "bibliography",
                metadata={"source": source, "style": style, "backend": backend, "generator": "AI"},
                must_be_complete=False,
            )

        # Fallback
        return self._build_result(
            f"@misc{{{source},\n  author = {{}},\n  title = {{{source}}},\n  year = {{}},\n}}",
            "bibliography",
            metadata={"source": source, "style": style, "generator": "Template"},
            must_be_complete=False,
        )


if __name__ == "__main__":
    manager = BibliographyManager()
    result = manager.format_citation("euclid")
    print(result["latex"])
