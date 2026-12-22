import type { BuilderPackageRequirement, LatexPackageAnalysis, ManagedGeneratedBlock } from "./packageStudioService";

/** Supplement library metadata for common wizard output. Only inspect the
 * reusable body: the source document's layout belongs to its own preamble. */
export function fragmentRequirements(body: string, declared: unknown): BuilderPackageRequirement[] {
  const text = body.replace(/(?<!\\)%[^\n]*/g, "");
  const names = new Set<string>();
  if (Array.isArray(declared)) {
    for (const id of declared) {
      if (typeof id === "string" && /^[\w.-]+$/.test(id)) names.add(id.replace(/\.sty$/, ""));
    }
  }
  if (/\\(?:toprule|bottomrule|midrule|cmidrule)\b/.test(text)) names.add("booktabs");
  if (/\\multirow\b/.test(text)) names.add("multirow");
  if (/\\begin\{(?:long)?tblr\}/.test(text)) names.add("tabularray");
  if (/\\begin\{longtable\}/.test(text)) names.add("longtable");
  if (/\\begin\{tabularx\}/.test(text)) names.add("tabularx");
  if (/\\begin\{lstlisting\}|\\lstinline\b/.test(text)) names.add("listings");
  if (/\\begin\{minted\}|\\mintinline\b/.test(text)) names.add("minted");
  if (/\\begin\{(?:align|gather|split|matrix|pmatrix|cases)\*?\}|\\(?:dfrac|tfrac|eqref)\b/.test(text)) names.add("amsmath");
  if (/\\begin\{tikzpicture\}/.test(text)) names.add("tikz");
  if (/\\tkz[A-Z]/.test(text)) names.add("tkz-euclide");
  if (/\\includegraphics\b/.test(text)) names.add("graphicx");
  if (/\\(?:SI|qty|unit|num|qtyrange|qtylist)\b/.test(text)) names.add("siunitx");
  const table = /\\(?:cellcolor|rowcolor|columncolor)\b/.test(text);
  if (table || /\\(?:textcolor|colorbox|fcolorbox)\b/.test(text)) names.add("xcolor");
  return Array.from(names, packageId => ({ packageId, options: table && packageId === "xcolor" ? ["table"] : [] }));
}

// Keep only portable definitions used by the fragment. Never import document
// layout or copy the entire source preamble into a different document.
export function portableSetup(body: string, preamble: string, analysis: LatexPackageAnalysis, declared: unknown) {
  const requirements = fragmentRequirements(body, declared);
  const blocks: ManagedGeneratedBlock[] = [];
  const requirePackage = (packageId: string) => {
    if (!requirements.some(r => r.packageId === packageId)) requirements.push({ packageId, options: [] });
  };
  const definitions = preamble.split(/\r?\n/).map(line => line.trim()).filter(line =>
    /^\\(?:definecolor|colorlet|DeclarePairedDelimiter|newtagform)\b/.test(line));
  let uses = body.replace(/(?<!\\)%[^\n]*/g, "");
  for (const code of definitions.reverse()) {
    const color = code.match(/^\\(?:definecolor|colorlet)\{([\w.-]+)\}/)?.[1];
    const command = code.match(/^\\DeclarePairedDelimiter\\([a-zA-Z]+)\b/)?.[1];
    const tag = code.match(/^\\newtagform\{([\w.-]+)\}/)?.[1];
    const name = color ?? command ?? tag;
    if (!name || !code.endsWith("}")) continue;
    if (color && !uses.split(/[^\w.-]/).includes(color)) continue;
    if (command && !new RegExp(`\\\\${command}\\b`).test(uses)) continue;
    if (tag && !uses.includes(`\\usetagform{${tag}}`)) continue;
    requirePackage(color ? "xcolor" : "mathtools");
    blocks.unshift({ blockId: `basket-${color ? "color" : command ? "command" : "tag"}-${name.replace(/\./g, "_dot_")}`, code });
    uses += `\n${code}`;
  }
  for (const declaration of analysis.declarations) {
    const { kind, name, options } = declaration;
    if (kind === "tikzLibrary" && requirements.some(r => r.packageId === "tikz") && /^[\w.-]+$/.test(name)) {
      blocks.push({ blockId: `basket-tikz-${name.replace(/\./g, "_dot_")}`, code: `\\usetikzlibrary{${name}}` });
    }
    if (kind !== "usePackage" && kind !== "requirePackage") continue;
    const req = requirements.find(r => r.packageId === name);
    if (req) req.options = [...new Set([...req.options, ...options])];
  }
  return { requirements, blocks };
}

export function missingSetup(blocks: ManagedGeneratedBlock[], preamble: string, analysis: LatexPackageAnalysis) {
  const missing = new Map<string, ManagedGeneratedBlock>();
  const lines = preamble.split(/\r?\n/).map(line => line.trim());
  for (const block of blocks) {
    const library = block.code.match(/^\\usetikzlibrary\{([^}]+)\}/)?.[1];
    if (library && analysis.declarations.some(d => d.kind === "tikzLibrary" && d.name === library)) continue;
    if (lines.includes(block.code)) continue;
    const key = block.code.match(/^\\(?:definecolor|colorlet|newtagform)\{[^}]+\}|^\\DeclarePairedDelimiter\\[a-zA-Z]+\{/)?.[0];
    const prior = missing.get(block.blockId);
    if ((prior && prior.code !== block.code) || (key && lines.some(line =>
      line.replace(/^\\colorlet/, "\\definecolor").startsWith(key.replace(/^\\colorlet/, "\\definecolor"))))) {
      throw new Error(`Conflicting definition: ${key ?? block.blockId}`);
    }
    missing.set(block.blockId, block);
  }
  // The Rust planner inserts each new block at the same package boundary.
  return Array.from(missing.values()).reverse();
}
