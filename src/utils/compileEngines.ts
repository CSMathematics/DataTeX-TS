export interface CompileEngineOption {
  id: string;
  labelKey: string;
}

export const PRIMARY_COMPILE_ENGINES: readonly CompileEngineOption[] = [
  { id: "pdflatex", labelKey: "editorActionBar.enginePdfLaTeX" },
  { id: "xelatex", labelKey: "editorActionBar.engineXeLaTeX" },
  { id: "lualatex", labelKey: "editorActionBar.engineLuaLaTeX" },
  { id: "pythontex", labelKey: "editorActionBar.enginePythonTeX" },
];

export const AUX_COMPILE_ENGINES: readonly CompileEngineOption[] = [
  { id: "latex", labelKey: "editorActionBar.engineLaTeX" },
  { id: "bibtex", labelKey: "editorActionBar.engineBibTeX" },
  { id: "biber", labelKey: "editorActionBar.engineBiber" },
];

const ALL_COMPILE_ENGINES = [
  ...PRIMARY_COMPILE_ENGINES,
  ...AUX_COMPILE_ENGINES,
];

export const getCompileEngineLabelKey = (
  engine: string,
): string | undefined =>
  ALL_COMPILE_ENGINES.find((option) => option.id === engine)?.labelKey;
