import sys
import os

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)

from agents.documents.base_agent import BaseDocumentAgent


class PgfplotsSpecialist(BaseDocumentAgent):
    """
    Role: The "Data Visualizer"
    Responsibility: Create advanced graphs, 3D plots, and charts using PGFPlots.
    """
    def __init__(self, api_key=None):
        super().__init__(
            agent_name="pgfplots-specialist",
            role="Data Visualizer — creates advanced 2D/3D plots and charts with PGFPlots",
            api_key=api_key,
        )

    def generate_plot(self, description: str, plot_type: str = "2d") -> dict:
        """
        Generates PGFPlots code based on a description using LLM.

        Args:
            description: What to plot (e.g. "bar chart of sales", "3d gaussian").
            plot_type: Hint for the type of plot (2d, 3d, bar, scatter, heatmap).
        """
        print(f"Agent {self.role}: generating {plot_type} plot for '{description}'...")

        system_prompt = self._build_system_prompt(
            task_description=(
                f"Task: Create a PGFPlots figure for: {description}\n"
                f"Requested plot type: {plot_type}\n\n"
                f"Rules (MANDATORY):\n"
                f"- Return EXACTLY the \\\\begin{{tikzpicture}} ... \\\\end{{tikzpicture}} block.\n"
                f"- Do NOT wrap it in a documentclass or provide preamble.\n"
                f"- Every plot must be inside an \\\\begin{{axis}} [options] ... \\\\end{{axis}} environment.\n"
                f"- Must contain xlabel and ylabel (and zlabel for 3D).\n"
                f"- Must use grid=major.\n"
                f"- If mathematical function involving sin/cos/tan, remember PGFPlots defaults to degrees. Wrap variables in deg(x) if x is in radians.\n"
                f"- For bar charts, use ybar and symbolic x coords if x-axis is categorical.\n"
                f"- For 3D surface plots, use colormap/viridis by default.\n"
            ),
            workflow_name="figure",
        )

        user_prompt = f"Create a PGFPlots figure for: {description} (Type: {plot_type})"
        latex_code = self._generate_with_llm(user_prompt, system_prompt)

        if latex_code:
            return self._build_result(
                latex_code, "pgfplots",
                metadata={"description": description, "plot_type": plot_type, "generator": "AI"},
                must_be_complete=False,
            )

        # Fallback plots based on type
        fallback_code = self._get_fallback_plot(description, plot_type)
        return self._build_result(
            fallback_code, "pgfplots",
            metadata={"description": description, "plot_type": plot_type, "generator": "Template"},
            must_be_complete=False,
        )

    def _get_fallback_plot(self, description: str, plot_type: str) -> str:
        if plot_type == "3d":
            return (
                "% Placeholder (LLM unavailable)\n"
                "\\begin{tikzpicture}\n"
                "\\begin{axis}[\n"
                "    title={3D Surface Plot},\n"
                "    xlabel=$x$, ylabel=$y$, zlabel=$z$,\n"
                "    domain=-2:2, domain y=-2:2,\n"
                "    colormap/viridis\n"
                "]\n"
                "\\addplot3[surf] {x*exp(-x^2-y^2)};\n"
                "\\end{axis}\n"
                "\\end{tikzpicture}"
            )
        elif plot_type == "bar":
            return (
                "% Placeholder (LLM unavailable)\n"
                "\\begin{tikzpicture}\n"
                "\\begin{axis}[\n"
                "    ybar, \n"
                "    bar width=15pt, \n"
                "    ylabel={Value}, \n"
                "    symbolic x coords={A, B, C, D}, \n"
                "    xtick=data, \n"
                "    nodes near coords, \n"
                "    ymin=0\n"
                "]\n"
                "\\addplot[fill=cyan!50] coordinates {(A,10) (B,20) (C,15) (D,25)};\n"
                "\\end{axis}\n"
                "\\end{tikzpicture}"
            )
        else: # Default 2D
            return (
                "% Placeholder (LLM unavailable)\n"
                "\\begin{tikzpicture}\n"
                "\\begin{axis}[\n"
                "    title={2D Function Plot},\n"
                "    xlabel={$x$}, ylabel={$f(x)$},\n"
                "    domain=-5:5, samples=100,\n"
                "    grid=major,\n"
                "    axis lines=middle\n"
                "]\n"
                "\\addplot[thick, blue, smooth] {sin(deg(x))};\n"
                "\\addlegendentry{$\\sin(x)$}\n"
                "\\end{axis}\n"
                "\\end{tikzpicture}"
            )


if __name__ == "__main__":
    expert = PgfplotsSpecialist()
    result = expert.generate_plot("histogram of grades", plot_type="bar")
    print(result["latex"])
