import os
import subprocess
import tempfile
import shutil
from pathlib import Path

def compile_latex_to_pdf(latex_code: str = None, files: list = None) -> bytes:
    """
    Compiles LaTeX code to PDF using xelatex.
    Accepts either `latex_code` (string) or `files` (list of dicts with 'name' and 'content').
    Returns the PDF bytes or raises an exception with the log if compilation fails.
    """
    # Create a temporary directory for compilation
    with tempfile.TemporaryDirectory() as temp_dir:
        working_dir = Path(temp_dir)
        
        main_tex_file = None
        
        if files:
            for file_item in files:
                name = file_item.get('name', 'unnamed.tex')
                content = file_item.get('content', '')
                
                # Prevent directory traversal
                safe_name = os.path.basename(name)
                file_path = working_dir / safe_name
                
                with open(file_path, "w", encoding="utf-8") as f:
                    f.write(content)
                    
                if safe_name in ['main.tex', 'document.tex']:
                    main_tex_file = file_path
            
            # Fallback if no main.tex or document.tex was found
            if not main_tex_file:
                for file_item in files:
                    safe_name = os.path.basename(file_item.get('name', ''))
                    if safe_name.endswith('.tex'):
                        main_tex_file = working_dir / safe_name
                        break
        else:
            main_tex_file = working_dir / "document.tex"
            with open(main_tex_file, "w", encoding="utf-8") as f:
                f.write(latex_code or "")
        
        if not main_tex_file:
            raise RuntimeError("No .tex file found to compile.")

        # Command to run xelatex
        # -interaction=nonstopmode: Don't stop on errors
        # -output-directory: Output PDF/log to temp dir
        cmd = [
            "xelatex",
            "-interaction=nonstopmode",
            "-output-directory", str(working_dir),
            str(main_tex_file.name) # Important: Run xelatex inside the directory so \includes resolve properly
        ]
        
        try:
            # Run compilation twice to resolve references (standard LaTeX practice)
            # First run
            subprocess.run(cmd, cwd=str(working_dir), check=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
            
            # Second run (for references/pagination)
            subprocess.run(cmd, cwd=str(working_dir), check=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
            
            pdf_file = main_tex_file.with_suffix(".pdf")
            log_file = main_tex_file.with_suffix(".log")
            
            if pdf_file.exists():
                with open(pdf_file, "rb") as f:
                    return f.read()
            else:
                # If PDF wasn't created, read the log file to understand why
                error_log = "PDF not created.\n"
                if log_file.exists():
                    with open(log_file, "r", encoding="utf-8", errors="replace") as f:
                        error_log += f.read()
                raise RuntimeError(f"LaTeX Compilation Failed:\n{error_log}")
                
        except subprocess.TimeoutExpired:
            raise RuntimeError("LaTeX Compilation Timed Out")
        except Exception as e:
            raise RuntimeError(f"An error occurred during compilation: {str(e)}")
