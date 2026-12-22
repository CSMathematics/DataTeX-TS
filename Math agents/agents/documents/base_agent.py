"""
Base Document Agent — Shared logic for all document agents.

Eliminates code duplication across agents by centralizing:
- LLM initialization and fallback
- Agent definition loading
- LLM response cleanup (markdown stripping)
- LaTeX validation
- Workflow/skill loading
"""
import os
import sys
import re
from typing import Optional, Dict, Any

# Add project root
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../'))
if PROJECT_ROOT not in sys.path:
    sys.path.append(PROJECT_ROOT)


class BaseDocumentAgent:
    """Common base class for all document-domain agents."""

    def __init__(self, agent_name: str, role: str, api_key: Optional[str] = None):
        """
        Args:
            agent_name: Name matching the .md file (e.g. 'document-builder').
            role:       Human-readable role description.
            api_key:    Optional API key for LLM service.
        """
        self.agent_name = agent_name
        self.role = role
        self.llm = self._init_llm(api_key)
        self.definition = self._load_agent_definition()
        self.validator = self._init_validator()

    # ------------------------------------------------------------------
    # Initialization helpers
    # ------------------------------------------------------------------

    def _init_llm(self, api_key: Optional[str]):
        """Initialize LLM service with graceful fallback."""
        try:
            from core.llm import LLMService
            return LLMService(api_key=api_key)
        except ImportError:
            return None

    def _init_validator(self):
        """Initialize LaTeX validator."""
        try:
            from core.latex_validator import LaTeXValidator
            return LaTeXValidator()
        except ImportError:
            return None

    def _load_agent_definition(self) -> str:
        """Load the agent's .md definition file from the same directory."""
        try:
            current_dir = os.path.dirname(os.path.abspath(__file__))
            file_path = os.path.join(current_dir, f"{self.agent_name}.md")
            if os.path.exists(file_path):
                with open(file_path, 'r', encoding='utf-8') as f:
                    return f.read()
            else:
                print(f"Warning: Agent definition not found at {file_path}")
        except Exception as e:
            print(f"Error loading agent definition for {self.agent_name}: {e}")
        return ""

    # ------------------------------------------------------------------
    # Workflow & Skill loading
    # ------------------------------------------------------------------

    def _load_workflow_and_skill(self, workflow_name: str, domain: str = "documents",
                                  skill_name: str = "latex_core"):
        """Load workflow spec and skill — returns (workflow, skill) strings."""
        try:
            from core.workflow_loader import load_workflow
            from core.skill_loader import load_skill
            workflow_spec = load_workflow(workflow_name, domain=domain)
            latex_skill = load_skill(skill_name)
            return workflow_spec, latex_skill
        except ImportError:
            return f"Create a {workflow_name} document.", "Use standard LaTeX."

    # ------------------------------------------------------------------
    # LLM interaction
    # ------------------------------------------------------------------

    def _generate_with_llm(self, user_prompt: str, system_prompt: str) -> Optional[str]:
        """
        Generate content via LLM with markdown cleanup.

        Returns the cleaned LaTeX string, or None if LLM is unavailable/fails.
        """
        if not self.llm:
            return None

        try:
            response = self.llm.generate(user_prompt, system_instruction=system_prompt)
            return self._clean_llm_output(response)
        except Exception as e:
            print(f"LLM Error in {self.agent_name}: {e}")
            return None

    def _clean_llm_output(self, response: str) -> str:
        """
        Strip markdown code fences from LLM response.

        Handles: ```latex ... ```, ``` ... ```, and leading/trailing whitespace.
        """
        text = response.strip()

        # Try to extract from ```latex ... ``` block
        match = re.search(r'```latex\s*\n(.*?)```', text, re.DOTALL)
        if match:
            return match.group(1).strip()

        # Try generic ``` ... ``` block
        match = re.search(r'```\s*\n(.*?)```', text, re.DOTALL)
        if match:
            return match.group(1).strip()

        # Legacy cleanup (simple prefix/suffix stripping)
        if text.startswith("```latex"):
            text = text[8:]
        elif text.startswith("```"):
            text = text[3:]
        if text.endswith("```"):
            text = text[:-3]

        return text.strip()

    # ------------------------------------------------------------------
    # System prompt builder
    # ------------------------------------------------------------------

    def _build_system_prompt(self, task_description: str,
                              extra_instructions: str = "",
                              workflow_name: Optional[str] = None) -> str:
        """
        Build a standardized system prompt from agent definition + skills.

        Args:
            task_description: The core task instruction.
            extra_instructions: Additional context or constraints.
            workflow_name: Workflow to load (e.g. 'document', 'figure').
        """
        workflow_spec, latex_skill = "", ""
        if workflow_name:
            workflow_spec, latex_skill = self._load_workflow_and_skill(workflow_name)

        parts = [
            f"You are a LaTeX expert — {self.role}.",
            "",
            "=== AGENT DEFINITION & RULES ===",
            self.definition,
            "=== END AGENT DEFINITION ===",
        ]

        if latex_skill:
            parts.extend([
                "",
                "=== LATEX SKILLS & CONVENTIONS ===",
                str(latex_skill),
                "=== END SKILLS ===",
            ])

        if workflow_spec:
            parts.extend([
                "",
                "=== WORKFLOW SPECIFICATION ===",
                str(workflow_spec),
                "=== END SPECIFICATION ===",
            ])

        parts.extend([
            "",
            task_description,
        ])

        if extra_instructions:
            parts.extend(["", extra_instructions])

        return "\n".join(parts)

    # ------------------------------------------------------------------
    # Validation
    # ------------------------------------------------------------------

    def _validate_output(self, code: str, doc_type: str = "article",
                          must_be_complete: bool = True) -> Dict:
        """
        Validate LaTeX output and return validation report.

        Returns dict with: valid (bool), errors (list), warnings (list)
        """
        if self.validator:
            return self.validator.validate(code, doc_type, must_be_complete)
        return {"valid": True, "errors": [], "warnings": []}

    # ------------------------------------------------------------------
    # Result builder
    # ------------------------------------------------------------------

    def _build_result(self, latex_code: str, doc_type: str,
                       metadata: Optional[Dict] = None,
                       must_be_complete: bool = True) -> Dict[str, Any]:
        """
        Build a standardized result dict with validation.

        Args:
            latex_code: The generated LaTeX code.
            doc_type: Type of document (article, beamer, tikz, table, etc.)
            metadata: Additional metadata to include.
            must_be_complete: Whether the code should be a full document.
        """
        validation = self._validate_output(latex_code, doc_type, must_be_complete)

        result = {
            "latex": latex_code,
            "type": doc_type,
            "metadata": metadata or {},
            "validation": validation,
        }

        # Enrich metadata
        result["metadata"]["agent"] = self.agent_name
        result["metadata"]["packages_detected"] = self._detect_packages(latex_code)

        if validation.get("warnings"):
            result["metadata"]["warnings"] = validation["warnings"]

        return result

    def _detect_packages(self, code: str) -> list:
        """Extract list of packages used in the document."""
        return re.findall(r"\\usepackage(?:\[.*?\])?\{([^}]+)\}", code)
