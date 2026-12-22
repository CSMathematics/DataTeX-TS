import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class TableFormatter(BaseDocumentAgent):
    """
    Role: The "Table Wizard"
    Responsibility: Create complex LaTeX tables.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="table-formatter",
            role="Table Wizard — creates professional LaTeX tables",
            api_key=api_key,
        )

    def format_table(self, data: list, headers: list,
                      style: str = "booktabs") -> dict:
        """
        API Wrapper: Formats a table.

        Args:
            data:    List of row lists.
            headers: List of header strings.
            style:   Table style (booktabs, tabularray, longtable).
        """
        print(f"Agent {self.role}: formatting table with style '{style}'...")

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Format the following data as a LaTeX table.\n"
                f"Style: {style}\n\n"
                f"Rules (MANDATORY):\n"
                f"- ❌ NO vertical rules (|) ever\n"
                f"- ✅ Use booktabs: \\\\toprule, \\\\midrule, \\\\bottomrule\n"
                f"- ✅ Right-align numeric columns\n"
                f"- ✅ Bold headers\n"
                f"- ✅ Wrap in table environment with \\\\caption and \\\\label{{tab:...}}\n"
                f"- ✅ Use siunitx S columns for decimal alignment when appropriate\n"
                f"- ✅ Use p{{}} or X columns for long text\n\n"
                f"If style is 'tabularray':\n"
                f"- Use \\\\begin{{tblr}} instead of tabular\n"
                f"- Use row{{1}} = {{font=\\\\bfseries}} for header\n\n"
                f"If style is 'longtable':\n"
                f"- Use \\\\begin{{longtable}} for multi-page tables\n"
                f"- Include \\\\endhead / \\\\endfoot directives\n\n"
                f"Provide ONLY the LaTeX code snippet (no documentclass)."
            ),
            workflow_name="table",
        )

        user_prompt = (
            f"Format the following data as a LaTeX table using '{style}' style.\n"
            f"Headers: {headers}\nData: {data}"
        )

        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "table",
                metadata={"style": style, "rows": len(data), "generator": "AI"},
                must_be_complete=False,
            )

        # Fallback — proper booktabs style (no vertical rules!)
        combined_data = []
        if headers:
            combined_data.append(headers)
        combined_data.extend(data)

        latex_code = self._generate_manual(combined_data, caption="Generated Table")

        return self._build_result(
            latex_code, "table",
            metadata={"style": style, "rows": len(data), "generator": "Template"},
            must_be_complete=False,
        )

    def _generate_manual(self, data: list, caption: str = "My Table") -> str:
        """
        Generates a LaTeX table from a list of lists using booktabs (best practice).
        """
        if not data:
            return "% No data for table"

        num_cols = len(data[0])
        # Use left-align for text, right-align default
        col_def = "l" + " c" * (num_cols - 1)

        latex = "\\begin{table}[htbp]\n\\centering\n"
        latex += f"\\begin{{tabular}}{{{col_def}}}\n\\toprule\n"

        for i, row in enumerate(data):
            row_str = " & ".join(f"\\textbf{{{x}}}" if i == 0 else str(x) for x in row)
            latex += row_str + " \\\\\n"
            if i == 0:
                latex += "\\midrule\n"

        latex += "\\bottomrule\n"
        latex += f"\\end{{tabular}}\n\\caption{{{caption}}}\n\\label{{tab:generated}}\n\\end{{table}}"

        return latex


if __name__ == "__main__":
    formatter = TableFormatter()
    data = [["Row 1", "Val 1"], ["Row 2", "Val 2"]]
    headers = ["Header 1", "Header 2"]
    result = formatter.format_table(data, headers)
    print(result["latex"])
