import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class TemplateCurator(BaseDocumentAgent):
    """
    Role: The "Template Library"
    Responsibility: Provide and customize LaTeX templates.
    """
    # Template registry — known templates with metadata
    TEMPLATE_REGISTRY = {
        # Academic
        "thesis": {"class": "report", "category": "academic", "desc": "Διπλωματική/Πτυχιακή"},
        "paper-ieee": {"class": "IEEEtran", "category": "academic", "desc": "IEEE Paper"},
        "paper-acm": {"class": "acmart", "category": "academic", "desc": "ACM Paper"},
        "poster": {"class": "beamer", "category": "academic", "desc": "Conference Poster"},
        # Professional
        "cv-modern": {"class": "moderncv", "category": "professional", "desc": "ModernCV"},
        "cv-awesome": {"class": "awesome-cv", "category": "professional", "desc": "Awesome CV"},
        "cover-letter": {"class": "letter", "category": "professional", "desc": "Cover Letter"},
        # Educational
        "worksheet": {"class": "article", "category": "educational", "desc": "Φυλλάδιο ασκήσεων"},
        "exam": {"class": "exam", "category": "educational", "desc": "Διαγώνισμα"},
        "notes": {"class": "article", "category": "educational", "desc": "Σημειώσεις"},
        # General
        "article-greek": {"class": "article", "category": "general", "desc": "Ελληνικό Άρθρο"},
        "report-greek": {"class": "report", "category": "general", "desc": "Ελληνική Αναφορά"},
        "book": {"class": "book", "category": "general", "desc": "Βιβλίο"},
        "letter-formal": {"class": "letter", "category": "general", "desc": "Επίσημη Επιστολή"},
    }

    def __init__(self, api_key=None):
        super().__init__(
            agent_name="template-curator",
            role="Template Library — provides and customizes LaTeX templates",
            api_key=api_key,
        )

    def list_templates(self, category: str = None) -> list:
        """List available templates, optionally filtered by category."""
        templates = []
        for name, meta in self.TEMPLATE_REGISTRY.items():
            if category and meta["category"] != category:
                continue
            templates.append({
                "name": name,
                "class": meta["class"],
                "category": meta["category"],
                "description": meta["desc"],
            })
        return templates

    def get_template(self, name: str = "article-greek",
                      custom_vars: dict = None) -> dict:
        """
        Returns a LaTeX template using LLM if available, or fallback.

        Args:
            name:        Template name from the registry.
            custom_vars: Optional dict of user variables
                         (e.g. {"author": "...", "title": "...", "logo": "..."})
        """
        print(f"Agent {self.role}: retrieving template '{name}'...")

        # Check registry
        template_meta = self.TEMPLATE_REGISTRY.get(name)
        if not template_meta:
            return self._build_result(
                f"% Template '{name}' not found in registry.\n"
                f"% Available: {', '.join(self.TEMPLATE_REGISTRY.keys())}",
                "template",
                metadata={"name": name, "status": "not_found"},
                must_be_complete=False,
            )

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Provide a complete, compilable LaTeX template.\n"
                f"Template: {name}\n"
                f"Document class: {template_meta['class']}\n"
                f"Category: {template_meta['category']}\n"
                f"Description: {template_meta['desc']}\n\n"
                f"Custom variables: {custom_vars or 'None (use placeholders)'}\n\n"
                f"Requirements:\n"
                f"- Valid, compilable LaTeX code\n"
                f"- Greek language support (babel or polyglossia)\n"
                f"- Proper package loading order (hyperref last)\n"
                f"- Semantic \\newcommand for user-customizable values\n"
                f"- Comments explaining customization points\n"
                f"- Use geometry for page layout\n\n"
                f"Return ONLY the LaTeX code."
            ),
            workflow_name="template",
        )

        user_prompt = (
            f"Provide a complete LaTeX template for: {name} "
            f"({template_meta['desc']}). Return ONLY the LaTeX code."
        )

        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "template",
                metadata={"name": name, "category": template_meta["category"], "generator": "AI"},
            )

        # Fallback
        latex_code = self._fallback_template(name, template_meta, custom_vars)
        return self._build_result(
            latex_code, "template",
            metadata={"name": name, "category": template_meta["category"], "generator": "Template"},
        )

    def _fallback_template(self, name: str, meta: dict, custom_vars: dict = None) -> str:
        """Generate a basic but correct fallback template."""
        title = (custom_vars or {}).get("title", "Τίτλος Εγγράφου")
        author = (custom_vars or {}).get("author", "Συγγραφέας")
        doc_class = meta["class"]

        if doc_class == "exam":
            return (
                f"\\documentclass{{exam}}\n"
                f"\\usepackage[a4paper, margin=2cm]{{geometry}}\n"
                f"\\usepackage[greek, english]{{babel}}\n"
                f"\\usepackage{{alphabeta}}\n"
                f"\\usepackage{{amsmath, amssymb}}\n"
                f"\n"
                f"\\begin{{document}}\n"
                f"\\begin{{center}}\n"
                f"  \\large\\textbf{{{title}}}\n"
                f"\\end{{center}}\n"
                f"\n"
                f"\\begin{{questions}}\n"
                f"  \\question Πρώτη ερώτηση\n"
                f"  \\question Δεύτερη ερώτηση\n"
                f"\\end{{questions}}\n"
                f"\\end{{document}}"
            )

        return (
            f"\\documentclass[a4paper,12pt]{{{doc_class}}}\n"
            f"\\usepackage[utf8]{{inputenc}}\n"
            f"\\usepackage[a4paper, margin=2.5cm]{{geometry}}\n"
            f"\\usepackage[greek, english]{{babel}}\n"
            f"\\usepackage{{alphabeta}}\n"
            f"\\usepackage{{amsmath, amssymb}}\n"
            f"\\usepackage{{graphicx}}\n"
            f"\\usepackage{{hyperref}}\n"
            f"\n"
            f"% === Customization ===\n"
            f"\\newcommand{{\\doctitle}}{{{title}}}\n"
            f"\\newcommand{{\\docauthor}}{{{author}}}\n"
            f"\n"
            f"\\title{{\\doctitle}}\n"
            f"\\author{{\\docauthor}}\n"
            f"\\date{{\\today}}\n"
            f"\n"
            f"\\begin{{document}}\n"
            f"\\maketitle\n"
            f"\n"
            f"\\section{{Εισαγωγή}}\\label{{sec:intro}}\n"
            f"% Γράψε το περιεχόμενό σου εδώ\n"
            f"\n"
            f"\\end{{document}}"
        )


if __name__ == "__main__":
    curator = TemplateCurator()
    print("Available templates:", [t["name"] for t in curator.list_templates()])
    result = curator.get_template("article-greek")
    print(result["latex"])
