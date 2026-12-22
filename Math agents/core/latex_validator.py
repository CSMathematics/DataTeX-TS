"""
LaTeX Validator — Validates LaTeX output before returning to the user.

Checks for common structural issues, package requirements, and best-practice
violations to ensure generated LaTeX code is compilable and follows conventions.
"""
import re
from typing import List, Dict, Optional


class LaTeXValidator:
    """Validates LaTeX code quality and correctness."""

    # Packages that should always appear for given document features
    PACKAGE_RULES: Dict[str, List[str]] = {
        "greek": ["babel", "polyglossia"],       # at least one
        "math": ["amsmath"],
        "figures": ["graphicx"],
        "tables": ["booktabs"],
        "links": ["hyperref"],
        "geometry": ["geometry"],
    }

    # Known package loading order constraints
    # (package, must_be_after) — hyperref must come last
    LOAD_ORDER = [
        ("hyperref", None),  # should be last among user packages
    ]

    # Anti-patterns that should be flagged
    ANTI_PATTERNS = [
        {
            "pattern": r"\\\\(?:\s*\n)+(?=\s*[A-ZΑ-Ω])",
            "message": "Avoid using \\\\ for paragraph breaks. Use a blank line instead.",
            "severity": "warning",
        },
        {
            "pattern": r"\\usepackage\[utf8\]\{inputenc\}.*\\usepackage\{fontspec\}",
            "message": "Do not use inputenc with fontspec (XeLaTeX/LuaLaTeX).",
            "severity": "error",
        },
        {
            "pattern": r'\|[clrpXS]+\|',
            "message": "Avoid vertical rules (|) in tables. Use booktabs instead.",
            "severity": "warning",
        },
    ]

    def validate(self, code: str, doc_type: str = "article",
                 must_be_complete: bool = True) -> Dict:
        """
        Run all validation checks and return a report.

        Args:
            code: The LaTeX code string to validate.
            doc_type: Expected document type (article, beamer, tikz, table, etc.)
            must_be_complete: If True, expects a full document with documentclass.

        Returns:
            dict with keys: valid (bool), errors (list), warnings (list)
        """
        errors: List[str] = []
        warnings: List[str] = []

        if must_be_complete:
            errors.extend(self._check_document_structure(code, doc_type))

        errors.extend(self._check_balanced_environments(code))
        warnings.extend(self._check_anti_patterns(code))
        warnings.extend(self._check_label_conventions(code))

        if must_be_complete:
            warnings.extend(self._check_recommended_packages(code, doc_type))
            warnings.extend(self._check_hyperref_position(code))

        return {
            "valid": len(errors) == 0,
            "errors": errors,
            "warnings": warnings,
        }

    # ------------------------------------------------------------------
    # Structural checks
    # ------------------------------------------------------------------

    def _check_document_structure(self, code: str, doc_type: str) -> List[str]:
        """Verify basic document structure."""
        errors = []

        if r"\documentclass" not in code:
            errors.append("Missing \\documentclass declaration.")

        if r"\begin{document}" not in code:
            errors.append("Missing \\begin{document}.")

        if r"\end{document}" not in code:
            errors.append("Missing \\end{document}.")

        # Check document class matches expected type
        class_match = re.search(r"\\documentclass(?:\[.*?\])?\{(\w+)\}", code)
        if class_match:
            actual_class = class_match.group(1)
            expected_classes = {
                "article": ["article"],
                "report": ["report"],
                "book": ["book"],
                "letter": ["letter"],
                "beamer": ["beamer"],
            }
            if doc_type in expected_classes:
                if actual_class not in expected_classes[doc_type]:
                    errors.append(
                        f"Document class '{actual_class}' does not match "
                        f"expected type '{doc_type}'."
                    )

        return errors

    def _check_balanced_environments(self, code: str) -> List[str]:
        """Check that all \\begin{} have matching \\end{}."""
        errors = []

        begins = re.findall(r"\\begin\{(\w+)\}", code)
        ends = re.findall(r"\\end\{(\w+)\}", code)

        begin_counts: Dict[str, int] = {}
        end_counts: Dict[str, int] = {}

        for env in begins:
            begin_counts[env] = begin_counts.get(env, 0) + 1

        for env in ends:
            end_counts[env] = end_counts.get(env, 0) + 1

        all_envs = set(list(begin_counts.keys()) + list(end_counts.keys()))
        for env in all_envs:
            b = begin_counts.get(env, 0)
            e = end_counts.get(env, 0)
            if b > e:
                errors.append(
                    f"Unmatched \\begin{{{env}}}: {b} opens, {e} closes."
                )
            elif e > b:
                errors.append(
                    f"Unmatched \\end{{{env}}}: {e} closes, {b} opens."
                )

        return errors

    # ------------------------------------------------------------------
    # Anti-pattern detection
    # ------------------------------------------------------------------

    def _check_anti_patterns(self, code: str) -> List[str]:
        """Detect known LaTeX anti-patterns."""
        warnings = []
        for ap in self.ANTI_PATTERNS:
            if re.search(ap["pattern"], code, re.DOTALL):
                warnings.append(f"[{ap['severity'].upper()}] {ap['message']}")
        return warnings

    # ------------------------------------------------------------------
    # Package checks
    # ------------------------------------------------------------------

    def _check_recommended_packages(self, code: str, doc_type: str) -> List[str]:
        """Check if recommended packages are present based on content."""
        warnings = []

        # Detect features used in the document
        has_math = bool(re.search(r"\\\[|\$.*\$|\\begin\{(equation|align|gather)", code))
        has_figures = bool(re.search(r"\\includegraphics|\\begin\{figure\}", code))
        has_tables = bool(re.search(r"\\begin\{tabul|\\begin\{table\}|\\begin\{tblr\}", code))
        has_greek = bool(re.search(r"[α-ωά-ώΑ-Ω]", code))
        has_refs = bool(re.search(r"\\ref\{|\\cref\{|\\cite\{", code))

        # Check geometry
        if r"\usepackage" in code and "geometry" not in code:
            warnings.append("Consider adding \\usepackage{geometry} for page layout control.")

        # Check math packages
        if has_math and "amsmath" not in code:
            warnings.append("Document uses math — consider adding \\usepackage{amsmath}.")

        # Check figure packages
        if has_figures and "graphicx" not in code:
            warnings.append("Document uses figures — add \\usepackage{graphicx}.")

        # Check table packages
        if has_tables and "booktabs" not in code and "tabularray" not in code:
            warnings.append("Document uses tables — consider \\usepackage{booktabs} or tabularray.")

        # Check Greek language support
        if has_greek and "babel" not in code and "polyglossia" not in code:
            warnings.append("Document contains Greek text — add babel or polyglossia.")

        # Check hyperref for documents with references
        if has_refs and "hyperref" not in code:
            warnings.append("Document uses references — consider \\usepackage{hyperref}.")

        return warnings

    def _check_hyperref_position(self, code: str) -> List[str]:
        """Check that hyperref is loaded last (or near-last)."""
        warnings = []

        hyperref_match = re.search(r"\\usepackage(\[.*?\])?\{hyperref\}", code)
        if hyperref_match:
            hyperref_pos = hyperref_match.start()

            # Find all usepackage calls after hyperref
            subsequent = re.findall(
                r"\\usepackage(?:\[.*?\])?\{(\w+)\}",
                code[hyperref_pos + 1:]
            )
            # These packages are OK after hyperref
            allowed_after = {"cleveref", "glossaries", "autonum"}
            problematic = [p for p in subsequent if p not in allowed_after]

            if problematic:
                warnings.append(
                    f"hyperref should be loaded last. Found after it: {', '.join(problematic)}"
                )

        return warnings

    # ------------------------------------------------------------------
    # Label convention checks
    # ------------------------------------------------------------------

    def _check_label_conventions(self, code: str) -> List[str]:
        """Check that labels follow prefix conventions."""
        warnings = []

        labels = re.findall(r"\\label\{([^}]+)\}", code)
        known_prefixes = {"sec:", "fig:", "tab:", "eq:", "lst:", "ch:", "app:"}

        for label in labels:
            has_prefix = any(label.startswith(p) for p in known_prefixes)
            if not has_prefix and ":" not in label:
                warnings.append(
                    f"Label '{label}' lacks a prefix. "
                    f"Use sec:, fig:, tab:, eq: etc."
                )

        return warnings
