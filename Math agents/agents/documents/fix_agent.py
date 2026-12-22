import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from skills.latex_core.scripts.compile import compile_latex  # type: ignore

try:
    from skills.latex_core.scripts.compile import compile_latex  # type: ignore
except ImportError:
    def compile_latex(path): return True  # type: ignore

from agents.documents.base_agent import BaseDocumentAgent


class FixAgent(BaseDocumentAgent):
    """
    Role: The "LaTeX Fixer"
    Responsibility: Wrapper for self-healing compilation logic.

    Error taxonomy:
    - Syntactic:  Missing }, undefined control sequence, mismatched environments
    - Packages:   Missing packages, package conflicts, load order issues
    - Fonts:      Encoding issues, missing glyphs, fontspec vs inputenc
    - References: Undefined references (needs double compile)
    - Warnings:   Overfull/underfull hbox, deprecated packages
    """
    # Known package conflicts to check for
    KNOWN_CONFLICTS = [
        ({"inputenc", "fontspec"}, "inputenc is incompatible with fontspec (XeLaTeX/LuaLaTeX)"),
        ({"subfigure", "subcaption"}, "subfigure and subcaption conflict — use subcaption"),
        ({"color", "xcolor"}, "color and xcolor overlap — use only xcolor"),
    ]

    def __init__(self, api_key=None):
        super().__init__(
            agent_name="fix-agent",
            role="LaTeX Fixer — debugs and fixes compilation errors",
            api_key=api_key,
        )

    def fix_document(self, file_path):
        """Legacy method for file-based fixing."""
        return {"status": "skipped", "file": file_path}

    def fix(self, latex_code: str, error_message: str = "") -> dict:
        """
        API Wrapper: Fixes LaTeX code string using LLM.

        Args:
            latex_code:    The broken LaTeX source.
            error_message: The compiler error log or message.
        """
        print(f"Agent {self.role}: Fixing LaTeX code based on error: {error_message[:80]}...")

        # Pre-analysis: detect package conflicts
        conflict_warnings = self._detect_package_conflicts(latex_code)

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Fix the LaTeX code based on the compiler error.\n"
                f"Error Message: {error_message}\n\n"
                f"Instructions:\n"
                f"1. Analyze the error log — identify line number and error type\n"
                f"2. Pinpoint the error in the code\n"
                f"3. Apply MINIMAL fix — do NOT refactor unrelated code\n"
                f"4. Preserve the surrounding structure\n\n"
                f"Common fixes:\n"
                f"- Undefined Control Sequence: check typos or missing packages\n"
                f"- Missing }}: count braces carefully\n"
                f"- Math symbols outside $ $ or \\[ \\]\n"
                f"- Encoding: ensure UTF-8 + correct font packages\n"
                f"- Missing \\end{{}}: check balanced environments\n"
                f"- Package conflicts: inputenc + fontspec, subfigure + subcaption\n"
                f"- Overfull hbox: use \\sloppy or adjust text/figure widths\n"
                f"- Undefined references: may need double compilation\n\n"
                f"Response MUST be ONLY the fixed LaTeX code. No explanations."
            ),
            workflow_name="fix",
        )

        fixed_code = self._generate_with_llm(latex_code, system_prompt)

        if fixed_code:
            result = self._build_result(
                fixed_code, "fixed_latex",
                metadata={
                    "status": "fixed_by_ai",
                    "error_processed": error_message[:100],
                    "generator": "AI",
                },
                must_be_complete="\\documentclass" in latex_code,
            )
            if conflict_warnings:
                result["metadata"]["conflict_warnings"] = conflict_warnings
            return result

        # Fallback — return original with diagnostics
        result = self._build_result(
            latex_code, "fixed_latex",
            metadata={
                "status": "could_not_fix",
                "error": error_message[:100],
                "generator": "Fallback",
            },
            must_be_complete="\\documentclass" in latex_code,
        )
        if conflict_warnings:
            result["metadata"]["conflict_warnings"] = conflict_warnings
        return result

    def _detect_package_conflicts(self, code: str) -> list:
        """Check for known package conflicts in the code."""
        warnings = []
        packages = set(self._detect_packages(code))
        for conflict_set, message in self.KNOWN_CONFLICTS:
            if conflict_set.issubset(packages):
                warnings.append(message)
        return warnings


if __name__ == "__main__":
    fixer = FixAgent()
    result = fixer.fix(
        "\\documentclass{article}\n\\begin{document}\n\\alpa\n\\end{document}",
        "Undefined control sequence \\alpa"
    )
    print(result["latex"])
    print("Validation:", result["validation"])
