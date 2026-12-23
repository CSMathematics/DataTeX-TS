#!/usr/bin/env node
/**
 * Guard against UI colors that ignore the application theme.
 *
 * Checks:
 *  1. No raw color literals (#hex / rgb() / rgba() / hsl()) in UI components
 *     or App.css, except files documented as document/canvas/user-color owners.
 *  2. Every var(--app-*) reference is actually declared somewhere in src/.
 *
 * Mantine palette usages (e.g. color="blue") are reported separately by
 * --palette as a migration aid and do not fail the default check yet.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcRoot = path.join(root, "src");

// Files whose literals are document colors, previews, user color values, or
// theme definitions rather than fixed app chrome. Keep this list small and
// add a reason when growing it.
const ALLOWED_RAW_COLOR_FILES = new Set([
  "src/styles/pdf-viewer.css", // white PDF paper, fallback accent, search highlights on paper
  "src/components/packages/PackageStudioWorkspace.tsx", // LaTeX/xcolor/listings document colors
  "src/components/wizards/FancyhdrVisualizer.tsx", // white paper preview
  "src/components/wizards/preamble/preview/PageVisualizer.tsx", // white paper preview
  "src/components/database/PdfViewerContainer.tsx", // PDF page/annotation highlights
  "src/components/database/VisualGraphView.tsx", // canvas fallback colors
  "src/components/git/GitGraphView.tsx", // theme-aware categorical graph lanes
  "src/components/bibliography/BibliographyWorkspace.tsx", // user annotation colors
  "src/components/settings/AdvancedThemeEditor.tsx", // color input placeholders
  "src/components/settings/SyntaxHighlightingSettings.tsx", // syntax color input helper
  "src/components/tags/TagStudioWorkspace.tsx", // user tag swatch colors
  "src/components/tags/TagChip.tsx", // fallback tag color before contrast adjustment
  "src/components/wizards/TikzWizard.tsx", // TikZ document colors/defaults
  "src/components/wizards/TikzPgfPlotsWizard.tsx", // pgfplots document colors/defaults
  "src/components/wizards/TableWizard.tsx", // table document colors
  "src/components/wizards/TabularrayWizard.tsx", // table document colors
  "src/components/wizards/UnifiedTableWizard.tsx", // table document colors
  "src/components/wizards/preamble/tabs/ColorsTab.tsx", // xcolor/named color defaults
]);

const COLOR_LITERAL = /(?:#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\))/g;
const RAW_SHADOW = /box-shadow\s*:|text-shadow\s*:/;
const PALETTE_PROP = /\b(?:color|bg|c|variantColor)="(?:blue|red|green|orange|yellow|teal|violet|gray|dark|indigo|pink|grape|cyan)(?:\.[0-9]+)?"/g;
const PALETTE_VAR = /var\(--mantine-color-(?:blue|red|green|orange|yellow|teal|violet|gray|dark|indigo|pink|grape|cyan)-/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (/\.(?:ts|tsx|css)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const allFiles = walk(srcRoot);
const relative = (file) => path.relative(root, file).split(path.sep).join("/");

// Declared --app-* custom properties anywhere in src (theme compiler, resolver, CSS).
const declaredAppVars = new Set();
for (const file of allFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(/(--app-[a-z0-9-]+)["']?\s*:/g)) {
    declaredAppVars.add(match[1]);
  }
  for (const match of text.matchAll(/setProperty\(\s*["'](--app-[a-z0-9-]+)["']/g)) {
    declaredAppVars.add(match[1]);
  }
}

const errors = [];
const paletteFindings = [];

for (const file of allFiles) {
  const rel = relative(file);
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  const isComponent = rel.startsWith("src/components/");
  const isUiSurface = isComponent || rel === "src/App.css" || rel.startsWith("src/styles/");

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;

    if (isUiSurface && !ALLOWED_RAW_COLOR_FILES.has(rel) && !RAW_SHADOW.test(line)) {
      const literals = line.match(COLOR_LITERAL);
      if (literals) {
        errors.push(`${rel}:${lineNo} raw color literal ${literals.join(", ")}`);
      }
    }

    if (isUiSurface && !line.includes("${")) {
      for (const match of line.matchAll(/var\(\s*(--app-[a-z0-9-]+)/g)) {
        const name = match[1];
        if (!declaredAppVars.has(name)) {
          errors.push(`${rel}:${lineNo} undeclared CSS variable ${name}`);
        }
      }
    }

    if (isComponent) {
      const props = line.match(PALETTE_PROP);
      const vars = line.match(PALETTE_VAR);
      if (props) paletteFindings.push(`${rel}:${lineNo} ${props.join(", ")}`);
      if (vars) paletteFindings.push(`${rel}:${lineNo} ${vars.join(", ")}`);
    }
  });
}

const showPalette = process.argv.includes("--palette");

if (paletteFindings.length > 0) {
  const label = showPalette ? "Palette findings" : "Palette migration remaining (informational)";
  console.log(`${label}: ${paletteFindings.length} (run with --palette to list)`);
  if (showPalette) {
    for (const finding of paletteFindings) console.log(`  ${finding}`);
  }
}

if (errors.length > 0) {
  console.error(`Theme color check failed with ${errors.length} issue(s):`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}

console.log("Theme color check passed.");
