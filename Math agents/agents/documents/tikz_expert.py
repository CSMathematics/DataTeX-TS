import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class TikZExpert(BaseDocumentAgent):
    """
    Role: The "Visual Artist"
    Responsibility: Generate geometric figures and function plots using TikZ/PGFPlots.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="tikz-expert",
            role="Visual Artist — generates TikZ/PGFPlots figures",
            api_key=api_key,
        )

    def generate_figure(self, description: str, figure_type: str = "auto") -> dict:
        """
        Generates TikZ code based on a description using LLM.

        Args:
            description: What to draw (e.g. "parabola", "triangle ABC").
            figure_type: Hint for figure category (geometry, plot, flowchart, etc.)
        """
        print(f"Agent {self.role}: generating figure for '{description}'...")

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Create a TikZ figure for: {description}\n"
                f"Figure type hint: {figure_type}\n\n"
                f"Output MUST be valid LaTeX code starting with "
                f"\\\\begin{{tikzpicture}} and ending with \\\\end{{tikzpicture}}.\n"
                f"Do NOT include \\\\documentclass or preamble.\n\n"
                f"Package selection guide:\n"
                f"- Euclidean geometry → use tkz-euclide\n"
                f"- Function graphs → use pgfplots with \\\\begin{{axis}}\n"
                f"- Flowcharts → use TikZ + shapes + positioning\n"
                f"- Mind maps → use TikZ + mindmap library\n"
                f"- Bar/pie charts → use pgfplots\n"
                f"- Data from CSV → use \\\\addplot table\n\n"
                f"Style rules:\n"
                f"- Use the custom styles: aks_on, belh ar, grafikh parastash, labelbox\n"
                f"- Use maincolor for primary elements\n"
                f"- Use gray7 for auxiliary lines (grid/dashed)\n"
                f"- Always add axis labels ($x$, $y$) with nodes\n"
                f"- Add \\\\legend or node labels where appropriate"
            ),
            workflow_name="figure",
        )

        user_prompt = f"Create a TikZ figure for: {description}"
        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "tikz",
                metadata={"description": description, "figure_type": figure_type, "generator": "AI"},
                must_be_complete=False,
            )

        # Fallback
        tikz_code = (
            "% Placeholder (LLM unavailable)\n"
            "\\begin{tikzpicture}\n"
            "  \\draw[->] (-3,0) -- (3,0) node[right] {$x$};\n"
            "  \\draw[->] (0,-2) -- (0,3) node[above] {$y$};\n"
            "  \\draw[blue, thick, domain=-2:2] plot (\\x, {\\x*\\x});\n"
            "\\end{tikzpicture}"
        )
        return self._build_result(
            tikz_code, "tikz",
            metadata={"description": description, "generator": "Template"},
            must_be_complete=False,
        )


if __name__ == "__main__":
    expert = TikZExpert()
    result = expert.generate_figure("parabola y=x^2")
    print(result["latex"])
