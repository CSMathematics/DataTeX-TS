// Generate disposable local data for the database reader and native PDF tests.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(process.argv[2] || tmpdir(), "basket-"));
const write = (name, body) => writeFileSync(join(root, name), body);
const preamble = String.raw`\documentclass{article}
\usepackage{fontspec,tikz,graphicx}
\setmainfont{DejaVu Serif}
\newcommand{\ask}[1]{\textbf{Άσκηση #1}}
`;
const question = String.raw`Να λύσετε την εξίσωση $x^2-5x+6=0$.`;
write("preamble.tex", preamble);
write("alternative.tex", String.raw`\documentclass[a4paper]{article}
\usepackage{amsmath,fontspec}
\setmainfont{DejaVu Serif}
\begin{document}
\label{q:one} ${question}
\end{document}`);
write("fragment.tex", question);
write("solution.tex", String.raw`Οι ρίζες είναι $2$ και $3$.`);
write("references.bib", "@book{example,title={Algebra},author={Example, A},year={2025}}");
write("source.tex", preamble + String.raw`\begin{document}
\ask{1}\label{q:one} ${question}

\begin{tikzpicture}\draw (0,0) parabola (2,1);\end{tikzpicture}
\newpage\ask{2} Βρείτε το άθροισμα των ριζών.
\end{document}`);
execFileSync("xelatex", ["-no-shell-escape", "-halt-on-error", "source.tex"], { cwd: root });
execFileSync("pdftoppm", ["-singlefile", "-scale-to", "180", "-png", "source.pdf", "plot"], { cwd: root });
write("external.tex", String.raw`\input{preamble}\begin{document}\label{q:one}
\includegraphics{./plot.png}\cite{example}\bibliographystyle{plain}\bibliography{references}
\end{document}`);
write("broken.tex", "\\unknowncommand");
write("broken.pdf", "not a PDF");
write("empty.tex", question);
write("empty.pdf", "");
for (let i = 1; i <= 200; i++) {
  const file = join(root, `Άσκηση ${String(i).padStart(3, "0")}`);
  for (const ext of [".tex", ".pdf"]) copyFileSync(join(root, `source${ext}`), file + ext);
}
utimesSync(join(root, "Άσκηση 010.pdf"), 1, 1);
copyFileSync(join(root, "source.pdf"), join(root, "missing.pdf"));
write("session.json", JSON.stringify({
  missing: join(root, "missing.tex"),
  editor: { id: join(root, "fragment.tex"), type: "editor", isDirty: true, content: "Να λυθεί η εξίσωση $x^2=1$." },
  solution: { sourcePath: join(root, "fragment.tex"), path: join(root, "solution.tex") },
}, null, 2));
console.log(root);
