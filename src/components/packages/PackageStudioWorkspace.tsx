import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
type KatexModule = typeof import("katex").default;

let loadedKatex: KatexModule | null = null;
let katexLoadPromise: Promise<KatexModule> | null = null;

function loadKatex(): Promise<KatexModule> {
  if (loadedKatex) return Promise.resolve(loadedKatex);
  if (!katexLoadPromise) {
    katexLoadPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ])
      .then(([mod]) => {
        loadedKatex = mod.default;
        return mod.default;
      })
      .catch((err) => {
        katexLoadPromise = null;
        throw err;
      });
  }
  return katexLoadPromise;
}
import {
  Alert,
  ActionIcon,
  Badge,
  Box,
  Button,
  Card,
  ColorInput,
  Group,
  Input,
  Loader,
  NativeSelect,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  ThemeIcon,
  Title,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faArrowLeft,
  faBookOpen,
  faBoxOpen,
  faCheck,
  faCircleInfo,
  faCode,
  faCopy,
  faExclamationTriangle,
  faExternalLinkAlt,
  faFileImport,
  faFileLines,
  faEraser,
  faFillDrip,
  faFolderOpen,
  faImage,
  faFlask,
  faBold,
  faItalic,
  faPlus,
  faLayerGroup,
  faListOl,
  faPen,
  faSquareRootAlt,
  faTable,
  faTrash,
  faWandMagicSparkles,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import { StudioSplit } from "./StudioSplit";
import { useStudioDocument, type StudioDocument } from "./useStudioDocument";
import type { GraphicsDraft, GraphicsStudioSessionMode, StudioDraft, StudioHost, StudioPlan } from "./studioDocument";
import { planGraphicsSource, recoverGraphicsPicture, type GraphicsPreview } from "./graphicsPreview";
import {
  analyzeLatexPackages,
  calculateSourceSha256,
  discoverGraphicsTikzpictures,
  generateCodeHighlighting,
  generateCodeHighlightingSnippet,
  generateEnumitem,
  generateFancyhdr,
  generateGeometry,
  generateGraphicx,
  generateMath,
  generateSiunitx,
  generateTable,
  generateXcolor,
  importCodeHighlighting,
  importEnumitem,
  importFancyhdr,
  importGeometry,
  importGraphicx,
  importSiunitx,
  importXcolor,
  listMathImports,
  listBuilderOptions,
  listPackagePresets,
  prepareGraphicsNewDrawing,
  prepareGraphicsTikzpicture,
  savePackagePreset,
  deletePackagePreset,
  selectGraphicsTikzpictureFromFocus,
  type BuilderOutput,
  type BuilderConfigurationDraft,
  type BuilderCategory,
  type BuilderDescriptor,
  type CodeHighlightingBuilderRequest,
  type EnumitemBuilderRequest,
  type FancyhdrBuilderRequest,
  type GeometryBuilderRequest,
  type GraphicxBuilderRequest,
  type LatexPackageAnalysis,
  type MathImportedSnippet,
  type MathBuilderRequest,
  type SiunitxBuilderRequest,
  type SiunitxUnitComponent,
  type TableBuilderRequest,
  type TableCellSpan,
  type TableCellStyle,
  type BuilderOutputTarget,
  type BuilderPackageOptionDescriptor,
  type BuilderSupportLevel,
  type PackageDiagnostic,
  type PackageEditPlan,
  type PackagePreset,
  type PackageStudioEditReview,
  type PackageStudioHostFileActionResult,
  type PackageStudioHostSaveAsPickRequest,
  type PackageStudioHostSaveAsPickResult,
  type PackageStudioHostSaveAsRequest,
  type PackageStudioHostSaveRequest,
  type PackageStudioHostSvgExportRequest,
  type PackageStudioSourceFocus,
  type GraphicsTikzpictureDiscovery,
  type GraphicsTikzpictureTargetDescriptor,
  type GraphicsDrawingInsertionTarget,
  type GraphicsDrawingWrapper,
  type XcolorBuilderRequest,
  applyPackageTextEdits,
  utf8ByteOffsetToStringIndex,
} from "../../services/packageStudioService";
import { LazyStoicheiaPackageStudio } from "./LazyStoicheiaPackageStudio";
import type {
  StoicheiaApplyPayload,
  StoicheiaApplyLifecycle,
  StoicheiaHostDocument,
  StoicheiaSvgExportLifecycle,
  StoicheiaSvgExportPayload,
} from "../../features/stoicheia/bridge/documentBridge";
import type { AppLanguage } from "../../features/stoicheia/i18n";
import type {
  LatexCompiler,
  LatexEnginePaths,
} from "../../features/stoicheia/store";
import type { AppTheme } from "../../features/stoicheia/theme";
import { LANGUAGES_DB } from "../wizards/preamble/LanguageDb";

export interface PackageStudioWorkspaceProps {
  studioHost?: StudioHost;
  activeBuilderId?: string | null;
  onSelectBuilder: (builderId: string) => void;
  onBackToEditor: () => void;
  onInsertCode: (code: string) => void;
  onFixDiagnostic?: (diagnostic: PackageDiagnostic) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
  onRevealSourceLine?: (line: number) => void;
  onReviewEditPlan?: (
    plan: PackageEditPlan,
    source: string,
    targetFilePath: string,
  ) => boolean;
  pendingEditReview?: PackageStudioEditReview | null;
  onApplyPendingEditPlan?: (focus?: PackageStudioSourceFocus) => boolean;
  onDismissPendingEditPlan?: () => void;
  onSaveHostDocument?: (
    request: Readonly<PackageStudioHostSaveRequest>,
  ) => Promise<boolean>;
  onChooseHostSaveAsTarget?: (
    request: Readonly<PackageStudioHostSaveAsPickRequest>,
  ) => Promise<PackageStudioHostSaveAsPickResult>;
  onSaveAsHostDocument?: (
    request: Readonly<PackageStudioHostSaveAsRequest>,
  ) => Promise<PackageStudioHostFileActionResult>;
  onExportHostSvg?: (
    request: Readonly<PackageStudioHostSvgExportRequest>,
  ) => Promise<PackageStudioHostFileActionResult>;
  onRegisterGraphicsSaveRequest?: (
    requestSave: (() => void) | null,
  ) => void;
  onRegisterGraphicsSaveAsRequest?: (
    requestSaveAs: (() => void) | null,
  ) => void;
  activeFilePath?: string;
  activeFileContent?: string;
  activeFileFocus?: PackageStudioSourceFocus | null;
  hostTheme?: AppTheme;
  hostPalette?: import("../../themes/theme-types").SemanticTokens;
  hostLanguage?: string;
  hostLatexCompiler?: LatexCompiler;
  hostLatexEnginePaths?: LatexEnginePaths;
  hostDvisvgmPath?: string;
  onOpenHostSettings?: () => void;
}

type PendingGraphicsApply = {
  preview?: StudioPlan;
  context?: StudioDocument["context"];
  payload: Readonly<StoicheiaApplyPayload>;
  plan: PackageEditPlan;
  intent: "apply" | "save" | "saveAs";
  saveAsTargetFilePath?: string;
  lifecycle: Readonly<StoicheiaApplyLifecycle>;
};

type GraphicsSnapshot = Pick<PendingGraphicsApply, "payload" | "lifecycle">;

type GraphicsDocumentActionRequest = {
  intent: "apply" | "save" | "saveAs";
  saveAsTargetFilePath?: string;
  payload: Readonly<StoicheiaApplyPayload>;
  lifecycle: Readonly<StoicheiaApplyLifecycle>;
};

type GraphicsSelectionPreference =
  | Readonly<{ path: string; kind: "fullDocument" }>
  | Readonly<{ path: string; kind: "tikzpicture"; ordinal: number }>
  | Readonly<{ path: string; kind: "newDrawing" }>;

type CategoryMeta = {
  label: string;
  color: string;
  icon: IconDefinition;
};

const CATEGORY_META: Record<BuilderCategory, CategoryMeta> = {
  layout: { label: "Layout", color: "indigo", icon: faLayerGroup },
  code: { label: "Code", color: "violet", icon: faCode },
  tables: { label: "Tables", color: "cyan", icon: faTable },
  math: { label: "Math", color: "teal", icon: faSquareRootAlt },
  graphics: { label: "Graphics", color: "orange", icon: faImage },
  bibliography: { label: "Bibliography", color: "blue", icon: faBookOpen },
  document: { label: "Document", color: "gray", icon: faFileLines },
};

const OUTPUT_TARGET_LABELS: Record<BuilderOutputTarget, string> = {
  preamble: "Preamble",
  body: "Body",
  fullDocument: "Full document",
};

const SUPPORT_LABELS: Record<BuilderSupportLevel, string> = {
  nativeEditable: "Native editable builder",
  generated: "Generated code",
  assistedSource: "Assisted source",
  previewOnly: "Preview only",
};

const AUTO_OPTION_VALUE = "__datatex_auto__";
let stoicheiaWorkspaceSessionSequence = 0;
let stoicheiaNewDrawingSequence = 0;

const nextStoicheiaWorkspaceSessionId = () =>
  `package-studio-${++stoicheiaWorkspaceSessionSequence}`;
const nextStoicheiaNewDrawingId = () =>
  `new-drawing-${++stoicheiaNewDrawingSequence}`;

const graphicsPayloadMatchesDocument = (
  payload: Readonly<StoicheiaApplyPayload>,
  document: StoicheiaHostDocument | null,
) =>
  Boolean(
    document &&
      payload.sessionId === document.sessionId &&
      payload.documentId === document.id &&
      payload.filePath === document.path &&
      payload.baselineSource === document.source &&
      payload.sourceRevision.trim() &&
      payload.target.kind === (document.target?.kind ?? "fullDocument") &&
      (payload.target.kind !== "tikzpicture" ||
        (document.target?.kind === "tikzpicture" &&
          payload.target.ordinal === document.target.ordinal)),
  );

const graphicsTargetsMatch = (
  left: StoicheiaApplyPayload["target"],
  right: StoicheiaApplyPayload["target"],
) =>
  left.kind === right.kind &&
  (left.kind !== "tikzpicture" ||
    (right.kind === "tikzpicture" && left.ordinal === right.ordinal));

const graphicsPayloadsMatch = (
  left: Readonly<StoicheiaApplyPayload>,
  right: Readonly<StoicheiaApplyPayload>,
) =>
  left.sessionId === right.sessionId &&
  left.documentId === right.documentId &&
  left.filePath === right.filePath &&
  left.baselineSource === right.baselineSource &&
  left.sourceRevision === right.sourceRevision &&
  left.nextSource === right.nextSource &&
  graphicsTargetsMatch(left.target, right.target);

const graphicsPayloadMatchesTargetIdentity = (
  payload: Readonly<StoicheiaApplyPayload>,
  document: StoicheiaHostDocument | null,
) =>
  Boolean(
    document &&
      payload.sessionId === document.sessionId &&
      payload.documentId === document.id &&
      payload.filePath === document.path &&
      graphicsTargetsMatch(
        payload.target,
        document.target ?? { kind: "fullDocument" },
      ),
  );

const graphicsSvgPayloadMatchesTargetIdentity = (
  payload: Readonly<StoicheiaSvgExportPayload>,
  document: StoicheiaHostDocument | null,
) =>
  Boolean(
    document &&
      payload.sessionId === document.sessionId &&
      payload.documentId === document.id &&
      payload.filePath === document.path &&
      payload.target.kind === (document.target?.kind ?? "fullDocument") &&
      (payload.target.kind !== "tikzpicture" ||
        (document.target?.kind === "tikzpicture" &&
          payload.target.ordinal === document.target.ordinal)),
  );

const suggestGraphicsSaveAsFileName = (filePath: string) => {
  const filename = filePath.split(/[/\\]/).pop()?.trim() || "drawing.tex";
  const extensionMatch = filename.match(/\.(tex|sty|cls)$/i);
  if (!extensionMatch) return `${filename}-copy.tex`;
  const extension = extensionMatch[0];
  return `${filename.slice(0, -extension.length)}-copy${extension}`;
};

const STOICHEIA_LANGUAGES = new Set<AppLanguage>([
  "en",
  "el",
  "fr",
  "it",
  "de",
  "ru",
  "es",
  "pt",
  "pl",
  "tr",
  "nl",
  "zh",
  "ja",
  "ar",
]);

const normalizeStoicheiaLanguage = (language?: string): AppLanguage => {
  const normalized = language?.trim().toLowerCase().split(/[-_]/)[0];
  return STOICHEIA_LANGUAGES.has(normalized as AppLanguage)
    ? (normalized as AppLanguage)
    : "en";
};

const inputValue = (
  event: React.ChangeEvent<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >,
) => event.currentTarget?.value ?? "";

const inputChecked = (event: React.ChangeEvent<HTMLInputElement>) =>
  event.currentTarget?.checked ?? false;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const clonePresetObject = (value: object): Record<string, unknown> =>
  JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

const buildBuilderPresetPayload = (request: object): Record<string, unknown> => ({
  kind: "builderRequest",
  request: clonePresetObject(request),
});

const extractBuilderPresetRequest = (
  preset: PackagePreset,
): Record<string, unknown> | null => {
  if (isRecord(preset.payload.request)) return preset.payload.request;
  return isRecord(preset.payload) ? preset.payload : null;
};

const mergeBuilderPresetRequest = <TRequest extends object>(
  defaults: TRequest,
  payload: Record<string, unknown>,
): TRequest => ({
  ...defaults,
  ...payload,
});

const uniquePackageIds = (packageIds: readonly string[]) =>
  Array.from(
    new Set(
      packageIds
        .map((packageId) => packageId.trim())
        .filter((packageId) => packageId.length > 0),
    ),
  );

const requiredPackagesFromOutput = (
  output: BuilderOutput | null,
  fallback: readonly string[],
) =>
  uniquePackageIds(
    output?.requirements.map((requirement) => requirement.packageId) ?? fallback,
  );

const DEFAULT_GEOMETRY_REQUEST: GeometryBuilderRequest = {
  enabled: true,
  marginTop: 2.5,
  marginBottom: 2.5,
  marginLeft: 2.5,
  marginRight: 2.5,
  columns: "one",
  columnSep: 0.5,
  sidedness: "oneside",
  marginNotes: false,
  marginSep: 0.5,
  marginWidth: 3,
  includeMp: false,
  headHeight: 0,
  headSep: 0,
  footSkip: 0,
  bindingOffset: 0,
  hOffset: 0,
  vOffset: 0,
  includeHead: false,
  includeFoot: false,
};

const DEFAULT_GRAPHICX_REQUEST: GraphicxBuilderRequest = {
  enabled: true,
  filePath: "image.png",
  width: "0.8",
  widthUnit: "\\textwidth",
  height: "",
  heightUnit: "cm",
  keepAspectRatio: true,
  scale: null,
  angle: null,
  useFigure: true,
  center: true,
  caption: "Caption",
  label: "fig:my_image",
  placement: "ht",
};

const GRAPHICX_WIDTH_UNITS = ["\\textwidth", "\\linewidth", "cm", "mm", "in", "pt"];
const GRAPHICX_HEIGHT_UNITS = ["cm", "mm", "in", "pt", "\\textheight"];
const GRAPHICX_PLACEMENTS = [
  { value: "h", label: "Here (h)" },
  { value: "t", label: "Top (t)" },
  { value: "b", label: "Bottom (b)" },
  { value: "p", label: "Page (p)" },
  { value: "ht", label: "Here/Top (ht)" },
  { value: "!ht", label: "Force Here/Top (!ht)" },
  { value: "H", label: "Exactly here (H)" },
];

const createDefaultTableCellStyle = (): TableCellStyle => ({
  bold: false,
  italic: false,
  alignment: "",
  verticalAlignment: "",
  backgroundColor: "",
  textColor: "",
});

const createDefaultTableCellSpan = (): TableCellSpan => ({
  rowSpan: 1,
  colSpan: 1,
  hidden: false,
});

const createDefaultTableStyleRow = (columns: number): TableCellStyle[] =>
  Array.from({ length: columns }, createDefaultTableCellStyle);

const createDefaultTableSpanRow = (columns: number): TableCellSpan[] =>
  Array.from({ length: columns }, createDefaultTableCellSpan);

const createDefaultTableSpanGrid = (
  rows: number,
  columns: number,
): TableCellSpan[][] =>
  Array.from({ length: rows }, () => createDefaultTableSpanRow(columns));

const hasMergedTableCells = (spans: TableCellSpan[][]): boolean =>
  spans.some((row) =>
    row.some((span) => span.hidden || span.rowSpan > 1 || span.colSpan > 1),
  );

const MAX_TABLE_ROWS = 50;
const MAX_TABLE_COLUMNS = 20;

const detectTableImportDelimiter = (text: string): string => {
  const counts = { "\t": 0, ",": 0, ";": 0 };
  let quoted = false;
  let hasContent = false;
  // Inspect only the first nonblank record, including quoted line breaks.
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && (char === "\n" || char === "\r")) {
      if (hasContent) break;
      counts["\t"] = 0;
    } else if (!quoted && (char === "\t" || char === "," || char === ";")) {
      counts[char] += 1;
    }
    if (!hasContent && char.trim()) hasContent = true;
  }
  if (counts["\t"] >= Math.max(counts[","], counts[";"])) return "\t";
  return counts[","] >= counts[";"] ? "," : ";";
};

const parseDelimitedTableText = (text: string): string[][] => {
  const delimiter = detectTableImportDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let hasValue = false;

  const finishCell = () => {
    const value = cell.trim();
    if (value) hasValue = true;
    if (row.length < MAX_TABLE_COLUMNS) row.push(value);
    cell = "";
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && char === delimiter) {
      finishCell();
    } else if (!quoted && (char === "\n" || char === "\r")) {
      finishCell();
      if (hasValue) rows.push(row);
      if (rows.length === MAX_TABLE_ROWS) return rows;
      row = [];
      hasValue = false;
      if (char === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      cell += char;
    }
  }

  finishCell();
  if (hasValue) rows.push(row);

  return rows;
};

const DEFAULT_TABLE_REQUEST: TableBuilderRequest = {
  enabled: true,
  mode: "booktabs",
  rows: 3,
  columns: 3,
  cells: [
    ["Header 1", "Header 2", "Header 3"],
    ["A", "B", "C"],
    ["1", "2", "3"],
  ],
  cellStyles: [
    createDefaultTableStyleRow(3),
    createDefaultTableStyleRow(3),
    createDefaultTableStyleRow(3),
  ],
  cellSpans: [
    [
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
    ],
    [
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
    ],
    [
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
      { rowSpan: 1, colSpan: 1, hidden: false },
    ],
  ],
  columnAlignments: ["l", "c", "r"],
  columnWeights: ["", "", ""],
  fontSize: "normalsize",
  rowStretch: 1,
  theme: "",
  hlines: true,
  vlines: false,
  useTableEnvironment: true,
  center: true,
  caption: "Table caption",
  label: "tab:my_table",
  placement: "ht",
  longTable: false,
};

const DEFAULT_MATH_REQUEST: MathBuilderRequest = {
  enabled: true,
  mode: "environment",
  environmentType: "align",
  starred: false,
  label: "eq:example",
  content: "x &= y + z",
  matrixType: "pmatrix",
  matrixRows: 2,
  matrixColumns: 2,
  matrixStarred: false,
  matrixAlignment: "c",
  matrixCells: [
    ["a", "b"],
    ["c", "d"],
  ],
  toolType: "arrow",
  arrowType: "xrightarrow",
  arrowAbove: "f",
  arrowBelow: "",
  bracketType: "underbracket",
  bracketContent: "a + b",
  bracketThickness: "",
  bracketHeight: "",
  splitFractionType: "splitfrac",
  splitFractionTop: "a + b",
  splitFractionBottom: "c + d",
  prescriptSup: "14",
  prescriptSub: "6",
  prescriptArg: "C",
  delimiterCommand: "norm",
  delimiterLeft: "\\lVert",
  delimiterRight: "\\rVert",
  tagAction: "newtagform",
  tagName: "brackets",
  tagLeft: "[",
  tagRight: "]",
  tagFormat: "",
  tagRefLabel: "eq:example",
  delimiterMathType: "display_brackets",
  delimiterMathContent: "E = mc^2",
};

const MATH_MODES = [
  { value: "environment", label: "Environment" },
  { value: "matrix", label: "Matrix" },
  { value: "tool", label: "Mathtools snippet" },
  { value: "tag", label: "Equation tags" },
  { value: "delimited", label: "Delimited math" },
];

const MATH_DELIMITER_TYPES = [
  { value: "display_brackets", label: "\\[ ... \\] display" },
  { value: "inline_parens", label: "\\( ... \\) inline" },
  { value: "inline_dollar", label: "$ ... $ inline" },
  { value: "display_dollars", label: "$$ ... $$ display" },
];

const MATH_ENVIRONMENTS = [
  { value: "equation", label: "equation" },
  { value: "align", label: "align" },
  { value: "aligned", label: "aligned" },
  { value: "gather", label: "gather" },
  { value: "gathered", label: "gathered" },
  { value: "lgathered", label: "lgathered · mathtools" },
  { value: "rgathered", label: "rgathered · mathtools" },
  { value: "multline", label: "multline" },
  { value: "flalign", label: "flalign" },
  { value: "cases", label: "cases" },
  { value: "split", label: "split" },
  { value: "dcases", label: "dcases · mathtools" },
  { value: "rcases", label: "rcases · mathtools" },
];

const MATH_MATRIX_TYPES = [
  { value: "pmatrix", label: "( ) pmatrix" },
  { value: "bmatrix", label: "[ ] bmatrix" },
  { value: "Bmatrix", label: "{ } Bmatrix" },
  { value: "vmatrix", label: "| | vmatrix" },
  { value: "Vmatrix", label: "‖ ‖ Vmatrix" },
  { value: "matrix", label: "matrix" },
  { value: "smallmatrix", label: "smallmatrix" },
];

const MATHTOOLS_TOOL_TYPES = [
  { value: "arrow", label: "Extensible arrow" },
  { value: "bracket", label: "Bracket / brace" },
  { value: "split_fraction", label: "Split fraction" },
  { value: "prescript", label: "Prescript" },
  { value: "delimiter", label: "Paired delimiter" },
];

const MATHTOOLS_ARROWS = [
  "xrightarrow",
  "xleftarrow",
  "xleftrightarrow",
  "xRightarrow",
  "xLeftarrow",
  "xLeftrightarrow",
  "xlongequal",
  "xmapsto",
  "xhookleftarrow",
  "xhookrightarrow",
  "xleftharpoondown",
  "xleftharpoonup",
  "xleftrightharpoons",
  "xrightharpoondown",
  "xrightharpoonup",
  "xrightleftharpoons",
].map((value) => ({ value, label: `\\${value}` }));

const MATHTOOLS_BRACKETS = [
  { value: "underbracket", label: "\\underbracket" },
  { value: "overbracket", label: "\\overbracket" },
  { value: "underbrace", label: "\\underbrace" },
  { value: "overbrace", label: "\\overbrace" },
];

const MATHTOOLS_TAG_ACTIONS = [
  { value: "newtagform", label: "\\newtagform" },
  { value: "usetagform", label: "\\usetagform" },
  { value: "eqref", label: "\\eqref · amsmath" },
  { value: "refeq", label: "\\refeq" },
  { value: "noeqref", label: "\\noeqref" },
];

const DEFAULT_SIUNITX_REQUEST: SiunitxBuilderRequest = {
  enabled: true,
  snippetMode: "qty",
  number: "10.5",
  exponentMode: "input",
  roundMode: "none",
  roundPrecision: 2,
  units: [{ prefix: "\\kilo", unit: "\\meter", power: "", per: false }],
  listContent: "10; 20; 30",
  rangeStart: "5",
  rangeEnd: "10",
  perMode: "power",
  interUnitProduct: "thin",
  rangePhrase: "to",
  compatibilityWarnings: [],
};

const SIUNITX_SNIPPET_MODES = [
  { value: "qty", label: "Quantity · \\qty" },
  { value: "num", label: "Number · \\num" },
  { value: "unit", label: "Unit · \\unit" },
  { value: "qtylist", label: "Quantity list · \\qtylist" },
  { value: "qtyrange", label: "Quantity range · \\qtyrange" },
  { value: "setup", label: "Preamble setup · \\sisetup" },
];

const SIUNITX_PREFIXES = [
  { value: "", label: "none · 10⁰" },
  { value: "\\quecto", label: "quecto · q · 10⁻³⁰" },
  { value: "\\ronto", label: "ronto · r · 10⁻²⁷" },
  { value: "\\yocto", label: "yocto · y · 10⁻²⁴" },
  { value: "\\zepto", label: "zepto · z · 10⁻²¹" },
  { value: "\\atto", label: "atto · a · 10⁻¹⁸" },
  { value: "\\femto", label: "femto · f · 10⁻¹⁵" },
  { value: "\\pico", label: "pico · p · 10⁻¹²" },
  { value: "\\nano", label: "nano · n · 10⁻⁹" },
  { value: "\\micro", label: "micro · μ · 10⁻⁶" },
  { value: "\\milli", label: "milli · m · 10⁻³" },
  { value: "\\centi", label: "centi · c · 10⁻²" },
  { value: "\\deci", label: "deci · d · 10⁻¹" },
  { value: "\\deca", label: "deca · da · 10¹" },
  { value: "\\hecto", label: "hecto · h · 10²" },
  { value: "\\kilo", label: "kilo · k · 10³" },
  { value: "\\mega", label: "mega · M · 10⁶" },
  { value: "\\giga", label: "giga · G · 10⁹" },
  { value: "\\tera", label: "tera · T · 10¹²" },
  { value: "\\peta", label: "peta · P · 10¹⁵" },
  { value: "\\exa", label: "exa · E · 10¹⁸" },
  { value: "\\zetta", label: "zetta · Z · 10²¹" },
  { value: "\\yotta", label: "yotta · Y · 10²⁴" },
  { value: "\\ronna", label: "ronna · R · 10²⁷" },
  { value: "\\quetta", label: "quetta · Q · 10³⁰" },
];

const SIUNITX_UNITS = [
  { value: "\\meter", label: "meter · m · length" },
  { value: "\\gram", label: "gram · g · mass" },
  { value: "\\second", label: "second · s · time" },
  { value: "\\ampere", label: "ampere · A · current" },
  { value: "\\kelvin", label: "kelvin · K · temperature" },
  { value: "\\mole", label: "mole · mol · amount" },
  { value: "\\candela", label: "candela · cd · luminous intensity" },
  { value: "\\radian", label: "radian · rad · angle" },
  { value: "\\steradian", label: "steradian · sr · solid angle" },
  { value: "\\hertz", label: "hertz · Hz · frequency" },
  { value: "\\newton", label: "newton · N · force" },
  { value: "\\pascal", label: "pascal · Pa · pressure" },
  { value: "\\joule", label: "joule · J · energy" },
  { value: "\\watt", label: "watt · W · power" },
  { value: "\\coulomb", label: "coulomb · C · charge" },
  { value: "\\volt", label: "volt · V · voltage" },
  { value: "\\farad", label: "farad · F · capacitance" },
  { value: "\\ohm", label: "ohm · Ω · resistance" },
  { value: "\\siemens", label: "siemens · S · conductance" },
  { value: "\\weber", label: "weber · Wb · magnetic flux" },
  { value: "\\tesla", label: "tesla · T · magnetic field" },
  { value: "\\henry", label: "henry · H · inductance" },
  { value: "\\degreeCelsius", label: "degree Celsius · °C · temperature" },
  { value: "\\lumen", label: "lumen · lm · luminous flux" },
  { value: "\\lux", label: "lux · lx · illuminance" },
  { value: "\\becquerel", label: "becquerel · Bq · activity" },
  { value: "\\gray", label: "gray · Gy · absorbed dose" },
  { value: "\\sievert", label: "sievert · Sv · dose equivalent" },
  { value: "\\katal", label: "katal · kat · catalytic activity" },
  { value: "\\minute", label: "minute · min · time" },
  { value: "\\hour", label: "hour · h · time" },
  { value: "\\day", label: "day · d · time" },
  { value: "\\degree", label: "degree · ° · angle" },
  { value: "\\arcminute", label: "arcminute · ′ · angle" },
  { value: "\\arcsecond", label: "arcsecond · ″ · angle" },
  { value: "\\hectare", label: "hectare · ha · area" },
  { value: "\\liter", label: "liter · L · volume" },
  { value: "\\tonne", label: "tonne · t · mass" },
  { value: "\\electronvolt", label: "electronvolt · eV · energy" },
  { value: "\\dalton", label: "dalton · Da · mass" },
  { value: "\\astronomicalunit", label: "astronomical unit · au · distance" },
  { value: "\\bel", label: "bel · B · logarithmic ratio" },
  { value: "\\decibel", label: "decibel · dB · logarithmic ratio" },
  { value: "\\percent", label: "percent · % · ratio" },
  { value: "\\permille", label: "per mille · ‰ · ratio" },
  { value: "\\bit", label: "bit · information" },
  { value: "\\byte", label: "byte · B · information" },
];

const SIUNITX_POWERS = [
  { value: "", label: "1" },
  { value: "\\squared", label: "²" },
  { value: "\\cubed", label: "³" },
  { value: "^{4}", label: "⁴" },
  { value: "^{-1}", label: "⁻¹" },
];

const SIUNITX_PRESETS: Array<{
  value: string;
  label: string;
  units: SiunitxUnitComponent[];
}> = [
  {
    value: "length",
    label: "Length · km",
    units: [{ prefix: "\\kilo", unit: "\\meter", power: "", per: false }],
  },
  {
    value: "velocity",
    label: "Velocity · m/s",
    units: [
      { prefix: "", unit: "\\meter", power: "", per: false },
      { prefix: "", unit: "\\second", power: "", per: true },
    ],
  },
  {
    value: "acceleration",
    label: "Acceleration · m/s²",
    units: [
      { prefix: "", unit: "\\meter", power: "", per: false },
      { prefix: "", unit: "\\second", power: "\\squared", per: true },
    ],
  },
  {
    value: "density",
    label: "Density · kg/m³",
    units: [
      { prefix: "\\kilo", unit: "\\gram", power: "", per: false },
      { prefix: "", unit: "\\meter", power: "\\cubed", per: true },
    ],
  },
  {
    value: "force",
    label: "Force · N",
    units: [{ prefix: "", unit: "\\newton", power: "", per: false }],
  },
  {
    value: "energy",
    label: "Energy · J",
    units: [{ prefix: "", unit: "\\joule", power: "", per: false }],
  },
  {
    value: "pressure",
    label: "Pressure · kPa",
    units: [{ prefix: "\\kilo", unit: "\\pascal", power: "", per: false }],
  },
  {
    value: "power",
    label: "Power · MW",
    units: [{ prefix: "\\mega", unit: "\\watt", power: "", per: false }],
  },
  {
    value: "electric-field",
    label: "Electric field · V/m",
    units: [
      { prefix: "", unit: "\\volt", power: "", per: false },
      { prefix: "", unit: "\\meter", power: "", per: true },
    ],
  },
  {
    value: "concentration",
    label: "Concentration · mol/L",
    units: [
      { prefix: "", unit: "\\mole", power: "", per: false },
      { prefix: "", unit: "\\liter", power: "", per: true },
    ],
  },
  {
    value: "data-rate",
    label: "Data rate · MB/s",
    units: [
      { prefix: "\\mega", unit: "\\byte", power: "", per: false },
      { prefix: "", unit: "\\second", power: "", per: true },
    ],
  },
];

const TABLE_MODES = [
  { value: "booktabs", label: "Booktabs" },
  { value: "tabularray", label: "Tabularray" },
  { value: "standard", label: "Standard tabular" },
];

const TABLE_FONT_SIZES = [
  "tiny",
  "scriptsize",
  "footnotesize",
  "small",
  "normalsize",
  "large",
  "Large",
];

const TABULARRAY_THEMES = [
  { value: AUTO_OPTION_VALUE, label: "No theme" },
  { value: "booktabs", label: "Booktabs" },
  { value: "conference", label: "Conference" },
  { value: "scientific", label: "Scientific" },
];

const TABLE_PLACEMENTS = [
  { value: "h", label: "Here (h)" },
  { value: "t", label: "Top (t)" },
  { value: "b", label: "Bottom (b)" },
  { value: "p", label: "Page (p)" },
  { value: "ht", label: "Here/Top (ht)" },
  { value: "!ht", label: "Force Here/Top (!ht)" },
  { value: "H", label: "Exactly here (H)" },
];

const tableCssAlign = (alignment?: string) => {
  if (alignment === "r") return "right";
  if (alignment === "c") return "center";
  return "left";
};

const tableCssVerticalAlign = (alignment?: string) => {
  if (alignment === "t") return "flex-start";
  if (alignment === "b") return "flex-end";
  return "center";
};

const findTableSpanMaster = (
  request: TableBuilderRequest,
  targetRow: number,
  targetColumn: number,
) => {
  for (let row = 0; row < request.rows; row += 1) {
    for (let column = 0; column < request.columns; column += 1) {
      const span = request.cellSpans[row]?.[column];
      if (!span || span.hidden) continue;
      const coversRow = targetRow >= row && targetRow < row + span.rowSpan;
      const coversColumn =
        targetColumn >= column && targetColumn < column + span.colSpan;
      if (coversRow && coversColumn) return { row, column };
    }
  }
  return null;
};

const hydrateGeometryFromOptions = (
  current: GeometryBuilderRequest,
  options: string[],
): GeometryBuilderRequest => {
  const next = { ...current };
  const numericKeys: Record<string, keyof GeometryBuilderRequest> = {
    top: "marginTop",
    bottom: "marginBottom",
    left: "marginLeft",
    right: "marginRight",
    columnsep: "columnSep",
    marginparsep: "marginSep",
    marginparwidth: "marginWidth",
    headheight: "headHeight",
    headsep: "headSep",
    footskip: "footSkip",
    bindingoffset: "bindingOffset",
    hoffset: "hOffset",
    voffset: "vOffset",
  };

  options.forEach((option) => {
    const [rawKey, rawValue] = option.split("=", 2);
    const key = rawKey.trim().toLowerCase();
    if (rawValue && numericKeys[key]) {
      const parsed = Number.parseFloat(rawValue.trim().replace(/cm$/i, ""));
      if (Number.isFinite(parsed)) {
        (next as unknown as Record<string, unknown>)[numericKeys[key]] = parsed;
      }
      return;
    }
    if (key === "includehead") next.includeHead = true;
    if (key === "includefoot") next.includeFoot = true;
    if (key === "includemp") {
      next.marginNotes = true;
      next.includeMp = true;
    }
    if (key === "asymmetric") next.sidedness = "asymmetric";
  });

  if (options.some((option) => option.toLowerCase().startsWith("columnsep="))) {
    next.columns = "two";
  }
  if (
    options.some((option) =>
      ["marginparsep", "marginparwidth"].some((key) =>
        option.toLowerCase().startsWith(`${key}=`),
      ),
    )
  ) {
    next.marginNotes = true;
  }
  return next;
};

const DEFAULT_CODE_HIGHLIGHTING_REQUEST: CodeHighlightingBuilderRequest = {
  engine: "listings",
  language: "python",
  showNumbers: true,
  breakLines: true,
  showFrame: true,
  mintedStyle: "friendly",
  lstColors: {
    keyword: "#0000FF",
    string: "#A020F0",
    comment: "#008000",
    background: "#F5F5F5",
  },
};

const DEFAULT_FANCYHDR_REQUEST: FancyhdrBuilderRequest = {
  enabled: true,
  documentType: "twoside",
  pageStyle: "fancy",
  clearFields: true,
  packageOptions: [],
  headerOddLeft: "",
  headerOddCenter: "",
  headerOddRight: "\\thepage",
  headerEvenLeft: "\\thepage",
  headerEvenCenter: "",
  headerEvenRight: "",
  footerOddLeft: "",
  footerOddCenter: "",
  footerOddRight: "",
  footerEvenLeft: "",
  footerEvenCenter: "",
  footerEvenRight: "",
  headRuleWidth: 0.4,
  footRuleWidth: 0,
};

const FANCYHDR_COMMAND_CHIPS = [
  { label: "Page", value: "\\thepage" },
  { label: "Chapter", value: "\\leftmark" },
  { label: "Section", value: "\\rightmark" },
  { label: "Today", value: "\\today" },
  { label: "Author", value: "\\@author" },
  { label: "Title", value: "\\@title" },
];

const FANCYHDR_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  request: FancyhdrBuilderRequest;
}> = [
  {
    id: "book-standard",
    label: "Book standard",
    description: "Two-sided chapter and section marks with outer page numbers.",
    request: {
      ...DEFAULT_FANCYHDR_REQUEST,
      documentType: "twoside",
      headerOddLeft: "\\rightmark",
      headerOddRight: "\\thepage",
      headerEvenLeft: "\\thepage",
      headerEvenRight: "\\leftmark",
      footerOddCenter: "",
      footerEvenCenter: "",
      headRuleWidth: 0.4,
      footRuleWidth: 0,
    },
  },
  {
    id: "thesis-style",
    label: "Thesis style",
    description:
      "Two-sided layout with chapter and section marks, centered date, and a 0.2 pt footer rule.",
    request: {
      ...DEFAULT_FANCYHDR_REQUEST,
      documentType: "twoside",
      headerOddLeft: "\\rightmark",
      headerOddRight: "\\thepage",
      headerEvenLeft: "\\thepage",
      headerEvenRight: "\\leftmark",
      footerOddCenter: "\\today",
      footerEvenCenter: "\\today",
      headRuleWidth: 0.4,
      footRuleWidth: 0.2,
    },
  },
  {
    id: "article-simple",
    label: "Article simple",
    description: "One-sided header with centered page number in the footer.",
    request: {
      ...DEFAULT_FANCYHDR_REQUEST,
      documentType: "oneside",
      headerOddLeft: "\\leftmark",
      headerOddRight: "\\thepage",
      footerOddCenter: "\\thepage",
      headerEvenLeft: "",
      headerEvenRight: "",
      footerEvenCenter: "",
      headRuleWidth: 0.4,
      footRuleWidth: 0,
    },
  },
  {
    id: "report-format",
    label: "Report format",
    description: "Title and date header with page number in the footer.",
    request: {
      ...DEFAULT_FANCYHDR_REQUEST,
      documentType: "oneside",
      headerOddLeft: "\\@title",
      headerOddRight: "\\today",
      footerOddCenter: "\\thepage",
      headerEvenLeft: "",
      headerEvenRight: "",
      footerEvenCenter: "",
      headRuleWidth: 0.4,
      footRuleWidth: 0.4,
    },
  },
];

const DEFAULT_ENUMITEM_REQUEST: EnumitemBuilderRequest = {
  enabled: true,
  inline: false,
  globalSpacing: "default",
  itemizeLabel: "default",
  enumerateLabel: "default",
  customLists: [],
};

const DEFAULT_ENUMITEM_DRAFT = {
  name: "",
  baseType: "enumerate",
  inline: false,
  label: "\\arabic*.",
  spacing: "default",
  wide: false,
  leftMarginStar: false,
  bold: false,
  italic: false,
  align: "default",
  resume: false,
  start: null as number | null,
};

const ENUMITEM_ITEMIZE_LABELS = [
  { value: "default", label: "Default" },
  { value: "bullet", label: "Bullet" },
  { value: "dash", label: "Dash" },
  { value: "asterisk", label: "Asterisk" },
  { value: "arrow", label: "Arrow" },
];

const ENUMITEM_ENUMERATE_LABELS = [
  { value: "default", label: "Default" },
  { value: "arabic_paren", label: "1)" },
  { value: "arabic_wrapped", label: "(1)" },
  { value: "alph", label: "a)" },
  { value: "alph_wrapped", label: "(a)" },
  { value: "roman", label: "i)" },
  { value: "Roman", label: "I." },
];

const ENUMITEM_SPACING_OPTIONS = [
  { value: "default", label: "Default" },
  { value: "nosep", label: "Compact" },
  { value: "noitemsep", label: "No item spacing" },
  { value: "half", label: "Half item spacing" },
];

const ENUMITEM_CUSTOM_ENUM_LABELS = [
  { value: "\\arabic*.", label: "1." },
  { value: "(\\arabic*)", label: "(1)" },
  { value: "\\alph*)", label: "a)" },
  { value: "(\\alph*)", label: "(a)" },
  { value: "\\Roman*.", label: "I." },
  { value: "\\roman*.", label: "i." },
];

const ENUMITEM_CUSTOM_ITEMIZE_LABELS = [
  { value: "\\bullet", label: "•" },
  { value: "\\textendash", label: "–" },
  { value: "\\textasteriskcentered", label: "*" },
  { value: "\\Rightarrow", label: "⇒" },
];

const DEFAULT_XCOLOR_REQUEST: XcolorBuilderRequest = {
  enabled: true,
  packageOptions: ["table", "dvipsnames"],
  colors: [
    { name: "datatexPrimary", model: "HTML", value: "228BE6" },
    { name: "datatexAccent", model: "HTML", value: "7950F2" },
    { name: "datatexSuccess", model: "HTML", value: "40C057" },
    { name: "datatexWarning", model: "HTML", value: "FAB005" },
  ],
  aliases: [],
};

const XCOLOR_COLOR_MODELS = [
  { value: "HTML", label: "HTML (Hex)" },
  { value: "rgb", label: "rgb (0-1)" },
  { value: "RGB", label: "RGB (0-255)" },
  { value: "cmy", label: "cmy (0-1)" },
  { value: "cmyk", label: "cmyk (0-1)" },
  { value: "hsb", label: "hsb (0-1)" },
  { value: "HSB", label: "HSB (0-255)" },
  { value: "gray", label: "gray (0-1)" },
  { value: "Gray", label: "Gray (0-15)" },
];

const MINTED_STYLE_OPTIONS = [
  "friendly",
  "default",
  "colorful",
  "monokai",
  "manni",
  "material",
  "borland",
  "emacs",
  "vs",
  "xcode",
].map((style) => ({ value: style, label: style }));

const CODE_SNIPPET_SAMPLE = [
  "def solve(x):",
  "    return x ** 2 + 1",
].join("\n");

const codeLanguageOptionsCache = new Map<
  string,
  Array<{ value: string; label: string }>
>();

const codeLanguageOptions = (engine: string) => {
  const cached = codeLanguageOptionsCache.get(engine);
  if (cached) return cached;
  const computed = LANGUAGES_DB.filter((language) =>
    engine === "listings" ? Boolean(language.listings) : true,
  ).map((language) => ({
    value: language.value,
    label:
      engine === "listings" && language.listings
        ? `${language.label} · ${language.listings}`
        : `${language.label} · ${language.minted}`,
  }));
  codeLanguageOptionsCache.set(engine, computed);
  return computed;
};

const ensureSupportedCodeLanguage = (engine: string, languageValue: string) => {
  const options = codeLanguageOptions(engine);
  return options.some((option) => option.value === languageValue)
    ? languageValue
    : options[0]?.value || "python";
};

const DEFAULT_HOST_LATEX_ENGINE_PATHS: LatexEnginePaths = {
  lualatex: "lualatex",
  pdflatex: "pdflatex",
  xelatex: "xelatex",
};

const StudioChanges = React.lazy(() => import("./StudioChanges").then(m => ({ default: m.StudioChanges })));

const NATIVE_BUILDER_IDS = new Set([
  "geometry",
  "code-highlighting",
  "xcolor",
  "fancyhdr",
  "enumitem",
  "graphicx",
  "tables",
  "math",
  "siunitx",
]);

/**
 * Returns `true` once `ref`'s element enters the viewport margin, or right away
 * when IntersectionObserver is unavailable. That delays lazy renderers such as
 * the KaTeX preview chunk until the panel is reachable.
 */
function useNearViewportOnce(
  ref: React.RefObject<HTMLElement | null>,
  rootMargin = "200px",
): boolean {
  const [reached, setReached] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (reached) return;
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setReached(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setReached(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [reached, ref, rootMargin]);
  return reached;
}

/** Debounce edits within a file, never pair a new path with the previous source. */
function useDebouncedFileContent(
  path: string | undefined,
  content: string | undefined,
  delayMs: number,
) {
  const [snapshot, setSnapshot] = useState({ path, content });
  useEffect(() => {
    if (path !== snapshot.path) {
      setSnapshot({ path, content });
      return;
    }
    if (content === snapshot.content) return;
    const timer = window.setTimeout(() => setSnapshot({ path, content }), delayMs);
    return () => window.clearTimeout(timer);
  }, [path, content, delayMs, snapshot]);
  return path === snapshot.path ? snapshot.content : content;
}

// One draft per native builder, owned by the current workspace/document.
// Retain committed field values, not the DOM, timers or pending requests.
type BuilderDraft = StudioDraft;
const StudioContext = React.createContext<StudioDocument | null>(null);

const BuilderDraftContext = React.createContext<BuilderDraft | null>(null);

function useDraftState<T>(field: string, initial: T) {
  const draft = React.useContext(BuilderDraftContext);
  const refresh = React.useContext(StudioContext)?.refresh;
  const [value, setValue] = useState<T>(() =>
    draft?.fields.has(field) ? (draft.fields.get(field) as T) : initial,
  );
  useLayoutEffect(() => {
    draft?.fields.set(field, value);
  }, [draft, field, value]);
  const change = useCallback((next: React.SetStateAction<T>) => {
    if (refresh && draft && field === "request") {
      draft.included = true;
      refresh();
    }
    setValue(next);
  }, [draft, field, refresh]);
  return [value, change, setValue] as const;
}

function useStagedSnippet(code: string) {
  const draft = React.useContext(BuilderDraftContext);
  const refresh = React.useContext(StudioContext)?.refresh;
  useLayoutEffect(() => {
    if (!draft?.included || draft.snippet === undefined || !code || draft.snippet === code) return;
    draft.snippet = code;
    refresh?.();
  }, [code, draft, refresh]);
}

/**
 * Reuse a completed preview only for the exact restored request. If Graphics
 * interrupted a pending edit, generate it immediately rather than showing the
 * previous output. Subsequent edits are debounced by 90 ms.
 */
function useDebouncedGenerate<TRequest, TOutput>(
  generator: (request: TRequest) => Promise<TOutput>,
  request: TRequest,
  errorLabel: string,
) {
  const draft = React.useContext(BuilderDraftContext);
  const refresh = React.useContext(StudioContext)?.refresh;
  const [output, setOutput] = useState<TOutput | null>(() =>
    draft?.generated && draft.generated.request === request
      ? (draft.generated.output as TOutput)
      : null,
  );
  const [loading, setLoading] = useState(output === null);
  const [error, setError] = useState<string | null>(null);
  const hasTriggeredRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!hasTriggeredRef.current && draft?.generated?.request === request) {
      hasTriggeredRef.current = true;
      return;
    }
    let mounted = true;
    const seq = ++requestSeqRef.current;

    const build = async () => {
      if (hasTriggeredRef.current) {
        setLoading(true);
      }
      hasTriggeredRef.current = true;
      setError(null);
      try {
        const generated = await generator(request);
        if (mounted && requestSeqRef.current === seq) {
          if (draft) {
            draft.generated = { request, output: generated };
            draft.error = undefined;
          }
          refresh?.();
          setOutput(generated);
        }
      } catch (caught) {
        if (!mounted || requestSeqRef.current !== seq) return;
        console.error(errorLabel, caught);
        if (draft) draft.error = String(caught);
        refresh?.();
        setError(String(caught));
      } finally {
        if (mounted && requestSeqRef.current === seq) {
          setLoading(false);
        }
      }
    };

    if (!hasTriggeredRef.current) {
      void build();
      return () => {
        mounted = false;
      };
    }

    const timeoutId = window.setTimeout(() => void build(), 90);
    return () => {
      mounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [draft, generator, request, errorLabel, refresh]);

  return { output, loading, error };
}

type ActiveBuilderSubscription = {
  getActiveId: () => string | null;
  subscribe: (listener: () => void) => () => void;
};

const ActiveBuilderSubscriptionContext =
  React.createContext<ActiveBuilderSubscription>({
    getActiveId: () => null,
    subscribe: () => () => {},
  });

// Retain the builder's hooks (including pending edits and validation), but
// release its controls and previews once it leaves the recent pair.
const BuilderVisibility = React.createContext<"active" | "hidden" | "released">(
  "active",
);

function BuilderForm(props: React.HTMLAttributes<HTMLDivElement>) {
  const visibility = React.useContext(BuilderVisibility);
  if (visibility === "released") return null;
  return (
    <div data-builder-form={visibility} hidden={visibility === "hidden"}>
      <Paper withBorder p="md" radius="md" {...props} />
    </div>
  );
}

const BuilderSlot = React.memo(
  ({
    active,
    retain,
    draft,
    children,
  }: {
    active: boolean;
    retain: boolean;
    draft: BuilderDraft;
    children: React.ReactNode;
  }) => {
    const [visited, setVisited] = useState(active || Boolean(draft.included));
    useEffect(() => {
      if (active) setVisited(true);
    }, [active]);
    if (!active && !visited) return null;
    return (
      <BuilderDraftContext.Provider value={draft}>
        <BuilderVisibility.Provider
          value={active ? "active" : retain ? "hidden" : "released"}
        >
          {children}
        </BuilderVisibility.Provider>
      </BuilderDraftContext.Provider>
    );
  },
  (prev, next) => !prev.active && !next.active && prev.retain === next.retain,
);

/**
 * Triggers document import only when this builder is active and the document
 * key, combining path and content, has changed since the last completed import.
 */
function useActiveDocumentImport(
  builderId: string,
  activeFilePath: string | undefined,
  activeFileContent: string | undefined,
  runImport: (isStillCurrent: () => boolean) => Promise<unknown> | void,
) {
  const { getActiveId, subscribe } = React.useContext(
    ActiveBuilderSubscriptionContext,
  );
  const draft = React.useContext(BuilderDraftContext);
  const runImportRef = useRef(runImport);
  runImportRef.current = runImport;

  useEffect(() => {
    if (draft && draft.importedSource === activeFileContent) return;
    if (draft) draft.importedSource = undefined;
    if (!activeFilePath || !activeFileContent) return;
    // Each path/content pair gets its own effect, including its retry state.
    let mounted = true;
    let status: "idle" | "pending" | "done" = "idle";
    const isStillCurrent = () => mounted && !draft?.included && getActiveId() === builderId;
    const tryImport = async () => {
      if (status !== "idle" || !isStillCurrent()) return;
      status = "pending";
      try {
        await runImportRef.current(isStillCurrent);
        status = isStillCurrent() ? "done" : "idle";
        if (draft && status === "done") draft.importedSource = activeFileContent;
      } catch {
        // The builder reports its error. Leave this source eligible for retry.
        status = "idle";
      }
    };
    void tryImport();
    const unsubscribe = subscribe(tryImport);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [activeFileContent, activeFilePath, builderId, draft, getActiveId, subscribe]);
}

export const PackageStudioWorkspace: React.FC<
  PackageStudioWorkspaceProps & { builders: BuilderDescriptor[] }
> = ({
  studioHost,
  builders,
  activeBuilderId,
  onSelectBuilder,
  onBackToEditor,
  onInsertCode,
  onFixDiagnostic,
  onApplyBuilderConfiguration,
  onRevealSourceLine,
  onReviewEditPlan,
  pendingEditReview,
  onApplyPendingEditPlan,
  onDismissPendingEditPlan,
  onSaveHostDocument,
  onChooseHostSaveAsTarget,
  onSaveAsHostDocument,
  onExportHostSvg,
  onRegisterGraphicsSaveRequest,
  onRegisterGraphicsSaveAsRequest,
  activeFilePath,
  activeFileContent,
  activeFileFocus,
  hostTheme = "dark",
  hostPalette,
  hostLanguage,
  hostLatexCompiler = "pdflatex",
  hostLatexEnginePaths = DEFAULT_HOST_LATEX_ENGINE_PATHS,
  hostDvisvgmPath = "dvisvgm",
  onOpenHostSettings,
}) => {
  const { t } = useTranslation();
  const document = useStudioDocument(studioHost, activeFilePath, activeFileContent, NATIVE_BUILDER_IDS);
  const integrated = Boolean(studioHost && activeFilePath && activeFileContent !== undefined);
  const packageSource = integrated ? document.context?.preamble : activeFileContent;
  const [showCode, revealCode] = React.useReducer(n => n + 1, 0);
  const formScroll = useRef<HTMLDivElement>(null);
  // Wait 400 ms after the last keystroke before running backend graphics
  // hashing, discovery, and preparation.
  const debouncedFileContent = useDebouncedFileContent(
    activeFilePath,
    activeFileContent,
    400,
  );
  const [discoveryResult, setGraphicsDiscovery] =
    useState<GraphicsTikzpictureDiscovery | null>(null);
  const [graphicsBaseline, setGraphicsBaseline] = useState<{
    documentId: string;
    source: string;
    sha256: string;
  } | null>(null);
  // A cached adapter can mount synchronously. Never bind a prepared target
  // to a different file or a newer revision during the discovery debounce.
  const graphicsBaselineSha256 =
    graphicsBaseline &&
    graphicsBaseline.documentId === activeFilePath &&
    graphicsBaseline.source === activeFileContent
      ? graphicsBaseline.sha256
      : null;
  const graphicsDiscovery = graphicsBaselineSha256 ? discoveryResult : null;
  const [graphicsSessionMode, setGraphicsSessionMode] =
    useState<GraphicsStudioSessionMode | null>(null);
  const [conflict, setConflict] = useState<GraphicsDraft>();
  const [graphicsTargetLoading, setGraphicsTargetLoading] = useState(false);
  const [graphicsTargetError, setGraphicsTargetError] = useState<string | null>(
    null,
  );
  const [confirmGraphicsTargetChange, setConfirmGraphicsTargetChange] =
    useState(false);
  const [newDrawingSetupOpen, setNewDrawingSetupOpen] = useState(false);
  const [newDrawingSettingsOpen, setNewDrawingSettingsOpen] = useState(false);
  const [newDrawingInsertionTarget, setNewDrawingInsertionTarget] =
    useState<GraphicsDrawingInsertionTarget>({
      kind: "beforeEndDocument",
    });
  const [newDrawingWrapperKind, setNewDrawingWrapperKind] = useState<
    "inline" | "figure"
  >("inline");
  const [newDrawingFigurePlacement, setNewDrawingFigurePlacement] =
    useState("htbp");
  const [newDrawingFigureCentering, setNewDrawingFigureCentering] =
    useState(true);
  const [newDrawingFigureCaption, setNewDrawingFigureCaption] = useState("");
  const [newDrawingFigureLabel, setNewDrawingFigureLabel] = useState("");
  const graphicsSelectionPreferenceRef =
    useRef<GraphicsSelectionPreference | null>(null);
  const graphicsTargetRequestRef = useRef(0);
  const graphicsNewDrawingOptionsRevisionRef = useRef(0);
  const graphicsNewDrawingTargetRef = useRef(newDrawingInsertionTarget);
  const graphicsNewDrawingWrapperRef = useRef<GraphicsDrawingWrapper>({
    kind: "inline",
  });
  graphicsNewDrawingTargetRef.current = newDrawingInsertionTarget;
  const drawingWrapper = useMemo<GraphicsDrawingWrapper>(() =>
    newDrawingWrapperKind === "figure"
      ? {
          kind: "figure",
          placement: newDrawingFigurePlacement,
          centering: newDrawingFigureCentering,
          caption: newDrawingFigureCaption,
          label: newDrawingFigureLabel,
        }
      : { kind: "inline" },
    [newDrawingWrapperKind, newDrawingFigurePlacement, newDrawingFigureCentering,
      newDrawingFigureCaption, newDrawingFigureLabel]);
  graphicsNewDrawingWrapperRef.current = drawingWrapper;
  const stoicheiaHostDocument = useMemo<StoicheiaHostDocument | null>(() => {
    if (
      !activeFilePath ||
      activeFileContent === undefined ||
      !graphicsSessionMode
    ) {
      return null;
    }

    // A discarded target must never reuse the previous live bridge session.
    const stoicheiaWorkspaceSessionId = nextStoicheiaWorkspaceSessionId();
    const saved = document.session.graphics;
    const draft = saved?.mode === graphicsSessionMode ? saved.draft : {};
    if (graphicsSessionMode.kind === "tikzpicture") {
      const target = graphicsSessionMode.focus.target;
      return {
        sessionId: `${stoicheiaWorkspaceSessionId}:tikzpicture:${target.ordinal}:${graphicsSessionMode.focus.baselineSha256}`,
        id: activeFilePath,
        path: activeFilePath,
        source: activeFileContent,
        draft,
        workingSource: graphicsSessionMode.focus.workingSource,
        target: { kind: "tikzpicture", ordinal: target.ordinal },
      };
    }

    if (graphicsSessionMode.kind === "newDrawing") {
      return {
        sessionId: `${stoicheiaWorkspaceSessionId}:${graphicsSessionMode.draftId}:${graphicsBaselineSha256}:${graphicsSessionMode.template.sourceSha256}`,
        id: activeFilePath,
        path: activeFilePath,
        source: activeFileContent,
        draft,
        workingSource: graphicsSessionMode.template.source,
        target: { kind: "newDrawing" },
      };
    }

    return {
      sessionId: `${stoicheiaWorkspaceSessionId}:full:${graphicsSessionMode.baselineSha256}`,
      id: activeFilePath,
      path: activeFilePath,
      source: activeFileContent,
      draft,
      target: { kind: "fullDocument" },
    };
  }, [
    activeFileContent,
    activeFilePath,
    graphicsBaselineSha256,
    graphicsSessionMode,
    document.session,
  ]);
  const [analyzedDocument, setAnalyzedDocument] = useState<{
    source: string;
    result: LatexPackageAnalysis;
  } | null>(null);
  const analysis =
    activeFilePath && analyzedDocument && analyzedDocument.source === packageSource
      ? analyzedDocument.result
      : null;
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [pendingGraphicsApply, setPendingGraphicsApply] =
    useState<PendingGraphicsApply | null>(null);
  const [graphicsCodeOpen, setGraphicsCodeOpen] = useState(false);
  const [drawingFocus, setDrawingFocus] = useState<PackageStudioSourceFocus>();
  const [snapshot, setSnapshot] = useState<GraphicsSnapshot>();
  const [liveDrawing, setLiveDrawing] = useState<{ key: object; result?: GraphicsPreview; error?: string }>();
  const [graphicsPlanLoading, setGraphicsPlanLoading] = useState(false);
  const [graphicsHostSaveLoading, setGraphicsHostSaveLoading] =
    useState(false);
  const [graphicsHostSaveAsPickerLoading, setGraphicsHostSaveAsPickerLoading] =
    useState(false);
  const [graphicsHostSvgExportLoading, setGraphicsHostSvgExportLoading] =
    useState(false);
  const [graphicsPlanError, setGraphicsPlanError] = useState<string | null>(
    null,
  );
  const graphicsHostDocumentRef = useRef(stoicheiaHostDocument);
  const graphicsBuilderIdRef = useRef<string | null>(null);
  const graphicsPlanInFlightRef = useRef(false);
  const queuedGraphicsActionRef =
    useRef<GraphicsDocumentActionRequest | null>(null);
  const graphicsActionRunnerRef =
    useRef<((request: GraphicsDocumentActionRequest) => void) | null>(null);
  const pendingGraphicsApplyRef = useRef<PendingGraphicsApply | null>(null);
  const graphicsHostSaveInFlightRef = useRef(0);
  const graphicsHostSaveAsPickerInFlightRef = useRef(false);
  const graphicsHostSvgExportInFlightRef = useRef(false);
  const workspaceMountedRef = useRef(true);

  graphicsHostDocumentRef.current = stoicheiaHostDocument;
  pendingGraphicsApplyRef.current = pendingGraphicsApply;

  useEffect(() => {
    if (!activeBuilderId && builders[0]) {
      onSelectBuilder(builders[0].id);
    }
  }, [activeBuilderId, builders, onSelectBuilder]);

  useEffect(() => {
    let mounted = true;
    const source = packageSource || "";

    if (!activeFilePath || !source.trim()) {
      setAnalyzedDocument(null);
      setAnalysisError(null);
      setAnalysisLoading(false);
      return;
    }

    // Only reuse a completed analysis. Superseded or failed requests are retryable.
    if (analysis) {
      setAnalysisError(null);
      setAnalysisLoading(false);
      return;
    }

    // Wait until typing pauses before analyzing packages.
    const timer = window.setTimeout(() => {
      const analyze = async () => {
        setAnalysisLoading(true);
        setAnalysisError(null);
        try {
          const result = await analyzeLatexPackages(source, Date.now());
          if (!mounted) return;
          setAnalyzedDocument({ source, result });
        } catch (caught) {
          if (!mounted) return;
          console.error("Failed to analyze active document packages:", caught);
          setAnalysisError(String(caught));
        } finally {
          if (mounted) setAnalysisLoading(false);
        }
      };

      void analyze();
    }, 400);

    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [packageSource, activeFilePath, analysis]);

  const activeBuilder = useMemo(
    () =>
      builders.find((builder) => builder.id === activeBuilderId) ??
      builders[0] ??
      null,
    [activeBuilderId, builders],
  );
  // Computed here so memoized `CompactBuilderContext` keeps identity-stable
  // props during typing; it needs only the boolean, not the source.
  const activeBuilderHasGeneratedBlock = useMemo(
    () => hasGeneratedBlock(activeBuilder?.id, packageSource),
    [activeBuilder?.id, packageSource],
  );
  graphicsBuilderIdRef.current = activeBuilder?.id ?? null;

  const activeBuilderIdRef = useRef<string | null>(activeBuilder?.id ?? null);
  activeBuilderIdRef.current = activeBuilder?.id ?? null;
  const activeBuilderSubscribersRef = useRef<Set<() => void>>(new Set());
  const activeBuilderSubscription = useMemo<ActiveBuilderSubscription>(
    () => ({
      getActiveId: () => activeBuilderIdRef.current,
      subscribe: (listener) => {
        activeBuilderSubscribersRef.current.add(listener);
        return () => {
          activeBuilderSubscribersRef.current.delete(listener);
        };
      },
    }),
    [],
  );
  useEffect(() => {
    for (const listener of activeBuilderSubscribersRef.current) {
      listener();
    }
  }, [activeBuilder?.id]);

  const { drafts } = document.session;
  const setupSource = integrated ? packageSource : debouncedFileContent;
  const stageSnippet = (code: string) => {
    if (!activeBuilder || !integrated) return onInsertCode(code);
    const id = activeBuilder.id;
    document.include(id, true, id === "code-highlighting" || id === "xcolor" ? code : undefined);
    revealCode();
  };
  const stageMathReplacement = (plan: PackageEditPlan, source: string, path: string) => {
    if (!integrated) return onReviewEditPlan?.(plan, source, path) ?? false;
    if (path !== activeFilePath || activeFileContent !== source || !plan.edits[0]) return false;
    const { start, end } = plan.edits[0].range;
    document.session.focus = {
      documentId: path, source, cursorByte: end.byte, selectionStartByte: start.byte, selectionEndByte: end.byte,
    };
    document.include("math", true);
    revealCode();
    return true;
  };
  useLayoutEffect(() => {
    const node = formScroll.current;
    const draft = activeBuilder && drafts[activeBuilder.id];
    if (!node || !draft) return;
    node.scrollTop = draft.scroll ?? 0;
    const save = () => { draft.scroll = node.scrollTop; };
    node.addEventListener("scroll", save);
    return () => node.removeEventListener("scroll", save);
  }, [activeBuilder, drafts]);
  // Keep the previous form for direct round trips (notably a 1,000-cell
  // table). Preset panels own asynchronous save/delete and snippet state,
  // so keep those two forms mounted after their first visit.
  const [recent, setRecent] = useState<{
    current?: string;
    previous?: string;
  }>({ current: activeBuilder?.id });
  if (recent.current !== activeBuilder?.id) {
    setRecent({ current: activeBuilder?.id, previous: recent.current });
  }
  const slotProps = (id: string) => ({
    active: activeBuilder?.id === id,
    retain: id === recent.previous || id === "geometry" || id === "code-highlighting",
    draft: drafts[id],
  });

  const placementFocus = graphicsSessionMode?.kind === "newDrawing" &&
    drawingFocus && drawingFocus.documentId === activeFilePath && drawingFocus.source === activeFileContent
    ? drawingFocus : undefined;
  const exactGraphicsEditorFocus = placementFocus ?? (
    activeFileFocus && activeFileFocus.documentId === activeFilePath && activeFileFocus.source === activeFileContent
      ? activeFileFocus : null);
  const graphicsInsertionChoices = useMemo(() => {
    const choices: Array<{ value: string; label: string }> = [];
    if (exactGraphicsEditorFocus) {
      const selectionStart = Math.min(
        exactGraphicsEditorFocus.selectionStartByte,
        exactGraphicsEditorFocus.selectionEndByte,
      );
      const selectionEnd = Math.max(
        exactGraphicsEditorFocus.selectionStartByte,
        exactGraphicsEditorFocus.selectionEndByte,
      );
      if (selectionEnd > selectionStart) {
        choices.push({
          value: "selection",
          label: placementFocus ? t("packageStudio.live.previewSelection", { defaultValue: "Replace preview selection" }) : "Replace captured body selection",
        });
      }

      const cursorInsideDrawing = graphicsDiscovery?.targets.some(
        (target) =>
          target.baselineRange.start.byte <=
            exactGraphicsEditorFocus.cursorByte &&
          exactGraphicsEditorFocus.cursorByte <
            target.baselineRange.end.byte,
      );
      if (!cursorInsideDrawing || placementFocus) {
        choices.push({
          value: "cursor",
          label: placementFocus ? t("packageStudio.live.previewCursor", { defaultValue: "At preview cursor" }) : "At captured body cursor",
        });
      }
    }
    choices.push({
      value: "beforeEndDocument",
      label: document.context && !document.context.bounds ? "End of fragment" : "Before \\\\end{document}",
    });
    return choices;
  }, [exactGraphicsEditorFocus, placementFocus, graphicsDiscovery?.targets, document.context, t]);

  // The bridge fills this draft's canvas on unmount, before another tab
  // can bind its own source. Never retain pending reviews or callbacks.
  useLayoutEffect(() => {
    if (activeBuilder?.id !== "graphics-studio" || !graphicsBaselineSha256 ||
        !graphicsSessionMode || !stoicheiaHostDocument?.draft) return;
    const pictureHash = graphicsSessionMode.kind === "tikzpicture"
      ? graphicsSessionMode.focus.target.sourceSha256 : undefined;
    document.session.graphics = {
      baseline: stoicheiaHostDocument.source, mode: graphicsSessionMode,
      uniquePicture: !!pictureHash && graphicsDiscovery?.targets.filter(t => t.sourceSha256 === pictureHash).length === 1,
      draft: stoicheiaHostDocument.draft, preview: graphicsCodeOpen,
      target: newDrawingInsertionTarget, wrapper: drawingWrapper,
      focus: graphicsSessionMode.kind === "newDrawing" ? exactGraphicsEditorFocus ?? undefined : undefined,
    };
  }, [activeBuilder?.id, graphicsBaselineSha256, graphicsDiscovery, graphicsSessionMode, stoicheiaHostDocument,
    document.session, graphicsCodeOpen, newDrawingInsertionTarget, drawingWrapper, exactGraphicsEditorFocus]);

  const restoreGraphicsOptions = useCallback((saved?: GraphicsDraft) => {
    const figure = saved?.wrapper.kind === "figure" ? saved.wrapper : undefined;
    setNewDrawingWrapperKind(figure ? "figure" : "inline");
    setNewDrawingFigureCaption(figure?.caption ?? "");
    setNewDrawingFigureLabel(figure?.label ?? "");
    setNewDrawingFigurePlacement(figure?.placement ?? "htbp");
    setNewDrawingFigureCentering(figure?.centering ?? true);
    setNewDrawingInsertionTarget(saved?.target ?? { kind: "beforeEndDocument" });
    setDrawingFocus(saved?.focus);
    setGraphicsCodeOpen(saved?.preview ?? false);
  }, []);

  useEffect(() => {
    if (activeBuilder?.id !== "graphics-studio") {
      setGraphicsSessionMode(null);
      setGraphicsBaseline(null);
      return;
    }

    const documentId = activeFilePath;
    const source = debouncedFileContent;
    const requestId = ++graphicsTargetRequestRef.current;
    queuedGraphicsActionRef.current = null;
    if (pendingGraphicsApplyRef.current) {
      onDismissPendingEditPlan?.();
      pendingGraphicsApplyRef.current = null;
      setPendingGraphicsApply(null);
    }
    setGraphicsPlanError(null);
    setGraphicsHostSaveLoading(false);
    setGraphicsHostSaveAsPickerLoading(false);
    setGraphicsHostSvgExportLoading(false);
    setGraphicsDiscovery(null);
    setGraphicsBaseline(null);
    setGraphicsSessionMode(null);
    setConflict(undefined);
    setGraphicsTargetError(null);
    setConfirmGraphicsTargetChange(false);
    setNewDrawingSetupOpen(false);
    setNewDrawingSettingsOpen(false);

    if (!documentId || source === undefined || source !== activeFileContent) {
      setGraphicsTargetLoading(false);
      return;
    }

    setGraphicsTargetLoading(true);

    const discoverAndPrepare = async () => {
      try {
        const baselineSha256 = await calculateSourceSha256(source);
        if (graphicsTargetRequestRef.current !== requestId) return;
        setGraphicsBaseline({ documentId, source, sha256: baselineSha256 });
        const saved = document.session.graphics;
        const exact = saved?.baseline === source ? saved : undefined;
        restoreGraphicsOptions(exact);
        if (saved && !exact) {
          graphicsSelectionPreferenceRef.current = null;
          const canvas = saved.draft.canvas;
          const initial = saved.mode.kind === "tikzpicture" ? saved.mode.focus.workingSource : saved.baseline;
          if (saved.mode.kind === "newDrawing" || (canvas &&
            (canvas.source !== initial || canvas.sourceRedoStack.length || canvas.sourceHistory.length))) {
            setConflict(saved);
          } else {
            delete document.session.graphics;
          }
        }
        const discovery = await discoverGraphicsTikzpictures({
          schemaVersion: 1,
          revision: Date.now(),
          documentId,
          targetFilePath: documentId,
          baselineSource: source,
          replacementSource: source,
          baselineSha256,
        });
        if (graphicsTargetRequestRef.current !== requestId) return;
        setGraphicsDiscovery(discovery);

        if (exact) {
          setGraphicsSessionMode(exact.mode);
          return;
        }
        if (document.session.graphics) return;
        const preference = graphicsSelectionPreferenceRef.current;
        if (
          preference?.path === documentId &&
          preference.kind === "fullDocument"
        ) {
          setGraphicsSessionMode({
            kind: "fullDocument",
            baselineSha256: discovery.baselineSha256,
          });
          return;
        }
        if (
          preference?.path === documentId &&
          preference.kind === "newDrawing"
        ) {
          const template = await prepareGraphicsNewDrawing({
            schemaVersion: 1,
            revision: Date.now(),
          });
          if (graphicsTargetRequestRef.current !== requestId) return;
          setGraphicsSessionMode({
            kind: "newDrawing",
            draftId: nextStoicheiaNewDrawingId(),
            template,
          });
          return;
        }

        const preferredTarget =
          preference?.path === documentId &&
          preference.kind === "tikzpicture"
            ? discovery.targets.find(
                (target) => target.ordinal === preference.ordinal,
              ) ?? null
            : null;
        const focusedTarget = selectGraphicsTikzpictureFromFocus(
          discovery.targets,
          activeFileFocus,
          documentId,
          source,
        );
        const target =
          preferredTarget ??
          focusedTarget ??
          (discovery.targets.length === 1 ? discovery.targets[0] : null);
        if (!target) return;

        const focus = await prepareGraphicsTikzpicture({
          schemaVersion: 1,
          revision: Date.now(),
          documentId,
          targetFilePath: documentId,
          baselineSource: source,
          baselineSha256: discovery.baselineSha256,
          target: { kind: "ordinal", ordinal: target.ordinal },
        });
        if (graphicsTargetRequestRef.current !== requestId) return;
        graphicsSelectionPreferenceRef.current = {
          path: documentId,
          kind: "tikzpicture",
          ordinal: focus.target.ordinal,
        };
        setGraphicsSessionMode({ kind: "tikzpicture", focus });
      } catch (caught) {
        if (graphicsTargetRequestRef.current === requestId) {
          setGraphicsTargetError(String(caught));
        }
      } finally {
        if (graphicsTargetRequestRef.current === requestId) {
          setGraphicsTargetLoading(false);
        }
      }
    };

    void discoverAndPrepare();
    return () => {
      // Invalidate manual target preparations started after discovery as well.
      graphicsTargetRequestRef.current += 1;
    };
  }, [
    activeBuilder?.id,
    debouncedFileContent,
    activeFileContent,
    activeFileFocus,
    activeFilePath,
    document.session,
    restoreGraphicsOptions,
    onDismissPendingEditPlan,
  ]);

  const handleSelectGraphicsTarget = useCallback(
    async (target: GraphicsTikzpictureTargetDescriptor, saved?: GraphicsDraft) => {
      if (
        !activeFilePath ||
        activeFileContent === undefined ||
        !graphicsDiscovery
      ) {
        return;
      }

      const requestId = ++graphicsTargetRequestRef.current;
      queuedGraphicsActionRef.current = null;
      setGraphicsTargetLoading(true);
      setGraphicsTargetError(null);
      setConfirmGraphicsTargetChange(false);
      try {
        const focus = await prepareGraphicsTikzpicture({
          schemaVersion: 1,
          revision: Date.now(),
          documentId: activeFilePath,
          targetFilePath: activeFilePath,
          baselineSource: activeFileContent,
          baselineSha256: graphicsDiscovery.baselineSha256,
          target: { kind: "ordinal", ordinal: target.ordinal },
        });
        if (graphicsTargetRequestRef.current !== requestId) return;
        const mode = { kind: "tikzpicture", focus } as const;
        if (saved) {
          const canvas = await recoverGraphicsPicture(saved, focus);
          if (graphicsTargetRequestRef.current !== requestId || saved !== document.session.graphics) return;
          document.session.graphics = { ...saved, baseline: activeFileContent, mode, draft: { canvas } };
          setGraphicsCodeOpen(true);
          setConflict(undefined);
        }
        graphicsSelectionPreferenceRef.current = {
          path: activeFilePath,
          kind: "tikzpicture",
          ordinal: focus.target.ordinal,
        };
        setGraphicsSessionMode(mode);
      } catch (caught) {
        if (graphicsTargetRequestRef.current === requestId) {
          setGraphicsTargetError(String(caught));
        }
      } finally {
        if (graphicsTargetRequestRef.current === requestId) {
          setGraphicsTargetLoading(false);
        }
      }
    },
    [activeFileContent, activeFilePath, graphicsDiscovery, document.session],
  );

  const handleSelectFullGraphicsDocument = useCallback(() => {
    const baselineSha256 =
      graphicsDiscovery?.baselineSha256 ?? graphicsBaselineSha256;
    if (!activeFilePath || !baselineSha256) return;
    graphicsTargetRequestRef.current += 1;
    queuedGraphicsActionRef.current = null;
    graphicsSelectionPreferenceRef.current = {
      path: activeFilePath,
      kind: "fullDocument",
    };
    setGraphicsTargetError(null);
    setConfirmGraphicsTargetChange(false);
    setGraphicsTargetLoading(false);
    setGraphicsSessionMode({
      kind: "fullDocument",
      baselineSha256,
    });
  }, [
    activeFilePath,
    graphicsBaselineSha256,
    graphicsDiscovery,
  ]);

  const invalidateNewDrawingReview = useCallback(() => {
    graphicsNewDrawingOptionsRevisionRef.current += 1;
    queuedGraphicsActionRef.current = null;
    if (pendingGraphicsApply?.payload.target.kind === "newDrawing") {
      onDismissPendingEditPlan?.();
      pendingGraphicsApplyRef.current = null;
      setPendingGraphicsApply(null);
      setGraphicsPlanError(null);
    }
  }, [onDismissPendingEditPlan, pendingGraphicsApply]);

  const handleOpenNewDrawingSetup = useCallback(() => {
    if (!activeFilePath || activeFileContent === undefined) return;
    setDrawingFocus(undefined);

    const focus = exactGraphicsEditorFocus;
    const selectionStart = focus
      ? Math.min(focus.selectionStartByte, focus.selectionEndByte)
      : 0;
    const selectionEnd = focus
      ? Math.max(focus.selectionStartByte, focus.selectionEndByte)
      : 0;
    if (focus && selectionEnd > selectionStart) {
      setNewDrawingInsertionTarget({
        kind: "selection",
        startByte: selectionStart,
        endByte: selectionEnd,
      });
    } else {
      setNewDrawingInsertionTarget({ kind: "beforeEndDocument" });
    }
    setNewDrawingSetupOpen(true);
    setGraphicsTargetError(null);
  }, [
    activeFileContent,
    activeFilePath,
    exactGraphicsEditorFocus,
  ]);

  const handleNewDrawingInsertionKindChange = useCallback(
    (value: string | null) => {
      if (!value) return;
      const focus = exactGraphicsEditorFocus;
      let target: GraphicsDrawingInsertionTarget;
      if (value === "selection" && focus) {
        target = {
          kind: "selection",
          startByte: Math.min(
            focus.selectionStartByte,
            focus.selectionEndByte,
          ),
          endByte: Math.max(
            focus.selectionStartByte,
            focus.selectionEndByte,
          ),
        };
      } else if (value === "cursor" && focus) {
        target = { kind: "cursor", byte: focus.cursorByte };
      } else {
        target = { kind: "beforeEndDocument" };
      }
      invalidateNewDrawingReview();
      setNewDrawingInsertionTarget(target);
    },
    [exactGraphicsEditorFocus, invalidateNewDrawingReview],
  );

  const handleStartNewDrawing = useCallback(async () => {
    if (
      !activeFilePath ||
      activeFileContent === undefined ||
      !graphicsBaselineSha256
    ) {
      setGraphicsTargetError(
        "Open a LaTeX destination before creating a new drawing.",
      );
      return;
    }

    const requestId = ++graphicsTargetRequestRef.current;
    queuedGraphicsActionRef.current = null;
    setGraphicsTargetLoading(true);
    setGraphicsTargetError(null);
    try {
      const template = await prepareGraphicsNewDrawing({
        schemaVersion: 1,
        revision: Date.now(),
      });
      if (graphicsTargetRequestRef.current !== requestId) return;
      graphicsSelectionPreferenceRef.current = {
        path: activeFilePath,
        kind: "newDrawing",
      };
      setNewDrawingSetupOpen(false);
      setNewDrawingSettingsOpen(false);
      setGraphicsSessionMode({
        kind: "newDrawing",
        draftId: nextStoicheiaNewDrawingId(),
        template,
      });
    } catch (caught) {
      if (graphicsTargetRequestRef.current === requestId) {
        setGraphicsTargetError(String(caught));
      }
    } finally {
      if (graphicsTargetRequestRef.current === requestId) {
        setGraphicsTargetLoading(false);
      }
    }
  }, [
    activeFileContent,
    activeFilePath,
    graphicsBaselineSha256,
  ]);

  const handleConfirmGraphicsTargetChange = useCallback(() => {
    graphicsTargetRequestRef.current += 1;
    queuedGraphicsActionRef.current = null;
    graphicsSelectionPreferenceRef.current = null;
    delete document.session.graphics;
    setConflict(undefined);
    if (pendingGraphicsApply) onDismissPendingEditPlan?.();
    pendingGraphicsApplyRef.current = null;
    setPendingGraphicsApply(null);
    setGraphicsPlanError(null);
    setGraphicsSessionMode(null);
    setNewDrawingSetupOpen(false);
    setNewDrawingSettingsOpen(false);
    setConfirmGraphicsTargetChange(false);
  }, [
    document.session,
    onDismissPendingEditPlan,
    pendingGraphicsApply,
  ]);

  useEffect(() => {
    workspaceMountedRef.current = true;
    return () => {
      workspaceMountedRef.current = false;
      queuedGraphicsActionRef.current = null;
      graphicsActionRunnerRef.current = null;
      pendingGraphicsApplyRef.current = null;
    };
  }, []);

  const saveCommittedGraphicsDocument = useCallback(
    async (
      payload: Readonly<StoicheiaApplyPayload>,
      committedSource: string,
    ) => {
      if (!onSaveHostDocument) {
        setGraphicsPlanError(
          "The DataTeX document save service is not available.",
        );
        return false;
      }
      graphicsHostSaveInFlightRef.current += 1;
      setGraphicsHostSaveLoading(true);
      setGraphicsPlanError(null);
      try {
        const saved = await onSaveHostDocument({
          documentId: payload.documentId,
          targetFilePath: payload.filePath,
          source: committedSource,
        });
        if (
          saved &&
          workspaceMountedRef.current &&
          graphicsPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(null);
        } else if (
          !saved &&
          workspaceMountedRef.current &&
          graphicsPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(
            "DataTeX could not save the reviewed document. The applied changes remain open and unsaved.",
          );
        }
        return saved;
      } catch (caught) {
        if (
          workspaceMountedRef.current &&
          graphicsPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(
            `DataTeX could not save the reviewed document: ${String(caught)}`,
          );
        }
        return false;
      } finally {
        graphicsHostSaveInFlightRef.current = Math.max(
          0,
          graphicsHostSaveInFlightRef.current - 1,
        );
        if (
          graphicsHostSaveInFlightRef.current === 0 &&
          workspaceMountedRef.current
        ) {
          setGraphicsHostSaveLoading(false);
        }
      }
    },
    [onSaveHostDocument],
  );

  const saveAsCommittedGraphicsDocument = useCallback(
    async (
      payload: Readonly<StoicheiaApplyPayload>,
      committedSource: string,
      targetFilePath: string,
      validatePersistedDraft: () => boolean,
    ) => {
      if (!onSaveAsHostDocument) {
        setGraphicsPlanError(
          "The DataTeX Save As service is not available.",
        );
        return false;
      }

      graphicsHostSaveInFlightRef.current += 1;
      setGraphicsHostSaveLoading(true);
      setGraphicsPlanError(null);
      try {
        const result = await onSaveAsHostDocument({
          documentId: payload.documentId,
          sourceFilePath: payload.filePath,
          targetFilePath,
          source: committedSource,
          validate: validatePersistedDraft,
        });
        const saved =
          result.status === "saved" || result.status === "savedDetached";
        if (
          !saved &&
          result.status !== "cancelled" &&
          workspaceMountedRef.current &&
          graphicsPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(
            result.status === "failed"
              ? result.message
              : "DataTeX could not save the reviewed document to the selected destination.",
          );
        }
        return saved;
      } catch (caught) {
        if (
          workspaceMountedRef.current &&
          graphicsPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(
            `DataTeX Save As failed: ${String(caught)}`,
          );
        }
        return false;
      } finally {
        graphicsHostSaveInFlightRef.current = Math.max(
          0,
          graphicsHostSaveInFlightRef.current - 1,
        );
        if (
          graphicsHostSaveInFlightRef.current === 0 &&
          workspaceMountedRef.current
        ) {
          setGraphicsHostSaveLoading(false);
        }
      }
    },
    [onSaveAsHostDocument],
  );

  const handleGraphicsRequestExportSvg = useCallback(
    async (
      payload: Readonly<StoicheiaSvgExportPayload>,
      lifecycle: Readonly<StoicheiaSvgExportLifecycle>,
    ) => {
      if (graphicsHostSvgExportInFlightRef.current) return;
      if (!onExportHostSvg) {
        setGraphicsPlanError("The DataTeX SVG export service is not available.");
        return;
      }

      const validateRequest = () =>
        workspaceMountedRef.current &&
        graphicsBuilderIdRef.current === "graphics-studio" &&
        graphicsSvgPayloadMatchesTargetIdentity(
          payload,
          graphicsHostDocumentRef.current,
        ) &&
        lifecycle.validate();
      if (!validateRequest()) {
        setGraphicsPlanError(
          "The SVG preview changed before export. Compile the current drawing and try again.",
        );
        return;
      }

      graphicsHostSvgExportInFlightRef.current = true;
      setGraphicsHostSvgExportLoading(true);
      setGraphicsPlanError(null);
      try {
        const result = await onExportHostSvg({
          documentId: payload.documentId,
          sourceFilePath: payload.filePath,
          svgSource: payload.svgSource,
          suggestedFileName: payload.suggestedFileName,
          validate: validateRequest,
        });
        if (
          result.status === "failed" &&
          workspaceMountedRef.current &&
          graphicsSvgPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(result.message);
        }
      } catch (caught) {
        if (
          workspaceMountedRef.current &&
          graphicsSvgPayloadMatchesTargetIdentity(
            payload,
            graphicsHostDocumentRef.current,
          )
        ) {
          setGraphicsPlanError(`DataTeX SVG export failed: ${String(caught)}`);
        }
      } finally {
        graphicsHostSvgExportInFlightRef.current = false;
        if (workspaceMountedRef.current) {
          setGraphicsHostSvgExportLoading(false);
        }
      }
    },
    [onExportHostSvg],
  );

  const handleGraphicsRequestAction = useCallback(
    async (
      intent: "apply" | "save" | "saveAs",
      payload: Readonly<StoicheiaApplyPayload>,
      lifecycle: Readonly<StoicheiaApplyLifecycle>,
      saveAsTargetFilePath?: string,
    ) => {
      if (intent === "saveAs" && !saveAsTargetFilePath) {
        setGraphicsPlanError("Choose a Save As destination before review.");
        return;
      }
      const request: GraphicsDocumentActionRequest = {
        intent,
        payload,
        lifecycle,
        ...(intent === "saveAs" ? { saveAsTargetFilePath } : {}),
      };
      const existingPending = pendingGraphicsApplyRef.current;
      if (existingPending?.payload.target.kind === "newDrawing" && document.context?.kind !== "embedded" &&
        integrated && intent === "saveAs") {
        setGraphicsPlanError("Apply the drawing to the fragment before saving a separate copy.");
        return;
      }
      if (existingPending) {
        if (graphicsPayloadsMatch(existingPending.payload, payload)) {
          // Apply never downgrades an already requested persistence action.
          // Between Save and Save As, the user's latest explicit action wins.
          if (
            intent !== "apply" &&
            (existingPending.intent !== intent ||
              existingPending.saveAsTargetFilePath !==
                request.saveAsTargetFilePath)
          ) {
            const upgradedPending = {
              ...existingPending,
              intent,
              saveAsTargetFilePath:
                intent === "saveAs" ? saveAsTargetFilePath : undefined,
            };
            pendingGraphicsApplyRef.current = upgradedPending;
            setPendingGraphicsApply(upgradedPending);
          }
          return;
        }
        onDismissPendingEditPlan?.();
        pendingGraphicsApplyRef.current = null;
        setPendingGraphicsApply(null);
      }
      if (graphicsPlanInFlightRef.current) {
        const queuedRequest = queuedGraphicsActionRef.current;
        if (
          intent === "apply" &&
          queuedRequest &&
          queuedRequest.intent !== "apply" &&
          graphicsPayloadsMatch(queuedRequest.payload, payload)
        ) {
          return;
        }
        queuedGraphicsActionRef.current = request;
        return;
      }

      const currentDocument = graphicsHostDocumentRef.current;
      const newDrawingOptionsRevision =
        graphicsNewDrawingOptionsRevisionRef.current;
      const newDrawingTarget = { ...graphicsNewDrawingTargetRef.current };
      const currentWrapper = graphicsNewDrawingWrapperRef.current;
      const newDrawingWrapper: GraphicsDrawingWrapper =
        currentWrapper.kind === "figure"
          ? { ...currentWrapper }
          : { kind: "inline" };
      if (
        graphicsBuilderIdRef.current !== "graphics-studio" ||
        !graphicsPayloadMatchesDocument(payload, currentDocument)
      ) {
        setGraphicsPlanError(
          "The active document changed. Reopen Graphics Studio before applying.",
        );
        return;
      }
      if (!onReviewEditPlan) {
        setGraphicsPlanError(
          "The DataTeX source review service is not available.",
        );
        return;
      }

      graphicsPlanInFlightRef.current = true;
      setGraphicsPlanLoading(true);
      setGraphicsPlanError(null);

      try {
        const context = document.context;
        if (integrated && !context) throw new Error("Waiting for a valid LaTeX source and preamble.");
        const fragment = context && context.kind !== "embedded";
        if (fragment && intent === "saveAs" && payload.target.kind === "newDrawing") {
          throw new Error("Apply the drawing to the fragment before saving a separate copy.");
        }
        const { plan, preview } = await planGraphicsSource(payload, context, newDrawingTarget, newDrawingWrapper);

        if (
          !workspaceMountedRef.current ||
          graphicsBuilderIdRef.current !== "graphics-studio" ||
          !graphicsPayloadMatchesDocument(
            payload,
            graphicsHostDocumentRef.current,
          ) ||
          !lifecycle.validate() ||
          (payload.target.kind === "newDrawing" &&
            graphicsNewDrawingOptionsRevisionRef.current !==
              newDrawingOptionsRevision)
        ) {
          return;
        }

        if (plan.edits.length === 0 && !preview?.external) {
          if (intent === "save") {
            await saveCommittedGraphicsDocument(
              payload,
              payload.baselineSource,
            );
          } else if (intent === "saveAs" && saveAsTargetFilePath) {
            await saveAsCommittedGraphicsDocument(
              payload,
              payload.baselineSource,
              saveAsTargetFilePath,
              lifecycle.validate,
            );
          } else {
            onReviewEditPlan(
              plan,
              payload.baselineSource,
              payload.filePath,
            );
          }
          pendingGraphicsApplyRef.current = null;
          setPendingGraphicsApply(null);
          return;
        }

        const reviewCreated = plan.edits.length === 0 || onReviewEditPlan(
          plan,
          payload.baselineSource,
          payload.filePath,
        );
        if (!reviewCreated) {
          setGraphicsPlanError(
            "The target document changed before the review was created.",
          );
          return;
        }

        const nextPending = {
          preview,
          context,
          payload,
          plan,
          lifecycle,
          intent,
          saveAsTargetFilePath:
            intent === "saveAs" ? saveAsTargetFilePath : undefined,
        };
        pendingGraphicsApplyRef.current = nextPending;
        setPendingGraphicsApply(nextPending);
        if (preview) {
          setGraphicsCodeOpen(true);
          revealCode();
        }
      } catch (caught) {
        if (
          workspaceMountedRef.current &&
          graphicsBuilderIdRef.current === "graphics-studio" &&
          graphicsPayloadMatchesDocument(
            payload,
            graphicsHostDocumentRef.current,
          ) &&
          lifecycle.validate()
        ) {
          console.error(
            "Failed to create Graphics Studio document edit plan:",
            caught,
          );
          setGraphicsPlanError(String(caught));
        }
      } finally {
        graphicsPlanInFlightRef.current = false;
        if (workspaceMountedRef.current) setGraphicsPlanLoading(false);
        const queuedRequest = queuedGraphicsActionRef.current;
        queuedGraphicsActionRef.current = null;
        if (queuedRequest && workspaceMountedRef.current) {
          queueMicrotask(() =>
            graphicsActionRunnerRef.current?.(queuedRequest),
          );
        }
      }
    },
    [
      document.context,
      integrated,
      onDismissPendingEditPlan,
      onReviewEditPlan,
      saveAsCommittedGraphicsDocument,
      saveCommittedGraphicsDocument,
    ],
  );

  graphicsActionRunnerRef.current = (request) => {
    void handleGraphicsRequestAction(
      request.intent,
      request.payload,
      request.lifecycle,
      request.saveAsTargetFilePath,
    );
  };

  const handleGraphicsRequestApply = useCallback(
    (
      payload: Readonly<StoicheiaApplyPayload>,
      lifecycle: Readonly<StoicheiaApplyLifecycle>,
    ) => {
      void handleGraphicsRequestAction("apply", payload, lifecycle);
    },
    [handleGraphicsRequestAction],
  );

  const handleGraphicsRequestSave = useCallback(
    (
      payload: Readonly<StoicheiaApplyPayload>,
      lifecycle: Readonly<StoicheiaApplyLifecycle>,
    ) => {
      void handleGraphicsRequestAction("save", payload, lifecycle);
    },
    [handleGraphicsRequestAction],
  );

  const handleGraphicsRequestSaveAs = useCallback(
    async (
      payload: Readonly<StoicheiaApplyPayload>,
      lifecycle: Readonly<StoicheiaApplyLifecycle>,
    ) => {
      if (graphicsHostSaveAsPickerInFlightRef.current) return;
      if (!onChooseHostSaveAsTarget || !onSaveAsHostDocument) {
        setGraphicsPlanError("The DataTeX Save As service is not available.");
        return;
      }
      const validateRequest = () =>
        workspaceMountedRef.current &&
        graphicsBuilderIdRef.current === "graphics-studio" &&
        graphicsPayloadMatchesDocument(
          payload,
          graphicsHostDocumentRef.current,
        ) &&
        lifecycle.validate();
      if (!validateRequest()) {
        setGraphicsPlanError(
          "The active document changed before Save As. Reopen the drawing and try again.",
        );
        return;
      }

      graphicsHostSaveAsPickerInFlightRef.current = true;
      setGraphicsHostSaveAsPickerLoading(true);
      setGraphicsPlanError(null);
      try {
        const result = await onChooseHostSaveAsTarget({
          documentId: payload.documentId,
          sourceFilePath: payload.filePath,
          source: payload.baselineSource,
          suggestedFileName: suggestGraphicsSaveAsFileName(payload.filePath),
        });
        if (result.status === "cancelled") return;
        if (result.status === "failed") {
          if (validateRequest()) setGraphicsPlanError(result.message);
          return;
        }
        if (!validateRequest()) {
          setGraphicsPlanError(
            "The document or drawing changed while Save As was open. Nothing was written.",
          );
          return;
        }
        await handleGraphicsRequestAction(
          "saveAs",
          payload,
          lifecycle,
          result.targetFilePath,
        );
      } catch (caught) {
        if (validateRequest()) {
          setGraphicsPlanError(`DataTeX Save As failed: ${String(caught)}`);
        }
      } finally {
        graphicsHostSaveAsPickerInFlightRef.current = false;
        if (workspaceMountedRef.current) {
          setGraphicsHostSaveAsPickerLoading(false);
        }
      }
    },
    [
      handleGraphicsRequestAction,
      onChooseHostSaveAsTarget,
      onSaveAsHostDocument,
    ],
  );

  const setupOnly = pendingGraphicsApply?.preview?.external && !pendingGraphicsApply.plan.edits.length;
  const graphicsReviewMatchesPending =
    Boolean(
      pendingGraphicsApply &&
        (setupOnly || (pendingEditReview &&
        pendingEditReview.plan === pendingGraphicsApply.plan &&
        pendingEditReview.targetFilePath ===
          pendingGraphicsApply.payload.filePath)) &&
        graphicsPayloadMatchesDocument(
          pendingGraphicsApply.payload,
          stoicheiaHostDocument,
        ),
    );
  const activeGraphicsReview = graphicsReviewMatchesPending
    ? pendingEditReview
    : null;

  const handleApplyPendingReview = useCallback(() => {
    if (
      !pendingGraphicsApply ||
      pendingGraphicsApplyRef.current !== pendingGraphicsApply ||
      !graphicsReviewMatchesPending ||
      !pendingGraphicsApply.lifecycle.validate()
    ) {
      setGraphicsPlanError(
        "The Graphics Studio session changed before Apply was confirmed.",
      );
      onDismissPendingEditPlan?.();
      pendingGraphicsApplyRef.current = null;
      setPendingGraphicsApply(null);
      return false;
    }

    const insertion = pendingGraphicsApply.payload.target.kind === "newDrawing"
      ? pendingGraphicsApply.preview?.bodyEdit?.range : undefined;
    const insertionFocus = insertion ? {
      documentId: pendingGraphicsApply.payload.documentId,
      source: pendingGraphicsApply.payload.baselineSource,
      cursorByte: insertion.end.byte,
      selectionStartByte: insertion.start.byte,
      selectionEndByte: insertion.end.byte,
    } : undefined;
    const applied = setupOnly || (onApplyPendingEditPlan?.(insertionFocus) ?? false);
    if (!applied) {
      onDismissPendingEditPlan?.();
      pendingGraphicsApplyRef.current = null;
      setPendingGraphicsApply(null);
      setGraphicsPlanError("The target changed. Review the current drawing again.");
      return false;
    }

    const appliedSource = applyPackageTextEdits(
      pendingGraphicsApply.payload.baselineSource,
      pendingGraphicsApply.plan.edits,
    );
    const committed =
      pendingGraphicsApply.lifecycle.commit(appliedSource);
    if (!committed) {
      setGraphicsPlanError(
        "The Graphics Studio session changed before Apply was confirmed.",
      );
    } else {
      setGraphicsPlanError(null);
      delete document.session.graphics;
      if (pendingGraphicsApply.payload.target.kind === "newDrawing") {
        graphicsSelectionPreferenceRef.current = null;
        setGraphicsSessionMode(null);
        setNewDrawingSettingsOpen(false);
        setNewDrawingSetupOpen(false);
      }
      if (pendingGraphicsApply.intent === "save") {
        void saveCommittedGraphicsDocument(
          pendingGraphicsApply.payload,
          appliedSource,
        );
      } else if (
        pendingGraphicsApply.intent === "saveAs" &&
        pendingGraphicsApply.saveAsTargetFilePath
      ) {
        void saveAsCommittedGraphicsDocument(
          pendingGraphicsApply.payload,
          appliedSource,
          pendingGraphicsApply.saveAsTargetFilePath,
          () =>
            pendingGraphicsApply.lifecycle.validateCommitted(appliedSource),
        );
      }
    }
    pendingGraphicsApplyRef.current = null;
    setPendingGraphicsApply(null);
    return committed;
  }, [
    graphicsReviewMatchesPending,
    document.session,
    setupOnly,
    onDismissPendingEditPlan,
    onApplyPendingEditPlan,
    pendingGraphicsApply,
    saveAsCommittedGraphicsDocument,
    saveCommittedGraphicsDocument,
  ]);

  const handleDismissPendingReview = useCallback(() => {
    onDismissPendingEditPlan?.();
    pendingGraphicsApplyRef.current = null;
    setPendingGraphicsApply(null);
    setGraphicsPlanError(null);
  }, [onDismissPendingEditPlan]);

  const handleGraphicsPreviewChange = useCallback((
    payload: Readonly<StoicheiaApplyPayload>, lifecycle: Readonly<StoicheiaApplyLifecycle>,
  ) => {
    if (!graphicsPayloadMatchesDocument(payload, graphicsHostDocumentRef.current)) return;
    const pending = pendingGraphicsApplyRef.current;
    if (pending && !pending.lifecycle.validate()) handleDismissPendingReview();
    setSnapshot({ payload, lifecycle });
    setGraphicsPlanError(null);
  }, [handleDismissPendingReview]);

  const canPreviewGraphics = integrated && activeBuilder?.id === "graphics-studio" &&
    Boolean(graphicsBaselineSha256 && stoicheiaHostDocument);
  const previewOpen = canPreviewGraphics && graphicsCodeOpen;
  const previewKey = useMemo(() => ({}), [
    snapshot, document.context, newDrawingInsertionTarget, drawingWrapper, stoicheiaHostDocument,
    previewOpen, pendingGraphicsApply,
  ]);
  useEffect(() => {
    const context = document.context;
    if (!previewOpen || !context || !snapshot || pendingGraphicsApply ||
      !graphicsPayloadMatchesDocument(snapshot.payload, stoicheiaHostDocument)) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!snapshot.lifecycle.validate()) return;
      try {
        const result = await planGraphicsSource(snapshot.payload, context, newDrawingInsertionTarget, drawingWrapper);
        if (active && snapshot.lifecycle.validate()) setLiveDrawing({ key: previewKey, result });
      } catch (error) {
        if (active && snapshot.lifecycle.validate()) setLiveDrawing({ key: previewKey, error: String(error) });
      }
    }, 160);
    return () => { active = false; window.clearTimeout(timer); };
  }, [previewKey]);
  useEffect(() => {
    if (previewOpen) return;
    setSnapshot(undefined);
    setLiveDrawing(undefined);
  }, [previewOpen]);
  const live = liveDrawing?.key === previewKey ? liveDrawing : undefined;
  const frozenDrawing = graphicsReviewMatchesPending ? pendingGraphicsApply : null;
  const graphicsPanel = previewOpen ? (
    <React.Suspense fallback={<Loader size="sm" />}>
      <StudioChanges key={stoicheiaHostDocument?.sessionId}
        studio={document} activeId="graphics-studio" analysis={null}
        focus={exactGraphicsEditorFocus} showCode={showCode}
        graphics={{
          plan: frozenDrawing?.preview ?? live?.result?.preview,
          error: live?.error,
          select: !frozenDrawing && graphicsSessionMode?.kind === "newDrawing" ? next => {
            invalidateNewDrawingReview();
            setDrawingFocus(next);
            setNewDrawingInsertionTarget(next.selectionStartByte === next.selectionEndByte
              ? { kind: "cursor", byte: next.cursorByte }
              : { kind: "selection", startByte: next.selectionStartByte, endByte: next.selectionEndByte });
          } : undefined,
          warnings: frozenDrawing?.plan.diagnostics.filter(d => d.severity !== "info").map(d => d.message),
          requestReview: frozenDrawing ? undefined : () => {
            if (snapshot?.lifecycle.validate()) handleGraphicsRequestApply(snapshot.payload, snapshot.lifecycle);
          },
          validate: () => Boolean(frozenDrawing && pendingGraphicsApplyRef.current === frozenDrawing &&
            frozenDrawing.lifecycle.validate()),
          apply: handleApplyPendingReview,
          dismiss: handleDismissPendingReview,
          save: frozenDrawing?.intent === "save",
          saveAs: frozenDrawing?.saveAsTargetFilePath,
        }} />
    </React.Suspense>
  ) : null;

  const handleGraphicsBack = useCallback(() => {
    if (pendingGraphicsApply) onDismissPendingEditPlan?.();
    pendingGraphicsApplyRef.current = null;
    setPendingGraphicsApply(null);
    setGraphicsPlanError(null);
    onBackToEditor();
  }, [
    onBackToEditor,
    onDismissPendingEditPlan,
    pendingGraphicsApply,
  ]);

  const staleDraft = graphicsBaselineSha256 && conflict === document.session.graphics ? conflict : undefined;
  const stalePicture = staleDraft?.mode.kind === "tikzpicture" ? staleDraft.mode.focus : null;
  const matches = stalePicture && staleDraft?.uniquePicture && staleDraft.draft.canvas?.source !== stalePicture.workingSource
    ? graphicsDiscovery?.targets.filter(target => target.sourceSha256 &&
        target.sourceSha256 === stalePicture.target.sourceSha256) : undefined;
  const matchedTarget = matches?.length === 1 ? matches[0] : undefined;

  useEffect(() => {
    if (!pendingGraphicsApply) return;
    if (
      activeBuilder?.id === "graphics-studio" &&
      pendingGraphicsApply.context === document.context &&
      graphicsPayloadMatchesDocument(
        pendingGraphicsApply.payload,
        stoicheiaHostDocument,
      )
    ) {
      return;
    }

    onDismissPendingEditPlan?.();
    pendingGraphicsApplyRef.current = null;
    setPendingGraphicsApply(null);
    setGraphicsPlanError(null);
  }, [
    activeBuilder?.id,
    document.context,
    onDismissPendingEditPlan,
    pendingGraphicsApply,
    stoicheiaHostDocument,
  ]);

  return (
    <Box
      h="100%"
      style={{
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "var(--app-bg)",
      }}
    >
      <Group
        h={56}
        px="md"
        justify="space-between"
        wrap="nowrap"
        style={{
          borderBottom: "1px solid var(--app-border-color)",
          background: "var(--app-header-bg)",
          flexShrink: 0,
        }}
      >
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <ThemeIcon size={32} radius="md" variant="light" color="var(--app-accent-color)">
            <FontAwesomeIcon icon={faBoxOpen} />
          </ThemeIcon>
          <Box style={{ minWidth: 0 }}>
            <Title order={2} fz="h4" style={{ lineHeight: 1.2 }}>
              {t("packageStudio.title", {
                defaultValue: "Package Studio",
              })}
            </Title>
            <Text size="xs" c="dimmed" truncate>
              {integrated ? `${activeFilePath?.split(/[\\/]/).pop()} · ${activeBuilder?.displayName ?? ""}` : t("packageStudio.subtitle", {
                defaultValue:
                  "Configure LaTeX packages, preview output, and insert snippets.",
              })}
            </Text>
          </Box>
        </Group>
        <Group gap="xs" wrap="nowrap">
          {canPreviewGraphics && (
            <Button size="xs" variant={previewOpen ? "light" : "subtle"}
              leftSection={<FontAwesomeIcon icon={faCode} />} aria-pressed={previewOpen}
              disabled={Boolean(frozenDrawing)}
              onClick={() => {
                if (!previewOpen) revealCode();
                setGraphicsCodeOpen(!previewOpen);
              }}>
              {t("packageStudio.live.graphicsPreview", { defaultValue: "LaTeX preview" })}
            </Button>
          )}
          <Text
            size="xs"
            c="dimmed"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {builders.length}{" "}
            {t("packageStudio.builders", {
              defaultValue: "builders",
            })}
          </Text>
          <Button
            size="xs"
            variant="light"
            color="var(--app-text-muted)"
            leftSection={<FontAwesomeIcon icon={faArrowLeft} />}
            onClick={
              activeBuilder?.id === "graphics-studio"
                ? handleGraphicsBack
                : onBackToEditor
            }
          >
            {t("packageStudio.backToEditor", {
              defaultValue: "Editor",
            })}
          </Button>
        </Group>
      </Group>

      {activeBuilder?.id === "graphics-studio" ? (
        <StudioSplit canvas showCode={showCode} panel={graphicsPanel}>
        <Box
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <Box
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {graphicsBaselineSha256 && graphicsSessionMode && stoicheiaHostDocument ? (
              <>
                <Box
                  px="sm"
                  py={8}
                  data-graphics-target-mode={graphicsSessionMode.kind}
                  style={{
                    flexShrink: 0,
                    borderBottom: "1px solid var(--app-border-color)",
                    background: "var(--app-panel-bg)",
                  }}
                >
                  <Group justify="space-between" gap="sm" wrap="nowrap">
                    <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                      <Badge
                        color={
                          graphicsSessionMode.kind === "tikzpicture"
                            ? "teal"
                            : graphicsSessionMode.kind === "newDrawing"
                              ? "blue"
                              : "orange"
                        }
                        variant="light"
                      >
                        {graphicsSessionMode.kind === "tikzpicture"
                          ? "Range-safe"
                          : graphicsSessionMode.kind === "newDrawing"
                            ? "New drawing"
                            : "Whole document"}
                      </Badge>
                      <Text size="xs" fw={600} truncate>
                        {graphicsSessionMode.kind === "tikzpicture"
                          ? graphicsSessionMode.focus.target.label
                          : graphicsSessionMode.kind === "newDrawing"
                            ? `Not inserted · ${activeFilePath}`
                            : "Advanced full-document editing"}
                      </Text>
                      {graphicsSessionMode.kind === "tikzpicture" && (
                        <Text size="xs" c="dimmed" truncate>
                          Applies changes only to this environment.
                        </Text>
                      )}
                      {graphicsSessionMode.kind === "newDrawing" && (
                        <Text size="xs" c="dimmed" truncate>
                          Review inserts one environment and missing
                          dependencies.
                        </Text>
                      )}
                    </Group>
                    <Group gap={4} wrap="nowrap">
                      {graphicsSessionMode.kind === "newDrawing" && (
                        <Button
                          size="compact-xs"
                          variant={
                            newDrawingSettingsOpen ? "light" : "subtle"
                          }
                          onClick={() =>
                            setNewDrawingSettingsOpen((current) => !current)
                          }
                        >
                          Insertion options
                        </Button>
                      )}
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        color="var(--app-text-muted)"
                        onClick={() => setConfirmGraphicsTargetChange(true)}
                      >
                        Change target
                      </Button>
                    </Group>
                  </Group>
                  {graphicsSessionMode.kind === "newDrawing" &&
                    newDrawingSettingsOpen && (
                      <Group
                        mt={8}
                        gap="xs"
                        align="flex-end"
                        data-new-drawing-insertion-settings
                      >
                        <NativeSelect
                          size="xs"
                          label="Insert"
                          data={graphicsInsertionChoices}
                          value={newDrawingInsertionTarget.kind}
                          onChange={(event) =>
                            handleNewDrawingInsertionKindChange(
                              inputValue(event),
                            )
                          }
                          style={{ minWidth: 220 }}
                        />
                        <NativeSelect
                          size="xs"
                          label="Container"
                          data={[
                            { value: "inline", label: "Inline TikZ" },
                            { value: "figure", label: "Figure environment" },
                          ]}
                          value={newDrawingWrapperKind}
                          onChange={(event) => {
                            const value = inputValue(event);
                            if (value !== "inline" && value !== "figure") {
                              return;
                            }
                            invalidateNewDrawingReview();
                            setNewDrawingWrapperKind(value);
                          }}
                          style={{ minWidth: 170 }}
                        />
                        {newDrawingWrapperKind === "figure" && (
                          <>
                            <TextInput
                              size="xs"
                              label="Placement"
                              value={newDrawingFigurePlacement}
                              onChange={(event) => {
                                const value = inputValue(event);
                                invalidateNewDrawingReview();
                                setNewDrawingFigurePlacement(value);
                              }}
                              w={92}
                            />
                            <TextInput
                              size="xs"
                              label="Caption"
                              value={newDrawingFigureCaption}
                              onChange={(event) => {
                                const value = inputValue(event);
                                invalidateNewDrawingReview();
                                setNewDrawingFigureCaption(value);
                              }}
                              style={{ flex: "1 1 150px" }}
                            />
                            <TextInput
                              size="xs"
                              label="Label"
                              value={newDrawingFigureLabel}
                              onChange={(event) => {
                                const value = inputValue(event);
                                invalidateNewDrawingReview();
                                setNewDrawingFigureLabel(value);
                              }}
                              style={{ flex: "1 1 130px" }}
                            />
                            <Switch
                              size="xs"
                              label="Center"
                              checked={newDrawingFigureCentering}
                              onChange={(event) => {
                                const checked = inputChecked(event);
                                invalidateNewDrawingReview();
                                setNewDrawingFigureCentering(checked);
                              }}
                              mb={5}
                            />
                          </>
                        )}
                      </Group>
                    )}
                  {confirmGraphicsTargetChange && (
                    <Group
                      mt={6}
                      gap="xs"
                      justify="flex-end"
                      data-graphics-target-change-confirmation
                    >
                      <Text size="xs" c="dimmed">
                        Changing target discards the current local Graphics
                        Studio draft.
                      </Text>
                      <Button
                        size="compact-xs"
                        variant="default"
                        onClick={() => setConfirmGraphicsTargetChange(false)}
                      >
                        Keep editing
                      </Button>
                      <Button
                        size="compact-xs"
                        color="var(--app-danger)"
                        variant="light"
                        onClick={handleConfirmGraphicsTargetChange}
                      >
                        Discard and choose
                      </Button>
                    </Group>
                  )}
                </Box>
                <Box style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
                  <LazyStoicheiaPackageStudio
                    theme={hostTheme}
                    palette={hostPalette}
                    language={normalizeStoicheiaLanguage(hostLanguage)}
                    latexCompiler={hostLatexCompiler}
                    latexEnginePaths={hostLatexEnginePaths}
                    dvisvgmPath={hostDvisvgmPath}
                    hostDocument={stoicheiaHostDocument}
                    onPreviewChange={previewOpen ? handleGraphicsPreviewChange : undefined}
                    onBack={handleGraphicsBack}
                    onRequestApply={handleGraphicsRequestApply}
                    onRequestSave={
                      onSaveHostDocument ? handleGraphicsRequestSave : undefined
                    }
                    onRequestSaveAs={
                      onChooseHostSaveAsTarget && onSaveAsHostDocument
                        ? handleGraphicsRequestSaveAs
                        : undefined
                    }
                    onRequestExportSvg={
                      onExportHostSvg ? handleGraphicsRequestExportSvg : undefined
                    }
                    onRegisterHostSaveRequest={onRegisterGraphicsSaveRequest}
                    onRegisterHostSaveAsRequest={onRegisterGraphicsSaveAsRequest}
                    onOpenHostSettings={onOpenHostSettings}
                  />
                </Box>
              </>
            ) : staleDraft ? (
              <Box p="xl" style={{ overflow: "auto" }}>
                <Stack maw={820} mx="auto">
                  <Alert color="var(--app-warning)">{t("packageStudio.live.draftConflict", {
                    defaultValue: "The document changed. The previous draft is kept in this tab. Restore the original document to resume it with its undo history.",
                  })}</Alert>
                  {graphicsTargetError && <Alert color="var(--app-danger)">{graphicsTargetError}</Alert>}
                  <Textarea readOnly minRows={8} autosize maxRows={18} label="LaTeX"
                    value={staleDraft.draft.canvas?.source ?? (staleDraft.mode.kind === "newDrawing"
                      ? staleDraft.mode.template.source : staleDraft.baseline)} />
                  <Group>
                    {matchedTarget && <Button loading={graphicsTargetLoading}
                      onClick={() => void handleSelectGraphicsTarget(matchedTarget, staleDraft)}>
                      {t("packageStudio.live.resumePicture", { defaultValue: "Recover on unchanged drawing" })}
                      {" · "}{matchedTarget.label}
                    </Button>}
                    {staleDraft.mode.kind === "newDrawing" && <Button disabled={!graphicsDiscovery}
                      onClick={() => {
                        restoreGraphicsOptions({ ...staleDraft, focus: undefined, target: { kind: "beforeEndDocument" } });
                        setGraphicsCodeOpen(true);
                        setConfirmGraphicsTargetChange(false);
                        setGraphicsSessionMode(staleDraft.mode);
                        setConflict(undefined);
                      }}>
                      {t("packageStudio.live.resumeDrawing", { defaultValue: "Resume at end of document" })}
                    </Button>}
                    <Button variant="default" onClick={handleGraphicsBack}>
                      {t("packageStudio.live.backToEditor", { defaultValue: "Back to editor" })}
                    </Button>
                    <Button color="var(--app-danger)" variant={confirmGraphicsTargetChange ? "light" : "subtle"}
                      disabled={graphicsTargetLoading} onClick={() => confirmGraphicsTargetChange
                        ? handleConfirmGraphicsTargetChange() : setConfirmGraphicsTargetChange(true)}>
                      {confirmGraphicsTargetChange
                        ? t("packageStudio.live.confirmDiscard", { defaultValue: "Confirm discard" })
                        : t("packageStudio.live.discardDraft", { defaultValue: "Discard draft" })}
                    </Button>
                  </Group>
                </Stack>
              </Box>
            ) : (
              <Box
                p="xl"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflow: "auto",
                  scrollbarGutter: "stable",
                }}
                data-graphics-target-selector
              >
                <Stack maw={920} mx="auto" gap="md">
                  <Box>
                    <Title order={3}>Choose a drawing</Title>
                    <Text size="sm" c="dimmed">
                      Graphics Studio isolates one <code>tikzpicture</code> so
                      canvas tools cannot modify another figure or surrounding
                      LaTeX.
                    </Text>
                  </Box>

                  {graphicsTargetError && (
                    <Alert
                      color="var(--app-danger)"
                      variant="light"
                      icon={
                        <FontAwesomeIcon icon={faExclamationTriangle} />
                      }
                    >
                      {graphicsTargetError}
                    </Alert>
                  )}

                  {newDrawingSetupOpen && graphicsBaselineSha256 ? (
                    <Paper
                      withBorder
                      p="lg"
                      radius="md"
                      data-new-drawing-setup
                    >
                      <Stack gap="md">
                        <Group justify="space-between" gap="md">
                          <Box>
                            <Text fw={600}>Create a new TikZ drawing</Text>
                            <Text size="xs" c="dimmed">
                              Draw on a blank canvas, then review the insertion
                              into {activeFilePath}.
                            </Text>
                          </Box>
                          <Badge color="var(--app-accent-color)" variant="light">
                            Scratch canvas
                          </Badge>
                        </Group>
                        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                          <NativeSelect
                            label="Insertion point"
                            description="Captured before Package Studio opened"
                            data={graphicsInsertionChoices}
                            value={newDrawingInsertionTarget.kind}
                            onChange={(event) =>
                              handleNewDrawingInsertionKindChange(
                                inputValue(event),
                              )
                            }
                          />
                          <NativeSelect
                            label="Container"
                            description="Insert plain TikZ or a floating figure"
                            data={[
                              { value: "inline", label: "Inline TikZ" },
                              {
                                value: "figure",
                                label: "Figure environment",
                              },
                            ]}
                            value={newDrawingWrapperKind}
                            onChange={(event) => {
                              const value = inputValue(event);
                              if (
                                value !== "inline" &&
                                value !== "figure"
                              ) {
                                return;
                              }
                              setNewDrawingWrapperKind(value);
                            }}
                          />
                        </SimpleGrid>
                        {newDrawingWrapperKind === "figure" && (
                          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                            <TextInput
                              label="Placement"
                              description="LaTeX float placement"
                              value={newDrawingFigurePlacement}
                              onChange={(event) =>
                                setNewDrawingFigurePlacement(inputValue(event))
                              }
                            />
                            <TextInput
                              label="Caption"
                              description="Optional"
                              value={newDrawingFigureCaption}
                              onChange={(event) =>
                                setNewDrawingFigureCaption(inputValue(event))
                              }
                            />
                            <TextInput
                              label="Label"
                              description="For example, fig:triangle"
                              value={newDrawingFigureLabel}
                              onChange={(event) =>
                                setNewDrawingFigureLabel(inputValue(event))
                              }
                            />
                          </SimpleGrid>
                        )}
                        {newDrawingWrapperKind === "figure" && (
                          <Switch
                            label="Center drawing inside the figure"
                            checked={newDrawingFigureCentering}
                            onChange={(event) =>
                              setNewDrawingFigureCentering(
                                inputChecked(event),
                              )
                            }
                          />
                        )}
                        <Group justify="flex-end">
                          <Button
                            variant="default"
                            onClick={() => setNewDrawingSetupOpen(false)}
                          >
                            Cancel
                          </Button>
                          <Button
                            leftSection={<FontAwesomeIcon icon={faPlus} />}
                            onClick={() => void handleStartNewDrawing()}
                          >
                            Create blank drawing
                          </Button>
                        </Group>
                      </Stack>
                    </Paper>
                  ) : graphicsTargetLoading || activeFileContent !== debouncedFileContent ? (
                    <Paper withBorder p="xl">
                      <Group justify="center" gap="sm">
                        <Loader size="sm" />
                        <Text size="sm" c="dimmed">
                          Inspecting TikZ environments with the Rust parser…
                        </Text>
                      </Group>
                    </Paper>
                  ) : !activeFilePath || activeFileContent === undefined ? (
                    <Alert color="var(--app-warning)" variant="light">
                      Open a LaTeX editor tab before starting Graphics Studio.
                    </Alert>
                  ) : graphicsDiscovery?.targets.length ? (
                    <>
                      <Paper
                        withBorder
                        p="md"
                        radius="md"
                        style={{
                          borderColor:
                            "color-mix(in srgb, var(--app-accent-color), transparent 55%)",
                        }}
                      >
                        <Group justify="space-between" gap="md">
                          <Box>
                            <Text fw={600}>Create a new drawing</Text>
                            <Text size="xs" c="dimmed">
                              Draw on a blank canvas and insert only the
                              generated TikZ into this document.
                            </Text>
                          </Box>
                          <Button
                            size="xs"
                            leftSection={<FontAwesomeIcon icon={faPlus} />}
                            onClick={handleOpenNewDrawingSetup}
                          >
                            New drawing
                          </Button>
                        </Group>
                      </Paper>
                      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
                        {graphicsDiscovery.targets.map((target) => (
                          <Card
                            key={`${target.ordinal}:${target.sourceSha256}`}
                            withBorder
                            padding="md"
                            radius="md"
                          >
                            <Stack gap="xs">
                              <Group justify="space-between" wrap="nowrap">
                                <Text fw={600} size="sm">
                                  {target.label}
                                </Text>
                                <Badge variant="outline" color="var(--app-text-muted)">
                                  #{target.ordinal + 1}
                                </Badge>
                              </Group>
                              <Text
                                size="xs"
                                c="dimmed"
                                ff="monospace"
                                lineClamp={2}
                              >
                                {target.preview}
                              </Text>
                              <Button
                                size="xs"
                                variant="light"
                                onClick={() =>
                                  void handleSelectGraphicsTarget(target)
                                }
                              >
                                Edit this drawing
                              </Button>
                            </Stack>
                          </Card>
                        ))}
                      </SimpleGrid>
                      <Paper withBorder p="sm" radius="md">
                        <Group justify="space-between" gap="md">
                          <Box>
                            <Text size="sm" fw={600}>
                              Whole-document mode
                            </Text>
                            <Text size="xs" c="dimmed">
                              Allows preamble and multi-figure edits. Review may
                              replace the entire file.
                            </Text>
                          </Box>
                          <Button
                            size="xs"
                            variant="default"
                            disabled={integrated && document.context?.kind !== "embedded"}
                            onClick={handleSelectFullGraphicsDocument}
                          >
                            Edit whole document
                          </Button>
                        </Group>
                      </Paper>
                    </>
                  ) : graphicsDiscovery ? (
                    <Paper withBorder p="lg" radius="md">
                      <Stack gap="sm">
                        <Text fw={600}>No TikZ drawing found</Text>
                        <Text size="sm" c="dimmed">
                          Start with a blank canvas. Graphics Studio inserts one
                          reviewed <code>tikzpicture</code> and any missing
                          dependencies without replacing the whole file.
                        </Text>
                        <Group>
                          <Button
                            size="xs"
                            leftSection={<FontAwesomeIcon icon={faPlus} />}
                            onClick={handleOpenNewDrawingSetup}
                          >
                            Create new drawing
                          </Button>
                          <Button
                            size="xs"
                            variant="default"
                            disabled={integrated && document.context?.kind !== "embedded"}
                            onClick={handleSelectFullGraphicsDocument}
                          >
                            Advanced whole-document mode
                          </Button>
                        </Group>
                      </Stack>
                    </Paper>
                  ) : graphicsBaselineSha256 ? (
                    <Paper withBorder p="lg" radius="md">
                      <Stack gap="sm">
                        <Text fw={600}>
                          Target discovery failed
                        </Text>
                        <Text size="sm" c="dimmed">
                          You can repair malformed TikZ source in whole-document
                          mode. Every change still goes through DataTeX review.
                        </Text>
                        <Button
                          size="xs"
                          variant="light"
                          style={{ alignSelf: "flex-start" }}
                          disabled={integrated && document.context?.kind !== "embedded"}
                          onClick={handleSelectFullGraphicsDocument}
                        >
                          Open whole-document mode
                        </Button>
                      </Stack>
                    </Paper>
                  ) : null}
                </Stack>
              </Box>
            )}
          </Box>

          {(graphicsPlanLoading ||
            graphicsHostSaveLoading ||
            graphicsHostSaveAsPickerLoading ||
            graphicsHostSvgExportLoading ||
            graphicsPlanError) && (
            <Box
              px="sm"
              py="xs"
              style={{
                flexShrink: 0,
                borderTop: "1px solid var(--app-border-color)",
                background: "var(--app-panel-bg)",
              }}
            >
              {graphicsPlanLoading ||
              graphicsHostSaveLoading ||
              graphicsHostSaveAsPickerLoading ||
              graphicsHostSvgExportLoading ? (
                <Group gap="xs">
                  <Loader size="xs" />
                  <Text size="xs" c="dimmed">
                    {graphicsHostSaveAsPickerLoading
                      ? "Choosing a DataTeX Save As destination…"
                      : graphicsHostSvgExportLoading
                        ? "Exporting the exact compiled SVG through DataTeX…"
                        : graphicsHostSaveLoading
                          ? "Saving the reviewed document through DataTeX…"
                          : "Preparing source review…"}
                  </Text>
                </Group>
              ) : (
                <Alert
                  color="var(--app-danger)"
                  variant="light"
                  py={6}
                  icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
                >
                  {graphicsPlanError}
                </Alert>
              )}
            </Box>
          )}

          {!integrated && activeGraphicsReview && (
            <Box
              p="sm"
              style={{
                flex: "0 1 44%",
                minHeight: 0,
                overflow: "auto",
                borderTop: "1px solid var(--app-border-color)",
                background: "var(--app-bg)",
                scrollbarGutter: "stable",
              }}
              data-graphics-edit-review
            >
              <PackageEditReviewPanel
                review={activeGraphicsReview}
                onApply={handleApplyPendingReview}
                onDismiss={handleDismissPendingReview}
                destinationFilePath={
                  pendingGraphicsApply?.intent === "saveAs"
                    ? pendingGraphicsApply.saveAsTargetFilePath
                    : undefined
                }
                applyLabel={
                  pendingGraphicsApply?.intent === "save"
                    ? "Apply & save"
                    : pendingGraphicsApply?.intent === "saveAs"
                      ? "Apply & save as"
                    : undefined
                }
              />
            </Box>
          )}
        </Box>
        </StudioSplit>
      ) : (
        <StudioSplit showCode={showCode} panel={integrated && activeBuilder ?
          <React.Suspense fallback={null}><StudioChanges key={activeFilePath} studio={document} activeId={activeBuilder.id}
            analysis={analysis} analysisError={analysisError} focus={activeFileFocus} showCode={showCode} /></React.Suspense> : null}>
        <Box
          ref={formScroll}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            height: "100%",
            maxHeight: "100%",
            overflowY: "auto",
            overflowX: "hidden",
            paddingRight: 8,
            paddingBottom: 24,
            scrollbarGutter: "stable",
          }}
          className="package-studio-main-scroll"
        >
          <Box
            style={{
              minHeight: "100%",
              paddingBottom: 8,
            }}
          >
            {activeBuilder ? (
              <Stack gap="md">
                {!integrated && <Group align="stretch" gap="md" wrap="wrap">
                  <Box style={{ flex: "1 1 340px", minWidth: 0 }}>
                    <PackageBuilderHero builder={activeBuilder} />
                  </Box>
                  <Box style={{ flex: "1.45 1 480px", minWidth: 0 }}>
                    <CompactBuilderContext
                      activeBuilder={activeBuilder}
                      activeFilePath={activeFilePath}
                      generatedBlockPresent={activeBuilderHasGeneratedBlock}
                      analysis={analysis}
                      loading={analysisLoading}
                      error={analysisError}
                      onRevealSourceLine={onRevealSourceLine}
                      onFixDiagnostic={onFixDiagnostic}
                    />
                  </Box>
                </Group>}
                {pendingEditReview && (
                  <PackageEditReviewPanel
                    review={pendingEditReview}
                    onApply={onApplyPendingEditPlan ? () => onApplyPendingEditPlan() : undefined}
                    onDismiss={onDismissPendingEditPlan}
                    onRevealSourceLine={onRevealSourceLine}
                  />
                )}

                <StudioContext.Provider value={integrated ? document : null}>
                <ActiveBuilderSubscriptionContext.Provider
                  key={activeFilePath}
                  value={activeBuilderSubscription}
                >
                  <BuilderSlot {...slotProps("geometry")}>
                    <GeometryBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("code-highlighting")}>
                    <CodeHighlightingBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("xcolor")}>
                    <XcolorBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("fancyhdr")}>
                    <FancyhdrBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("enumitem")}>
                    <EnumitemBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("graphicx")}>
                    <GraphicxBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={debouncedFileContent}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("tables")}>
                    <TableBuilderPanel
                      activeFilePath={activeFilePath}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("math")}>
                    <MathBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={debouncedFileContent}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onReviewEditPlan={stageMathReplacement}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                  <BuilderSlot {...slotProps("siunitx")}>
                    <SiunitxBuilderPanel
                      activeFilePath={activeFilePath}
                      activeFileContent={setupSource}
                      analysis={analysis}
                      onInsertCode={stageSnippet}
                      onApplyBuilderConfiguration={onApplyBuilderConfiguration}
                    />
                  </BuilderSlot>
                </ActiveBuilderSubscriptionContext.Provider>
                </StudioContext.Provider>
                {!NATIVE_BUILDER_IDS.has(activeBuilder.id) && (
                  <Alert variant="light" color="var(--app-accent-color)">
                    {t("packageStudio.nextStepNote", {
                      defaultValue:
                        "Next, attach native forms to these builders and reuse the generated Rust output for insertion.",
                    })}
                  </Alert>
                )}
              </Stack>
            ) : (
              <Paper withBorder p="xl" radius="md">
                <Text c="dimmed" ta="center">
                  {t("packageStudio.empty", {
                    defaultValue: "No package builders are available yet.",
                  })}
                </Text>
              </Paper>
            )}
          </Box>
        </Box>
        </StudioSplit>
      )}
    </Box>
  );
};

const EMPTY_GENERATED_BLOCKS: Array<{ blockId: string; code: string }> = [];

type BuilderActivationBarProps = {
  builderId: string;
  managedPackageIds: string[];
  output: BuilderOutput | null;
  generatedBlocks?: Array<{ blockId: string; code: string }>;
  activeFilePath?: string;
  analysis: LatexPackageAnalysis | null;
  loading?: boolean;
  onApply: (configuration: BuilderConfigurationDraft) => void;
};

const areBuilderActivationBarPropsEqual = (
  prev: BuilderActivationBarProps,
  next: BuilderActivationBarProps,
) => {
  if (
    prev.builderId !== next.builderId ||
    prev.output !== next.output ||
    prev.activeFilePath !== next.activeFilePath ||
    prev.analysis !== next.analysis ||
    Boolean(prev.loading) !== Boolean(next.loading) ||
    prev.onApply !== next.onApply
  ) {
    return false;
  }
  if (prev.managedPackageIds.length !== next.managedPackageIds.length) {
    return false;
  }
  for (let i = 0; i < prev.managedPackageIds.length; i += 1) {
    if (prev.managedPackageIds[i] !== next.managedPackageIds[i]) return false;
  }
  const prevBlocks = prev.generatedBlocks ?? EMPTY_GENERATED_BLOCKS;
  const nextBlocks = next.generatedBlocks ?? EMPTY_GENERATED_BLOCKS;
  if (prevBlocks.length !== nextBlocks.length) return false;
  for (let i = 0; i < prevBlocks.length; i += 1) {
    if (
      prevBlocks[i].blockId !== nextBlocks[i].blockId ||
      prevBlocks[i].code !== nextBlocks[i].code
    ) {
      return false;
    }
  }
  return true;
};

const BuilderActivationBar: React.FC<BuilderActivationBarProps> = React.memo(({
  builderId,
  managedPackageIds,
  output,
  generatedBlocks = EMPTY_GENERATED_BLOCKS,
  activeFilePath,
  analysis,
  loading = false,
  onApply,
}) => {
  const { t } = useTranslation();
  const studio = React.useContext(StudioContext);
  const installed = managedPackageIds.filter((packageId) =>
    analysis?.packages.some((present) =>
      present.toLowerCase() === packageId.toLowerCase(),
    ),
  );
  const enabled = installed.length > 0;
  const canApply = Boolean(activeFilePath && output && !loading);
  if (studio) {
    return <Group justify="space-between" gap="xs">
      <Switch size="sm" checked={Boolean(studio.session.drafts[builderId]?.included)}
        onChange={event => studio.include(builderId, inputChecked(event))}
        label={t("packageStudio.live.include", { defaultValue: "Include in changes" })} />
      {installed.length > 0 && <Text size="xs" c="dimmed">Preamble · {installed.join(", ")}</Text>}
    </Group>;
  }

  const apply = (nextEnabled: boolean) => {
    if (!output || !activeFilePath) return;
    onApply({
      builderId,
      enabled: nextEnabled,
      managedPackageIds,
      requirements: nextEnabled ? output.requirements : [],
      generatedBlocks,
    });
  };

  return (
    <Paper
      withBorder
      p="sm"
      radius="md"
      style={{
        borderColor: enabled
          ? "var(--app-success)"
          : "var(--app-border-color)",
        background: enabled
          ? "color-mix(in srgb, var(--app-success), transparent 88%)"
          : undefined,
      }}
    >
      <Group justify="space-between" gap="md" align="center" wrap="nowrap">
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <Switch
            size="md"
            checked={enabled}
            disabled={!canApply}
            color="var(--app-success)"
            onChange={(event) => {
              const checked = inputChecked(event);
              apply(checked);
            }}
            aria-label={t("packageStudio.activation.toggle", {
              defaultValue: "Use package in current document",
            })}
          />
          <Box style={{ minWidth: 0 }}>
            <Group gap={6} wrap="wrap">
              <Text size="sm" fw={600}>
                {t("packageStudio.activation.title", {
                  defaultValue: "Use in current document",
                })}
              </Text>
              <Badge
                size="xs"
                variant="light"
                color={enabled ? "teal" : "gray"}
              >
                {enabled
                  ? t("packageStudio.activation.active", {
                      defaultValue: "active in preamble",
                    })
                  : t("packageStudio.activation.inactive", {
                      defaultValue: "not in preamble",
                    })}
              </Badge>
              {installed.map((packageId) => (
                <Text
                  key={packageId}
                  size="xs"
                  c="dimmed"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  {packageId}
                </Text>
              ))}
            </Group>
            <Text size="xs" c="dimmed" lineClamp={2}>
              {!activeFilePath
                ? t("packageStudio.activation.openDocument", {
                    defaultValue: "Open a LaTeX document to manage this package.",
                  })
                : t("packageStudio.activation.hint", {
                    defaultValue:
                      "The switch adds or removes the package. Review applies option and setup changes together.",
                  })}
            </Text>
          </Box>
        </Group>
        <Button
          size="xs"
          variant={enabled ? "light" : "filled"}
          color={enabled ? "blue" : "teal"}
          leftSection={<FontAwesomeIcon icon={enabled ? faCheck : faPlus} />}
          disabled={!canApply}
          onClick={() => apply(true)}
          style={{ flexShrink: 0 }}
        >
          {enabled
            ? t("packageStudio.activation.reviewChanges", {
                defaultValue: "Review & apply changes",
              })
            : t("packageStudio.activation.enable", {
                defaultValue: "Enable with these settings",
              })}
        </Button>
      </Group>
    </Paper>
  );
}, areBuilderActivationBarPropsEqual);

type BuilderPresetPanelProps<TRequest extends object> = {
  builderId: string;
  builderName: string;
  currentRequest: TRequest;
  defaultRequest: TRequest;
  requiredPackages: readonly string[];
  onLoadPreset: (request: TRequest) => void;
};

function BuilderPresetPanelBase<TRequest extends object>({
  builderId,
  builderName,
  currentRequest,
  defaultRequest,
  requiredPackages,
  onLoadPreset,
}: BuilderPresetPanelProps<TRequest>) {
  const { t } = useTranslation();
  const [presets, setPresets] = useState<PackagePreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useDraftState<string | null>(
    "selectedPresetId", null,
  );
  const [presetNameDraft, setPresetNameDraft] = useDraftState(
    "presetName",
    `${builderName} preset`,
  );
  const previousPresetId = useRef(selectedPresetId);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [deleteArmedId, setDeleteArmedId] = useState<string | null>(null);
  const normalizedRequiredPackages = useMemo(
    () => uniquePackageIds(requiredPackages),
    [requiredPackages],
  );
  const selectedPreset =
    presets.find((preset) => preset.id === selectedPresetId) ?? null;

  const loadPresets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await listPackagePresets({
        builderId,
        scope: "app",
      });
      setPresets(loaded);
      setSelectedPresetId((current) =>
        current && loaded.some((preset) => preset.id === current)
          ? current
          : loaded[0]?.id ?? null,
      );
    } catch (caught) {
      console.error("Failed to load Package Studio presets:", caught);
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [builderId]);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  useEffect(() => {
    if (selectedPreset && selectedPreset.id !== previousPresetId.current) {
      setPresetNameDraft(selectedPreset.name);
    }
    previousPresetId.current = selectedPresetId;
    setDeleteArmedId(null);
  }, [selectedPreset, selectedPresetId]);

  const saveCurrentPreset = async () => {
    const name = presetNameDraft.trim();
    if (!name) {
      setError(
        t("packageStudio.presets.nameRequired", {
          defaultValue: "Preset name is required.",
        }),
      );
      return;
    }

    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const saved = await savePackagePreset({
        id: selectedPreset?.id ?? null,
        builderId,
        name,
        description: `${builderName} builder request`,
        scope: "app",
        payload: buildBuilderPresetPayload(currentRequest),
        requiredPackages: normalizedRequiredPackages,
      });
      await loadPresets();
      setSelectedPresetId(saved.id);
      setPresetNameDraft(saved.name);
      setStatus(
        t("packageStudio.presets.saved", {
          defaultValue: "Preset saved.",
        }),
      );
    } catch (caught) {
      console.error("Failed to save Package Studio preset:", caught);
      setError(String(caught));
    } finally {
      setSaving(false);
    }
  };

  const loadSelectedPreset = () => {
    if (!selectedPreset) return;
    const payload = extractBuilderPresetRequest(selectedPreset);
    if (!payload) {
      setError(
        t("packageStudio.presets.invalidPayload", {
          defaultValue: "Cannot load this preset.",
        }),
      );
      return;
    }
    onLoadPreset(mergeBuilderPresetRequest(defaultRequest, payload));
    setStatus(
      t("packageStudio.presets.loaded", {
        defaultValue: "Loaded preset into the builder.",
      }),
    );
    setError(null);
  };

  const deleteSelectedPreset = async () => {
    if (!selectedPreset) return;
    if (deleteArmedId !== selectedPreset.id) {
      setDeleteArmedId(selectedPreset.id);
      setStatus(
        t("packageStudio.presets.confirmDelete", {
          defaultValue: "Press delete again to confirm.",
        }),
      );
      return;
    }

    setDeleting(true);
    setError(null);
    setStatus(null);
    try {
      await deletePackagePreset(selectedPreset.id);
      await loadPresets();
      setStatus(
        t("packageStudio.presets.deleted", {
          defaultValue: "Preset deleted.",
        }),
      );
    } catch (caught) {
      console.error("Failed to delete Package Studio preset:", caught);
      setError(String(caught));
    } finally {
      setDeleting(false);
      setDeleteArmedId(null);
    }
  };

  return (
    <Paper withBorder p="xs" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <ThemeIcon size="sm" radius="sm" variant="light" color="violet">
              <FontAwesomeIcon icon={faWandMagicSparkles} />
            </ThemeIcon>
            <Box style={{ minWidth: 0 }}>
              <Group gap={6} wrap="wrap">
                <Text size="sm" fw={600}>
                  {t("packageStudio.presets.title", {
                    defaultValue: "Presets",
                  })}
                </Text>
                <Badge size="xs" variant="light" color="violet">
                  {presets.length}
                </Badge>
                <Badge size="xs" variant="outline" color="var(--app-text-muted)">
                  App
                </Badge>
              </Group>
              <Group gap={5} mt={3}>
                {normalizedRequiredPackages.slice(0, 4).map((packageId) => (
                  <Badge key={packageId} size="xs" variant="dot" color="var(--app-accent-color)">
                    {packageId}
                  </Badge>
                ))}
                {normalizedRequiredPackages.length > 4 && (
                  <Badge size="xs" variant="light" color="var(--app-text-muted)">
                    +{normalizedRequiredPackages.length - 4}
                  </Badge>
                )}
              </Group>
            </Box>
          </Group>
          {loading && <Loader size="xs" />}
        </Group>

        <Group align="flex-end" gap="xs" wrap="wrap">
          <Select
            size="xs"
            label={t("packageStudio.presets.savedPresets", {
              defaultValue: "Saved",
            })}
            placeholder={t("packageStudio.presets.noPresets", {
              defaultValue: "No presets yet",
            })}
            data={presets.map((preset) => ({
              value: preset.id,
              label: preset.name,
            }))}
            value={selectedPresetId}
            onChange={(value) => {
              setSelectedPresetId(value);
              setStatus(null);
              setError(null);
            }}
            searchable
            clearable
            style={{ flex: "1 1 190px" }}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.presets.name", {
              defaultValue: "Name",
            })}
            value={presetNameDraft}
            onChange={(event) => setPresetNameDraft(inputValue(event))}
            style={{ flex: "1.2 1 210px" }}
          />
          <Button
            size="xs"
            color="violet"
            variant="light"
            leftSection={<FontAwesomeIcon icon={selectedPreset ? faPen : faPlus} />}
            loading={saving}
            onClick={() => void saveCurrentPreset()}
          >
            {selectedPreset
              ? t("packageStudio.presets.update", {
                  defaultValue: "Update",
                })
              : t("packageStudio.presets.save", {
                  defaultValue: "Save",
                })}
          </Button>
          <Button
            size="xs"
            variant="light"
            color="var(--app-accent-color)"
            leftSection={<FontAwesomeIcon icon={faCheck} />}
            disabled={!selectedPreset}
            onClick={loadSelectedPreset}
          >
            {t("packageStudio.presets.load", {
              defaultValue: "Load",
            })}
          </Button>
          <Button
            size="xs"
            variant={deleteArmedId === selectedPreset?.id ? "filled" : "subtle"}
            color="var(--app-danger)"
            leftSection={<FontAwesomeIcon icon={faTrash} />}
            disabled={!selectedPreset}
            loading={deleting}
            onClick={() => void deleteSelectedPreset()}
          >
            {deleteArmedId === selectedPreset?.id
              ? t("packageStudio.presets.confirm", {
                  defaultValue: "Confirm",
                })
              : t("packageStudio.presets.delete", {
                  defaultValue: "Delete",
                })}
          </Button>
        </Group>

        {(error || status) && (
          <Text
            size="xs"
            c={error ? "red" : "dimmed"}
            lineClamp={2}
            role={error ? "alert" : "status"}
          >
            {error || status}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

const BuilderPresetPanel = React.memo(
  BuilderPresetPanelBase,
  (prev, next) => {
    if (
      prev.builderId !== next.builderId ||
      prev.builderName !== next.builderName ||
      prev.currentRequest !== next.currentRequest ||
      prev.defaultRequest !== next.defaultRequest ||
      prev.onLoadPreset !== next.onLoadPreset
    ) {
      return false;
    }
    if (prev.requiredPackages.length !== next.requiredPackages.length) {
      return false;
    }
    for (let i = 0; i < prev.requiredPackages.length; i += 1) {
      if (prev.requiredPackages[i] !== next.requiredPackages[i]) return false;
    }
    return true;
  },
) as typeof BuilderPresetPanelBase;

type NumericGeometryKey =
  | "marginTop"
  | "marginBottom"
  | "marginLeft"
  | "marginRight"
  | "columnSep"
  | "marginSep"
  | "marginWidth"
  | "headHeight"
  | "headSep"
  | "footSkip"
  | "bindingOffset"
  | "hOffset"
  | "vOffset";

const GeometryBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_GEOMETRY_REQUEST,
  );
  const { options: geometryOptions } = useBuilderOptions("geometry");
  const geometryOptionByName = useMemo(
    () => new Map(geometryOptions.map((item) => [item.option, item])),
    [geometryOptions],
  );
  const geometryOption = (option: string) => geometryOptionByName.get(option);

  useActiveDocumentImport(
    "geometry",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importGeometry(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          importRequest((current) => ({
            ...current,
            ...imported,
          }));
        })
        .catch((caught) => {
          console.error("Failed to import geometry setup:", caught);
          throw caught;
        });
    },
  );

  useEffect(() => {
    if (!activeFilePath || !analysis || activeFileContent) return;
    const declaration = analysis.declarations.find(
      (item) =>
        (item.kind === "usePackage" || item.kind === "requirePackage") &&
        item.name.toLowerCase() === "geometry",
    );
    if (!declaration) return;
    importRequest((current) =>
      hydrateGeometryFromOptions(current, declaration.options),
    );
  }, [activeFilePath, activeFileContent, analysis]);

  const { output, loading, error } = useDebouncedGenerate(
    generateGeometry,
    request,
    "Failed to generate geometry package code:",
  );

  const updateNumber =
    (key: NumericGeometryKey) => (value: string | number) => {
      setRequest((current) => {
        const numeric =
          typeof value === "number" ? value : Number.parseFloat(value);
        return {
          ...current,
          [key]: Number.isFinite(numeric) ? numeric : current[key],
        };
      });
    };

  const updateBoolean =
    (key: keyof Pick<
      GeometryBuilderRequest,
      "marginNotes" | "includeMp" | "includeHead" | "includeFoot"
    >) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const checked = inputChecked(event);
      setRequest((current) => ({
        ...current,
        [key]: checked,
      }));
    };

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="indigo">
                <FontAwesomeIcon icon={faLayerGroup} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.geometry.title", {
                  defaultValue: "Geometry builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.geometry.description", {
                defaultValue:
                  "Configure page size and margins in the preamble.",
              })}
            </Text>
          </Box>
          <Group gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={() => setRequest(DEFAULT_GEOMETRY_REQUEST)}
            >
              {t("packageStudio.reset", { defaultValue: "Reset" })}
            </Button>
          </Group>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        <BuilderActivationBar
          builderId="geometry"
          managedPackageIds={["geometry"]}
          output={output}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <details className="studio-presets">
          <summary>{t("packageStudio.presets.title", { defaultValue: "Presets" })}</summary>
        <BuilderPresetPanel
          builderId="geometry"
          builderName="Geometry"
          currentRequest={request}
          defaultRequest={DEFAULT_GEOMETRY_REQUEST}
          requiredPackages={requiredPackagesFromOutput(output, ["geometry"])}
          onLoadPreset={setRequest}
        />
        </details>

        <Group align="stretch" gap="md" style={{ minHeight: 0 }}>
          <Box style={{ flex: 1.15, minWidth: 360 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="xs">
                    <NumberInput
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.top", {
                            defaultValue: "Top margin (cm)",
                          })}
                          descriptor={geometryOption("top")}
                        />
                      }
                      min={0}
                      step={0.1}
                      value={request.marginTop}
                      onChange={updateNumber("marginTop")}
                    />
                    <NumberInput
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.bottom", {
                            defaultValue: "Bottom margin (cm)",
                          })}
                          descriptor={geometryOption("bottom")}
                        />
                      }
                      min={0}
                      step={0.1}
                      value={request.marginBottom}
                      onChange={updateNumber("marginBottom")}
                    />
                    <NumberInput
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.left", {
                            defaultValue: "Left margin (cm)",
                          })}
                          descriptor={geometryOption("left")}
                        />
                      }
                      min={0}
                      step={0.1}
                      value={request.marginLeft}
                      onChange={updateNumber("marginLeft")}
                    />
                    <NumberInput
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.right", {
                            defaultValue: "Right margin (cm)",
                          })}
                          descriptor={geometryOption("right")}
                        />
                      }
                      min={0}
                      step={0.1}
                      value={request.marginRight}
                      onChange={updateNumber("marginRight")}
                    />
                  </SimpleGrid>
                </Stack>
              </Paper>

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="sm">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.geometry.columns", {
                        defaultValue: "Columns and sidedness",
                      })}
                    </Text>
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.geometry.columnMode", {
                        defaultValue: "Column mode",
                      })}
                      data={[
                        { value: "one", label: "One column" },
                        { value: "two", label: "Two columns" },
                      ]}
                      value={request.columns}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setRequest((current) => ({
                          ...current,
                          columns: value || "one",
                        }));
                      }}
                    />
                    <NumberInput
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.columnSep", {
                            defaultValue: "Column separation (cm)",
                          })}
                          descriptor={geometryOption("columnsep")}
                        />
                      }
                      min={0}
                      step={0.1}
                      disabled={request.columns !== "two"}
                      value={request.columnSep}
                      onChange={updateNumber("columnSep")}
                    />
                    <NativeSelect
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.geometry.sidedness", {
                            defaultValue: "Sidedness",
                          })}
                          descriptor={geometryOption("asymmetric")}
                        />
                      }
                      data={[
                        { value: "oneside", label: "One-sided" },
                        { value: "twoside", label: "Two-sided (document class)" },
                        { value: "asymmetric", label: "Asymmetric" },
                      ]}
                      value={request.sidedness}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setRequest((current) => ({
                          ...current,
                          sidedness: value || "oneside",
                        }));
                      }}
                    />
                    {request.sidedness === "twoside" && (
                      <Alert variant="light" color="var(--app-accent-color)">
                        <Text size="xs">
                          {t("packageStudio.geometry.twosideHint", {
                            defaultValue:
                              "Two-sided layout is a document-class option. Package Studio detects it here, but the geometry package edit will not add or remove \\documentclass[twoside].",
                          })}
                        </Text>
                      </Alert>
                    )}
                    {request.sidedness === "asymmetric" && (
                      <Alert variant="light" color="violet">
                        <Text size="xs">
                          {t("packageStudio.geometry.asymmetricHint", {
                            defaultValue:
                              "Asymmetric is a geometry option, so the reviewed package edit includes it.",
                          })}
                        </Text>
                      </Alert>
                    )}
                  </Stack>
                </Paper>

                <Paper withBorder p="sm" radius="md">
                  <Stack gap="sm">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.geometry.marginNotes", {
                        defaultValue: "Margin notes",
                      })}
                    </Text>
                    <Switch
                      size="sm"
                      label={t("packageStudio.geometry.enableMarginNotes", {
                        defaultValue: "Reserve margin note space",
                      })}
                      checked={request.marginNotes}
                      onChange={updateBoolean("marginNotes")}
                    />
                    <SimpleGrid cols={2} spacing="xs">
                      <NumberInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.geometry.marginSep", {
                              defaultValue: "Separation (cm)",
                            })}
                            descriptor={geometryOption("marginparsep")}
                          />
                        }
                        min={0}
                        step={0.1}
                        disabled={!request.marginNotes}
                        value={request.marginSep}
                        onChange={updateNumber("marginSep")}
                      />
                      <NumberInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.geometry.marginWidth", {
                              defaultValue: "Width (cm)",
                            })}
                            descriptor={geometryOption("marginparwidth")}
                          />
                        }
                        min={0}
                        step={0.1}
                        disabled={!request.marginNotes}
                        value={request.marginWidth}
                        onChange={updateNumber("marginWidth")}
                      />
                    </SimpleGrid>
                    <Switch
                      size="sm"
                      label={
                        <OptionControlLabel
                          label="includemp"
                          descriptor={geometryOption("includemp")}
                        />
                      }
                      disabled={!request.marginNotes}
                      checked={request.includeMp}
                      onChange={updateBoolean("includeMp")}
                    />
                  </Stack>
                </Paper>
              </SimpleGrid>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Text size="sm" fw={600}>
                    {t("packageStudio.geometry.headerFooterOffsets", {
                      defaultValue: "Header, footer, and offsets",
                    })}
                  </Text>
                  <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="xs">
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="headheight (cm)" descriptor={geometryOption("headheight")} />}
                      min={0}
                      step={0.1}
                      value={request.headHeight}
                      onChange={updateNumber("headHeight")}
                    />
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="headsep (cm)" descriptor={geometryOption("headsep")} />}
                      min={0}
                      step={0.1}
                      value={request.headSep}
                      onChange={updateNumber("headSep")}
                    />
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="footskip (cm)" descriptor={geometryOption("footskip")} />}
                      min={0}
                      step={0.1}
                      value={request.footSkip}
                      onChange={updateNumber("footSkip")}
                    />
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="bindingoffset (cm)" descriptor={geometryOption("bindingoffset")} />}
                      min={0}
                      step={0.1}
                      value={request.bindingOffset}
                      onChange={updateNumber("bindingOffset")}
                    />
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="hoffset (cm)" descriptor={geometryOption("hoffset")} />}
                      step={0.1}
                      value={request.hOffset}
                      onChange={updateNumber("hOffset")}
                    />
                    <NumberInput
                      size="xs"
                      label={<OptionControlLabel label="voffset (cm)" descriptor={geometryOption("voffset")} />}
                      step={0.1}
                      value={request.vOffset}
                      onChange={updateNumber("vOffset")}
                    />
                  </SimpleGrid>
                  <Group gap="md">
                    <Switch
                      size="sm"
                      label={<OptionControlLabel label="includehead" descriptor={geometryOption("includehead")} />}
                      checked={request.includeHead}
                      onChange={updateBoolean("includeHead")}
                    />
                    <Switch
                      size="sm"
                      label={<OptionControlLabel label="includefoot" descriptor={geometryOption("includefoot")} />}
                      checked={request.includeFoot}
                      onChange={updateBoolean("includeFoot")}
                    />
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 360, minWidth: 320 }}>
            <Stack gap="md" h="100%">
              <GeometryPagePreview request={request} />
              <Paper className="studio-local-output" withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.generatedCode", {
                        defaultValue: "Generated code",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="indigo">
                      Rust
                    </Badge>
                  </Group>
                  <Textarea
                    readOnly
                    autosize
                    minRows={4}
                    maxRows={8}
                    aria-label={t("packageStudio.generatedCode", {
                      defaultValue: "Generated code",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  {output?.requirements.length ? (
                    <Group gap={6}>
                      {output.requirements.map((requirement) => (
                        <Badge
                          key={requirement.packageId}
                          size="xs"
                          variant="outline"
                          color="var(--app-text-muted)"
                        >
                          {requirement.packageId} ·{" "}
                          {requirement.options.length} options
                        </Badge>
                      ))}
                    </Group>
                  ) : (
                    <Text size="xs" c="dimmed">
                      {t("packageStudio.noPackageOutput", {
                        defaultValue: "Package output disabled.",
                      })}
                    </Text>
                  )}
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const GeometryPagePreview: React.FC<{ request: GeometryBuilderRequest }> = React.memo(({
  request,
}) => {
  const maxMargin = Math.max(
    request.marginTop,
    request.marginBottom,
    request.marginLeft,
    request.marginRight,
    0.1,
  );
  const scale = 22 / Math.max(maxMargin, 2.5);
  const pagePadding = {
    paddingTop: `${Math.max(8, request.marginTop * scale)}px`,
    paddingBottom: `${Math.max(8, request.marginBottom * scale)}px`,
    paddingLeft: `${Math.max(8, request.marginLeft * scale)}px`,
    paddingRight: `${Math.max(8, request.marginRight * scale)}px`,
  };

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Live layout sketch
          </Text>
          <Badge size="xs" variant="light" color="var(--app-text-muted)">
            instant
          </Badge>
        </Group>
        <Box
          style={{
            height: 250,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            background: "var(--app-panel-bg)",
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <Box
            style={{
              width: 150,
              height: 218,
              background: request.enabled
                ? "var(--mantine-color-gray-0)"
                : "var(--mantine-color-gray-3)",
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.35)",
              ...pagePadding,
              transition: "padding 120ms ease",
            }}
          >
            <Box
              style={{
                height: "100%",
                border: "1px dashed var(--app-accent-color)",
                background:
                  "linear-gradient(180deg, color-mix(in srgb, var(--app-accent-color) 12%, transparent), color-mix(in srgb, var(--app-accent-color) 4%, transparent))",
                display: "grid",
                gridTemplateColumns:
                  request.columns === "two" ? "1fr 1fr" : "1fr",
                gap: request.columns === "two" ? request.columnSep * 7 : 0,
                padding: 6,
              }}
            >
              <Box
                style={{
                  borderRadius: 3,
                  background: "color-mix(in srgb, var(--app-accent-color) 25%, transparent)",
                }}
              />
              {request.columns === "two" && (
                <Box
                  style={{
                    borderRadius: 3,
                    background: "color-mix(in srgb, var(--app-accent-color) 25%, transparent)",
                  }}
                />
              )}
            </Box>
          </Box>
        </Box>
      </Stack>
    </Paper>
  );
});

const GraphicxBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onInsertCode,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_GRAPHICX_REQUEST,
  );
  const [importError, setImportError] = useState<string | null>(null);

  const importFromDocument = async () => {
    if (!activeFileContent) return;
    try {
      const imported = await importGraphicx(activeFileContent);
      setRequest((current) => ({
        ...current,
        ...imported,
      }));
    } catch (caught) {
      console.error("Failed to import graphicx snippet:", caught);
      setImportError(String(caught));
    }
  };

  useActiveDocumentImport(
    "graphicx",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importGraphicx(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          importRequest((current) => ({
            ...current,
            ...imported,
          }));
        })
        .catch((caught) => {
          console.error("Failed to import graphicx snippet:", caught);
          throw caught;
        });
    },
  );

  const {
    output,
    loading,
    error: generateError,
  } = useDebouncedGenerate(
    generateGraphicx,
    request,
    "Failed to generate graphicx snippet:",
  );
  const error = importError || generateError;

  const updateText =
    (key: keyof Pick<
      GraphicxBuilderRequest,
      "filePath" | "width" | "height" | "caption" | "label"
    >) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = inputValue(event);
      setRequest((current) => ({ ...current, [key]: value }));
    };

  const updateNumber =
    (key: "scale" | "angle") => (value: string | number) => {
      const numeric =
        typeof value === "number" ? value : Number.parseFloat(value);
      setRequest((current) => ({
        ...current,
        [key]: Number.isFinite(numeric) ? numeric : null,
      }));
    };

  const updateBoolean =
    (key: keyof Pick<
      GraphicxBuilderRequest,
      "keepAspectRatio" | "useFigure" | "center"
    >) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const checked = inputChecked(event);
      setRequest((current) => ({ ...current, [key]: checked }));
    };

  const handleBrowseImage = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "LaTeX graphics",
            extensions: ["png", "jpg", "jpeg", "pdf", "eps", "svg"],
          },
        ],
      });

      if (selected && typeof selected === "string") {
        setRequest((current) => ({
          ...current,
          filePath: selected.replace(/\\/g, "/"),
        }));
      }
    } catch (caught) {
      console.error("Failed to open graphicx image dialog:", caught);
      setImportError(String(caught));
    }
  };

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-warning)">
                <FontAwesomeIcon icon={faImage} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.graphicx.title", {
                  defaultValue: "Graphicx figure builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.graphicx.description", {
                defaultValue:
                  "Generate includegraphics commands, optional figure wrappers, and the graphicx package requirement.",
              })}
            </Text>
          </Box>
          <Group gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={() => setRequest(DEFAULT_GRAPHICX_REQUEST)}
            >
              {t("packageStudio.reset", { defaultValue: "Reset" })}
            </Button>
            <Button
              size="xs"
              variant="light"
              color="var(--app-warning)"
              disabled={!activeFileContent}
              onClick={() => void importFromDocument()}
            >
              {t("packageStudio.importFromDocument", {
                defaultValue: "Import from document",
              })}
            </Button>
          </Group>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        <BuilderActivationBar
          builderId="graphicx"
          managedPackageIds={["graphicx"]}
          output={output}
          generatedBlocks={[]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1.15, minWidth: 420 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Text size="sm" fw={600}>
                    {t("packageStudio.graphicx.source", {
                      defaultValue: "Image source",
                    })}
                  </Text>
                  <Group align="flex-end" gap="xs" wrap="nowrap">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.graphicx.filePath", {
                        defaultValue: "File path",
                      })}
                      placeholder="figures/diagram.pdf"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={request.filePath}
                      onChange={updateText("filePath")}
                      style={{ flex: 1 }}
                    />
                    <Button
                      size="xs"
                      variant="light"
                      color="var(--app-warning)"
                      leftSection={<FontAwesomeIcon icon={faFolderOpen} />}
                      onClick={handleBrowseImage}
                    >
                      {t("packageStudio.graphicx.browse", {
                        defaultValue: "Browse",
                      })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.graphicx.dimensions", {
                        defaultValue: "Dimensions and transform",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="var(--app-warning)">
                      \\includegraphics
                    </Badge>
                  </Group>
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <Group gap="xs" align="flex-end" wrap="nowrap">
                      <TextInput
                        size="xs"
                        label={t("packageStudio.graphicx.width", {
                          defaultValue: "Width",
                        })}
                        value={request.width}
                        onChange={updateText("width")}
                        style={{ flex: 1 }}
                      />
                      <NativeSelect
                        size="xs"
                        label={t("packageStudio.graphicx.unit", {
                          defaultValue: "Unit",
                        })}
                        data={GRAPHICX_WIDTH_UNITS}
                        value={request.widthUnit}
                        onChange={(event) => {
                          const value = inputValue(event);
                          setRequest((current) => ({
                            ...current,
                            widthUnit: value || "\\textwidth",
                          }));
                        }}
                        w={130}
                      />
                    </Group>
                    <Group gap="xs" align="flex-end" wrap="nowrap">
                      <TextInput
                        size="xs"
                        label={t("packageStudio.graphicx.height", {
                          defaultValue: "Height",
                        })}
                        value={request.height}
                        onChange={updateText("height")}
                        style={{ flex: 1 }}
                      />
                      <NativeSelect
                        size="xs"
                        label={t("packageStudio.graphicx.unit", {
                          defaultValue: "Unit",
                        })}
                        data={GRAPHICX_HEIGHT_UNITS}
                        value={request.heightUnit}
                        onChange={(event) => {
                          const value = inputValue(event);
                          setRequest((current) => ({
                            ...current,
                            heightUnit: value || "cm",
                          }));
                        }}
                        w={130}
                      />
                    </Group>
                    <NumberInput
                      size="xs"
                      label={t("packageStudio.graphicx.scale", {
                        defaultValue: "Scale",
                      })}
                      min={0}
                      step={0.1}
                      value={request.scale ?? ""}
                      onChange={updateNumber("scale")}
                    />
                    <NumberInput
                      size="xs"
                      label={t("packageStudio.graphicx.angle", {
                        defaultValue: "Angle",
                      })}
                      step={1}
                      value={request.angle ?? ""}
                      onChange={updateNumber("angle")}
                    />
                  </SimpleGrid>
                  <Switch
                    size="sm"
                    label={t("packageStudio.graphicx.keepAspectRatio", {
                      defaultValue: "Keep aspect ratio when width or height is set",
                    })}
                    checked={request.keepAspectRatio}
                    onChange={updateBoolean("keepAspectRatio")}
                  />
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.graphicx.figureWrapper", {
                        defaultValue: "Figure wrapper",
                      })}
                    </Text>
                    <Switch
                      size="sm"
                      checked={request.useFigure}
                      onChange={updateBoolean("useFigure")}
                    />
                  </Group>
                  {request.useFigure && (
                    <>
                      <Group gap="md">
                        <Switch
                          size="sm"
                          label={t("packageStudio.graphicx.centering", {
                            defaultValue: "Centering",
                          })}
                          checked={request.center}
                          onChange={updateBoolean("center")}
                        />
                        <NativeSelect
                          size="xs"
                          label={t("packageStudio.graphicx.placement", {
                            defaultValue: "Placement",
                          })}
                          data={GRAPHICX_PLACEMENTS}
                          value={request.placement}
                          onChange={(event) => {
                            const value = inputValue(event);
                            setRequest((current) => ({
                              ...current,
                              placement: value || "ht",
                            }));
                          }}
                          w={220}
                        />
                      </Group>
                      <TextInput
                        size="xs"
                        label={t("packageStudio.graphicx.caption", {
                          defaultValue: "Caption",
                        })}
                        value={request.caption}
                        onChange={updateText("caption")}
                      />
                      <TextInput
                        size="xs"
                        label={t("packageStudio.graphicx.label", {
                          defaultValue: "Label",
                        })}
                        placeholder="fig:my_image"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={request.label}
                        onChange={updateText("label")}
                      />
                    </>
                  )}
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 330 }}>
            <Stack gap="md">
              <GraphicxPreview request={request} />
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.graphicx.generatedSnippet", {
                        defaultValue: "Generated body snippet",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="var(--app-warning)">
                      Rust
                    </Badge>
                  </Group>
                  <Textarea
                    className="studio-local-output"
                    readOnly
                    autosize
                    minRows={8}
                    maxRows={16}
                    aria-label={t("packageStudio.graphicx.generatedSnippet", {
                      defaultValue: "Generated body snippet",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  <Group justify="space-between">
                    <Group gap={6}>
                      {output?.requirements.map((requirement) => (
                        <Badge
                          key={requirement.packageId}
                          size="xs"
                          variant="outline"
                          color="var(--app-text-muted)"
                        >
                          {requirement.packageId}
                        </Badge>
                      ))}
                    </Group>
                    <Button
                      size="xs"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      disabled={!output?.code.trim()}
                      onClick={() => output?.code && onInsertCode(output.code)}
                    >
                      {t("packageStudio.live.stage", {
                        defaultValue: "Preview insertion",
                      })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const TableGridCell: React.FC<{
  rowIndex: number;
  columnIndex: number;
  value: string;
  rowSpan: number;
  colSpan: number;
  isActive: boolean;
  isSelected: boolean;
  bold: boolean;
  italic: boolean;
  backgroundColor: string;
  textColor: string;
  textAlign: "left" | "center" | "right";
  onMouseDownCell: (row: number, column: number, shiftKey: boolean) => void;
  onMouseEnterCell: (row: number, column: number) => void;
  onFocusCell: (row: number, column: number) => void;
  onChangeCell: (row: number, column: number, value: string) => void;
}> = React.memo(({
  rowIndex,
  columnIndex,
  value,
  rowSpan,
  colSpan,
  isActive,
  isSelected,
  bold,
  italic,
  backgroundColor,
  textColor,
  textAlign,
  onMouseDownCell,
  onMouseEnterCell,
  onFocusCell,
  onChangeCell,
}) => {
  const inputStyles = useMemo(
    () => ({
      wrapper: {
        gridColumn: `span ${colSpan}`,
        gridRow: `span ${rowSpan}`,
      },
      input: {
        height: rowSpan > 1 ? "100%" : undefined,
        minHeight: rowSpan > 1 ? 36 * rowSpan : undefined,
        borderColor: isActive
          ? "var(--app-accent-color)"
          : isSelected
            ? "var(--app-accent-color)"
            : undefined,
        backgroundColor: isSelected
          ? "color-mix(in srgb, var(--app-accent-color), transparent 82%)"
          : backgroundColor || undefined,
        color: textColor || undefined,
        fontWeight: bold || rowIndex === 0 ? 700 : 400,
        fontStyle: italic ? "italic" : undefined,
        textAlign,
      },
    }),
    [
      backgroundColor,
      bold,
      colSpan,
      isActive,
      isSelected,
      italic,
      rowIndex,
      rowSpan,
      textAlign,
      textColor,
    ],
  );

  // The input wrapper itself is the grid cell. No label or error wrappers
  // are needed when restoring up to 1,000 individually aria-labelled inputs.
  return (
    <Input
      size="xs"
      aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}`}
      value={value}
      wrapperProps={{
        onMouseDown: (event) =>
          onMouseDownCell(rowIndex, columnIndex, event.shiftKey),
        onMouseEnter: () => onMouseEnterCell(rowIndex, columnIndex),
      }}
      onFocus={() => onFocusCell(rowIndex, columnIndex)}
      onChange={(event) =>
        onChangeCell(rowIndex, columnIndex, inputValue(event))
      }
      styles={inputStyles}
    />
  );
});

/**
 * Provides a memo boundary per grid row. Cell edits rebuild only the edited
 * row's array inside `request`, so untouched rows keep their props and skip
 * re-creating cell elements on every keystroke. This component renders a
 * fragment so the cells stay direct children of the CSS grid.
 */
const TableGridRow: React.FC<{
  rowIndex: number;
  cells: readonly string[];
  styles?: readonly TableCellStyle[];
  spans?: readonly TableCellSpan[];
  columnAlignments: readonly string[];
  activeColumn: number;
  minColumn: number;
  maxColumn: number;
  onMouseDownCell: (row: number, column: number, shiftKey: boolean) => void;
  onMouseEnterCell: (row: number, column: number) => void;
  onFocusCell: (row: number, column: number) => void;
  onChangeCell: (row: number, column: number, value: string) => void;
}> = React.memo(
  ({
    rowIndex,
    cells,
    styles,
    spans,
    columnAlignments,
    activeColumn,
    minColumn,
    maxColumn,
    onMouseDownCell,
    onMouseEnterCell,
    onFocusCell,
    onChangeCell,
  }) => (
    <>
      {cells.map((cell, columnIndex) => {
        const span = spans?.[columnIndex] ?? {
          rowSpan: 1,
          colSpan: 1,
          hidden: false,
        };
        if (span.hidden) return null;
        const cellStyle = styles?.[columnIndex];
        const selected = columnIndex >= minColumn && columnIndex <= maxColumn;
        return (
          <TableGridCell
            key={`${rowIndex}-${columnIndex}`}
            rowIndex={rowIndex}
            columnIndex={columnIndex}
            value={cell}
            rowSpan={span.rowSpan}
            colSpan={span.colSpan}
            isActive={activeColumn === columnIndex}
            isSelected={selected}
            bold={Boolean(cellStyle?.bold)}
            italic={Boolean(cellStyle?.italic)}
            backgroundColor={cellStyle?.backgroundColor ?? ""}
            textColor={cellStyle?.textColor ?? ""}
            textAlign={tableCssAlign(
              cellStyle?.alignment || columnAlignments[columnIndex],
            )}
            onMouseDownCell={onMouseDownCell}
            onMouseEnterCell={onMouseEnterCell}
            onFocusCell={onFocusCell}
            onChangeCell={onChangeCell}
          />
        );
      })}
    </>
  ),
);

const TABLE_CELL_ALIGNMENT_OPTIONS = [
  { value: AUTO_OPTION_VALUE, label: "Cell auto" },
  { value: "l", label: "Left" },
  { value: "c", label: "Center" },
  { value: "r", label: "Right" },
];

const TABLE_CELL_VERTICAL_ALIGNMENT_OPTIONS = [
  { value: AUTO_OPTION_VALUE, label: "V auto" },
  { value: "t", label: "Top" },
  { value: "m", label: "Middle" },
  { value: "b", label: "Bottom" },
];

const TableImportCard: React.FC<{
  tableImportText: string;
  tableImportSummary: string;
  onChangeText: (text: string) => void;
  onImport: () => void;
}> = React.memo(({
  tableImportText,
  tableImportSummary,
  onChangeText,
  onImport,
}) => (
  <Paper withBorder p="sm" radius="md">
    <Stack gap="xs">
      <Group justify="space-between" align="center">
        <div>
          <Text size="sm" fw={600}>
            Paste spreadsheet data
          </Text>
          <Text size="xs" c="dimmed">
            Comma-separated, semicolon-separated, or tab-separated cells from
            LibreOffice or Excel.
          </Text>
        </div>
        <Badge size="xs" variant="light" color="cyan">
          CSV · TSV
        </Badge>
      </Group>
      <Textarea
        size="xs"
        aria-label="Paste CSV or spreadsheet data"
        placeholder={"Name\tValue\tNote\nA\t1\tFirst row"}
        value={tableImportText}
        onChange={(event) => onChangeText(inputValue(event))}
        autosize
        minRows={3}
        maxRows={6}
        styles={{
          input: {
            fontFamily:
              "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            fontSize: 12,
          },
        }}
      />
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text
          size="xs"
          c="dimmed"
          role={tableImportSummary ? "status" : undefined}
        >
          {tableImportSummary ||
            "Import replaces the grid and resets cell styling and spans."}
        </Text>
        <Button
          size="xs"
          variant="light"
          color="cyan"
          leftSection={<FontAwesomeIcon icon={faFileImport} />}
          disabled={!tableImportText.trim()}
          onClick={onImport}
        >
          Import grid
        </Button>
      </Group>
    </Stack>
  </Paper>
));

// The panel survives the grid and preview DOM. Keep their scroll offsets
// independently, without rendering the panel on every scroll event.
function useTableScroll() {
  const left = useRef(0);
  return useMemo(() => ({
    ref: (node: HTMLDivElement | null) => {
      if (node && left.current) node.scrollLeft = left.current;
    },
    onScroll: (event: React.UIEvent<HTMLDivElement>) => {
      left.current = event.currentTarget.scrollLeft;
    },
  }), []);
}

const TableBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  analysis,
  onInsertCode,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest] = useDraftState(
    "request", DEFAULT_TABLE_REQUEST,
  );
  const [activeCell, setActiveCell] = useDraftState("activeCell", { row: 0, column: 0 });
  const gridScroll = useTableScroll();
  const previewScroll = useTableScroll();
  // Drag state is read only by event handlers. Keep the cell callbacks stable.
  const isSelectingCells = useRef(false);
  const [selection, setSelection] = useDraftState("selection", {
    startRow: 0,
    startColumn: 0,
    endRow: 0,
    endColumn: 0,
  });
  const [tableColor, setTableColor] = useDraftState("tableColor", "#fff3bf");
  const [tableImportText, setTableImportText] = useDraftState("importText", "");
  const [tableImportSummary, setTableImportSummary] = useDraftState("importSummary", "");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const copyResetTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    },
    [],
  );

  const handleCopySnippet = async () => {
    if (!output?.code) return;
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(output.code);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopyState("idle");
      copyResetTimerRef.current = null;
    }, 2000);
  };

  const { output, loading, error } = useDebouncedGenerate(
    generateTable,
    request,
    "Failed to generate table snippet:",
  );

  const handleImportTextChange = useCallback((value: string) => {
    setTableImportText(value);
    setTableImportSummary("");
  }, []);

  const resizeGrid = (rows: number, columns: number) => {
    const nextRows = Math.max(1, Math.min(MAX_TABLE_ROWS, rows));
    const nextColumns = Math.max(1, Math.min(MAX_TABLE_COLUMNS, columns));
    setRequest((current) => {
      const cells = Array.from({ length: nextRows }, (_, rowIndex) =>
        Array.from(
          { length: nextColumns },
          (_, columnIndex) => current.cells[rowIndex]?.[columnIndex] ?? "",
        ),
      );
      const cellStyles = Array.from({ length: nextRows }, (_, rowIndex) =>
        Array.from(
          { length: nextColumns },
          (_, columnIndex) =>
            current.cellStyles[rowIndex]?.[columnIndex] ??
            createDefaultTableCellStyle(),
        ),
      );
      const cellSpans = Array.from({ length: nextRows }, (_, rowIndex) =>
        Array.from(
          { length: nextColumns },
          (_, columnIndex) =>
            current.cellSpans[rowIndex]?.[columnIndex] ??
            createDefaultTableCellSpan(),
        ),
      );
      const columnAlignments = Array.from(
        { length: nextColumns },
        (_, index) => current.columnAlignments[index] ?? "c",
      );
      const columnWeights = Array.from(
        { length: nextColumns },
        (_, index) => current.columnWeights?.[index] ?? "",
      );
      return {
        ...current,
        rows: nextRows,
        columns: nextColumns,
        cells,
        cellStyles,
        cellSpans,
        columnAlignments,
        columnWeights,
      };
    });
    setActiveCell((current) => ({
      row: Math.min(current.row, nextRows - 1),
      column: Math.min(current.column, nextColumns - 1),
    }));
    setSelection((current) => ({
      startRow: Math.min(current.startRow, nextRows - 1),
      startColumn: Math.min(current.startColumn, nextColumns - 1),
      endRow: Math.min(current.endRow, nextRows - 1),
      endColumn: Math.min(current.endColumn, nextColumns - 1),
    }));
  };

  const focusTableCell = useCallback((row: number, column: number) => {
    setActiveCell({ row, column });
    setSelection({
      startRow: row,
      startColumn: column,
      endRow: row,
      endColumn: column,
    });
  }, []);

  const insertTableRow = () => {
    const insertIndex = Math.min(request.rows, activeCell.row + 1);
    setRequest((current) => {
      if (current.rows >= MAX_TABLE_ROWS) return current;
      const nextRows = current.rows + 1;
      const shouldResetSpans = hasMergedTableCells(current.cellSpans);
      return {
        ...current,
        rows: nextRows,
        cells: [
          ...current.cells.slice(0, insertIndex),
          Array.from({ length: current.columns }, () => ""),
          ...current.cells.slice(insertIndex),
        ],
        cellStyles: [
          ...current.cellStyles.slice(0, insertIndex),
          createDefaultTableStyleRow(current.columns),
          ...current.cellStyles.slice(insertIndex),
        ],
        cellSpans: shouldResetSpans
          ? createDefaultTableSpanGrid(nextRows, current.columns)
          : [
              ...current.cellSpans.slice(0, insertIndex),
              createDefaultTableSpanRow(current.columns),
              ...current.cellSpans.slice(insertIndex),
            ],
      };
    });
    focusTableCell(insertIndex, activeCell.column);
  };

  const insertTableColumn = () => {
    const insertIndex = Math.min(request.columns, activeCell.column + 1);
    setRequest((current) => {
      if (current.columns >= MAX_TABLE_COLUMNS) return current;
      const nextColumns = current.columns + 1;
      const shouldResetSpans = hasMergedTableCells(current.cellSpans);
      return {
        ...current,
        columns: nextColumns,
        cells: current.cells.map((row) => [
          ...row.slice(0, insertIndex),
          "",
          ...row.slice(insertIndex),
        ]),
        cellStyles: current.cellStyles.map((row) => [
          ...row.slice(0, insertIndex),
          createDefaultTableCellStyle(),
          ...row.slice(insertIndex),
        ]),
        cellSpans: shouldResetSpans
          ? createDefaultTableSpanGrid(current.rows, nextColumns)
          : current.cellSpans.map((row) => [
              ...row.slice(0, insertIndex),
              createDefaultTableCellSpan(),
              ...row.slice(insertIndex),
            ]),
        columnAlignments: [
          ...current.columnAlignments.slice(0, insertIndex),
          current.columnAlignments[activeCell.column] ?? "c",
          ...current.columnAlignments.slice(insertIndex),
        ],
        columnWeights: [
          ...(current.columnWeights ?? []).slice(0, insertIndex),
          "",
          ...(current.columnWeights ?? []).slice(insertIndex),
        ],
      };
    });
    focusTableCell(activeCell.row, insertIndex);
  };

  const removeActiveTableRow = () => {
    if (request.rows <= 1) return;
    const removeIndex = Math.min(activeCell.row, request.rows - 1);
    const nextRow = Math.max(0, Math.min(removeIndex, request.rows - 2));
    setRequest((current) => {
      if (current.rows <= 1) return current;
      const nextRows = current.rows - 1;
      const shouldResetSpans = hasMergedTableCells(current.cellSpans);
      return {
        ...current,
        rows: nextRows,
        cells: current.cells.filter((_, index) => index !== removeIndex),
        cellStyles: current.cellStyles.filter((_, index) => index !== removeIndex),
        cellSpans: shouldResetSpans
          ? createDefaultTableSpanGrid(nextRows, current.columns)
          : current.cellSpans.filter((_, index) => index !== removeIndex),
      };
    });
    focusTableCell(nextRow, activeCell.column);
  };

  const removeActiveTableColumn = () => {
    if (request.columns <= 1) return;
    const removeIndex = Math.min(activeCell.column, request.columns - 1);
    const nextColumn = Math.max(0, Math.min(removeIndex, request.columns - 2));
    setRequest((current) => {
      if (current.columns <= 1) return current;
      const nextColumns = current.columns - 1;
      const shouldResetSpans = hasMergedTableCells(current.cellSpans);
      return {
        ...current,
        columns: nextColumns,
        cells: current.cells.map((row) =>
          row.filter((_, index) => index !== removeIndex),
        ),
        cellStyles: current.cellStyles.map((row) =>
          row.filter((_, index) => index !== removeIndex),
        ),
        cellSpans: shouldResetSpans
          ? createDefaultTableSpanGrid(current.rows, nextColumns)
          : current.cellSpans.map((row) =>
              row.filter((_, index) => index !== removeIndex),
            ),
        columnAlignments: current.columnAlignments.filter(
          (_, index) => index !== removeIndex,
        ),
        columnWeights: (current.columnWeights ?? []).filter(
          (_, index) => index !== removeIndex,
        ),
      };
    });
    focusTableCell(activeCell.row, nextColumn);
  };

  const importDelimitedTable = useCallback(() => {
    const parsed = parseDelimitedTableText(tableImportText);
    if (parsed.length === 0) {
      setTableImportSummary("Paste CSV or spreadsheet data first.");
      return;
    }

    const nextRows = parsed.length;
    const nextColumns = Math.max(...parsed.map((row) => row.length));
    const cells = Array.from({ length: nextRows }, (_, rowIndex) =>
      Array.from(
        { length: nextColumns },
        (_, columnIndex) => parsed[rowIndex]?.[columnIndex] ?? "",
      ),
    );

    setRequest((current) => ({
      ...current,
      rows: nextRows,
      columns: nextColumns,
      cells,
      cellStyles: Array.from({ length: nextRows }, () =>
        createDefaultTableStyleRow(nextColumns),
      ),
      cellSpans: createDefaultTableSpanGrid(nextRows, nextColumns),
      columnAlignments: Array.from(
        { length: nextColumns },
        (_, index) => current.columnAlignments[index] ?? "c",
      ),
      columnWeights: Array.from({ length: nextColumns }, () => ""),
    }));
    focusTableCell(0, 0);
    setTableImportSummary(`Imported ${nextRows}×${nextColumns} cells.`);
  }, [focusTableCell, tableImportText]);

  const updateCell = useCallback(
    (rowIndex: number, columnIndex: number, value: string) => {
      setRequest((current) => ({
        ...current,
        cells: current.cells.map((row, currentRow) =>
          currentRow === rowIndex
            ? row.map((cell, currentColumn) =>
                currentColumn === columnIndex ? value : cell,
              )
            : row,
        ),
      }));
    },
    [],
  );

  const updateAlignment = (columnIndex: number, value: string | null) => {
    const nextValue = value || "c";
    setRequest((current) => ({
      ...current,
      columnAlignments: current.columnAlignments.map((alignment, index) =>
        index === columnIndex ? nextValue : alignment,
      ),
      columnWeights: Array.from(
        { length: current.columns },
        (_, index) =>
          index === columnIndex && !["X", "Q", "p"].includes(nextValue)
            ? ""
            : current.columnWeights?.[index] ?? "",
      ),
    }));
  };

  const updateColumnWeight = (columnIndex: number, value: string) => {
    setRequest((current) => ({
      ...current,
      columnWeights: Array.from(
        { length: current.columns },
        (_, index) =>
          index === columnIndex ? value : current.columnWeights?.[index] ?? "",
      ),
    }));
  };

  const updateTableStyles = (
    target: "selection" | "row" | "column",
    updater: (current: TableCellStyle) => TableCellStyle,
  ) => {
    setRequest((current) => ({
      ...current,
      cellStyles: current.cellStyles.map((row, rowIndex) => {
        if (target === "row" && rowIndex !== activeCell.row) return row;
        if (target === "selection" && !isSelectedRow(rowIndex)) return row;
        return row.map((style, columnIndex) => {
          const matches =
            target === "row" ||
            (target === "column"
              ? columnIndex === activeCell.column
              : columnIndex >= selectionRange.minColumn &&
                columnIndex <= selectionRange.maxColumn);
          const hidden = current.cellSpans[rowIndex]?.[columnIndex]?.hidden;
          return matches && !hidden ? updater(style) : style;
        });
      }),
    }));
  };

  const updateActiveCellStyle = (updater: (style: TableCellStyle) => TableCellStyle) =>
    updateTableStyles("selection", updater);

  const applyTableColor = (
    target: "selection" | "row" | "column",
    colorKey: "backgroundColor" | "textColor",
  ) => {
    updateTableStyles(target, (style) => ({
      ...style,
      [colorKey]: tableColor,
    }));
  };

  const clearSelectedTableStyles = () => {
    updateTableStyles("selection", createDefaultTableCellStyle);
  };

  const beginCellSelection = useCallback(
    (row: number, column: number, extendSelection: boolean) => {
      setActiveCell({ row, column });
      isSelectingCells.current = true;
      setSelection((current) =>
        extendSelection
          ? { ...current, endRow: row, endColumn: column }
          : {
              startRow: row,
              startColumn: column,
              endRow: row,
              endColumn: column,
            },
      );
    },
    [],
  );

  const extendCellSelection = useCallback(
    (row: number, column: number) => {
      if (!isSelectingCells.current) return;
      setSelection((current) =>
        current.endRow === row && current.endColumn === column
          ? current
          : { ...current, endRow: row, endColumn: column },
      );
    },
    [],
  );

  const focusOnlyTableCell = useCallback((row: number, column: number) => {
    setActiveCell((current) =>
      current.row === row && current.column === column ? current : { row, column },
    );
  }, []);

  const endCellSelection = useCallback(() => {
    isSelectingCells.current = false;
  }, []);

  const selectionRange = {
    minRow: Math.min(selection.startRow, selection.endRow),
    maxRow: Math.max(selection.startRow, selection.endRow),
    minColumn: Math.min(selection.startColumn, selection.endColumn),
    maxColumn: Math.max(selection.startColumn, selection.endColumn),
  };
  const isSelectedRow = (row: number) =>
    row >= selectionRange.minRow && row <= selectionRange.maxRow;
  const selectedRowSpan = selectionRange.maxRow - selectionRange.minRow + 1;
  const selectedColSpan =
    selectionRange.maxColumn - selectionRange.minColumn + 1;
  const hasSelectionRange = selectedRowSpan > 1 || selectedColSpan > 1;

  const mergeSelection = () => {
    if (!hasSelectionRange) return;
    setRequest((current) => ({
      ...current,
      cellSpans: current.cellSpans.map((row, rowIndex) =>
        row.map((span, columnIndex) => {
          const inRange =
            rowIndex >= selectionRange.minRow &&
            rowIndex <= selectionRange.maxRow &&
            columnIndex >= selectionRange.minColumn &&
            columnIndex <= selectionRange.maxColumn;
          if (!inRange) return span;
          if (
            rowIndex === selectionRange.minRow &&
            columnIndex === selectionRange.minColumn
          ) {
            return {
              rowSpan: selectedRowSpan,
              colSpan: selectedColSpan,
              hidden: false,
            };
          }
          return { rowSpan: 1, colSpan: 1, hidden: true };
        }),
      ),
    }));
    setActiveCell({
      row: selectionRange.minRow,
      column: selectionRange.minColumn,
    });
    setSelection({
      startRow: selectionRange.minRow,
      startColumn: selectionRange.minColumn,
      endRow: selectionRange.minRow,
      endColumn: selectionRange.minColumn,
    });
  };

  const splitActiveCell = () => {
    const master = findTableSpanMaster(request, activeCell.row, activeCell.column);
    if (!master) return;
    const masterSpan = request.cellSpans[master.row]?.[master.column];
    if (!masterSpan) return;
    setRequest((current) => ({
      ...current,
      cellSpans: current.cellSpans.map((row, rowIndex) =>
        row.map((span, columnIndex) => {
          const inRange =
            rowIndex >= master.row &&
            rowIndex < master.row + masterSpan.rowSpan &&
            columnIndex >= master.column &&
            columnIndex < master.column + masterSpan.colSpan;
          return inRange
            ? { rowSpan: 1, colSpan: 1, hidden: false }
            : span;
        }),
      ),
    }));
  };

  const updateBoolean =
    (key: keyof Pick<
      TableBuilderRequest,
      "hlines" | "vlines" | "useTableEnvironment" | "center" | "longTable"
    >) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const checked = inputChecked(event);
      setRequest((current) => ({ ...current, [key]: checked }));
    };

  const alignmentOptions =
    request.mode === "tabularray"
      ? ["l", "c", "r", "X", "Q"]
      : ["l", "c", "r", "p"];
  const activeCellStyle =
    request.cellStyles[activeCell.row]?.[activeCell.column] ??
    createDefaultTableCellStyle();
  const activeCellSpan =
    request.cellSpans[activeCell.row]?.[activeCell.column] ?? {
      rowSpan: 1,
      colSpan: 1,
      hidden: false,
    };
  const activeColumnAlignment =
    request.columnAlignments[activeCell.column] ?? "c";
  const activeColumnWeight = request.columnWeights?.[activeCell.column] ?? "";
  const canUseColumnWeight =
    (request.mode === "tabularray" &&
      (activeColumnAlignment === "X" || activeColumnAlignment === "Q")) ||
    (request.mode !== "tabularray" && activeColumnAlignment === "p");

  return (
    <BuilderForm
      onMouseUp={endCellSelection}
      onMouseLeave={endCellSelection}
    >
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="cyan">
                <FontAwesomeIcon icon={faTable} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.tables.title", {
                  defaultValue: "Table Workbench",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.tables.description", {
                defaultValue:
                  "Create standard, booktabs, and tabularray table snippets with package requirements.",
              })}
            </Text>
          </Box>
          <Button
            size="xs"
            variant="subtle"
            color="var(--app-text-muted)"
            onClick={() => setRequest(DEFAULT_TABLE_REQUEST)}
          >
            {t("packageStudio.reset", { defaultValue: "Reset" })}
          </Button>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        {output?.warnings.map((warning, index) => (
          <Alert
            key={`${warning.code}-${index}`}
            color={warning.severity === "error" ? "red" : "orange"}
            variant="light"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Text size="sm" fw={600}>
              {warning.code}
            </Text>
            <Text size="xs">{warning.message}</Text>
          </Alert>
        ))}

        <BuilderActivationBar
          builderId="tables"
          managedPackageIds={["tabularray", "booktabs"]}
          output={output}
          generatedBlocks={[]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1.2, minWidth: 480 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Paper withBorder p="xs" radius="sm">
                    <Stack gap={6}>
                      <Group gap="xs" align="center" wrap="wrap">
                        <Text size="sm" fw={600} mr="xs">
                          {t("packageStudio.tables.grid", {
                            defaultValue: "Table",
                          })}
                        </Text>
                        <NativeSelect
                          size="xs"
                          aria-label="Table mode"
                          data={TABLE_MODES}
                          value={request.mode}
                          onChange={(event) => {
                            const value = inputValue(event) || "booktabs";
                            setRequest((current) => ({
                              ...current,
                              mode: value,
                              vlines:
                                value === "booktabs" ? false : current.vlines,
                              columnAlignments: current.columnAlignments.map(
                                (alignment) =>
                                  value === "tabularray"
                                    ? alignment === "p"
                                      ? "Q"
                                      : alignment
                                    : alignment === "X" || alignment === "Q"
                                      ? "p"
                                      : alignment,
                              ),
                            }));
                          }}
                          w={220}
                        />
                        <NumberInput
                          size="xs"
                          aria-label="Rows"
                          min={1}
                          max={MAX_TABLE_ROWS}
                          value={request.rows}
                          onChange={(value) =>
                            resizeGrid(Number(value) || 1, request.columns)
                          }
                          w={76}
                          prefix="R "
                        />
                        <NumberInput
                          size="xs"
                          aria-label="Columns"
                          min={1}
                          max={MAX_TABLE_COLUMNS}
                          value={request.columns}
                          onChange={(value) =>
                            resizeGrid(request.rows, Number(value) || 1)
                          }
                          w={76}
                          prefix="C "
                        />
                        <ActionIcon
                          size="sm"
                          variant="light"
                          color="cyan"
                          disabled={request.rows >= MAX_TABLE_ROWS}
                          onClick={insertTableRow}
                          aria-label="Insert row below active cell"
                        >
                          <FontAwesomeIcon icon={faPlus} />
                        </ActionIcon>
                        <ActionIcon
                          size="sm"
                          variant="light"
                          color="cyan"
                          disabled={request.columns >= MAX_TABLE_COLUMNS}
                          onClick={insertTableColumn}
                          aria-label="Insert column after active cell"
                        >
                          <FontAwesomeIcon icon={faPlus} />
                        </ActionIcon>
                        <ActionIcon
                          size="sm"
                          variant="light"
                          color="var(--app-danger)"
                          disabled={request.rows <= 1}
                          onClick={removeActiveTableRow}
                          aria-label="Remove active row"
                        >
                          <FontAwesomeIcon icon={faTrash} />
                        </ActionIcon>
                        <ActionIcon
                          size="sm"
                          variant="light"
                          color="var(--app-danger)"
                          disabled={request.columns <= 1}
                          onClick={removeActiveTableColumn}
                          aria-label="Remove active column"
                        >
                          <FontAwesomeIcon icon={faTrash} />
                        </ActionIcon>
                        <Switch
                          size="sm"
                          label={t("packageStudio.tables.hlines", {
                            defaultValue: "H rules",
                          })}
                          checked={request.hlines}
                          onChange={updateBoolean("hlines")}
                        />
                        <Switch
                          size="sm"
                          label={t("packageStudio.tables.vlines", {
                            defaultValue: "V rules",
                          })}
                          checked={request.vlines}
                          disabled={request.mode === "booktabs"}
                          onChange={updateBoolean("vlines")}
                        />
                        {request.mode === "tabularray" && (
                          <>
                            <Switch
                              size="sm"
                              label={t("packageStudio.tables.longTable", {
                                defaultValue: "Long",
                              })}
                              checked={request.longTable}
                              onChange={updateBoolean("longTable")}
                            />
                            <NativeSelect
                              size="xs"
                              aria-label="Tabularray theme"
                              data={TABULARRAY_THEMES}
                              value={request.theme || AUTO_OPTION_VALUE}
                              onChange={(event) => {
                                const value = inputValue(event);
                                setRequest((current) => ({
                                  ...current,
                                  theme:
                                    value === AUTO_OPTION_VALUE
                                      ? ""
                                      : value || "",
                                }));
                              }}
                              w={130}
                            />
                          </>
                        )}
                        {request.mode !== "tabularray" && (
                          <>
                            <Switch
                              size="sm"
                              label={t("packageStudio.tables.float", {
                                defaultValue: "Float",
                              })}
                              checked={request.useTableEnvironment}
                              onChange={updateBoolean("useTableEnvironment")}
                            />
                            <Switch
                              size="sm"
                              label={t("packageStudio.tables.center", {
                                defaultValue: "Center",
                              })}
                              checked={request.center}
                              onChange={updateBoolean("center")}
                            />
                            <NativeSelect
                              size="xs"
                              aria-label="Table font size"
                              data={TABLE_FONT_SIZES}
                              value={request.fontSize}
                              onChange={(event) => {
                                const value = inputValue(event) || "normalsize";
                                setRequest((current) => ({
                                  ...current,
                                  fontSize: value,
                                }));
                              }}
                              w={126}
                            />
                            <NumberInput
                              size="xs"
                              aria-label="Table row stretch"
                              min={0.5}
                              max={3}
                              step={0.1}
                              decimalScale={1}
                              value={request.rowStretch}
                              onChange={(value) =>
                                setRequest((current) => ({
                                  ...current,
                                  rowStretch: Number(value) || 1,
                                }))
                              }
                              w={92}
                              prefix="↕ "
                            />
                            <NativeSelect
                              size="xs"
                              aria-label="Table placement"
                              data={TABLE_PLACEMENTS}
                              value={request.placement}
                              onChange={(event) => {
                                const value = inputValue(event) || "ht";
                                setRequest((current) => ({
                                  ...current,
                                  placement: value,
                                }));
                              }}
                              w={120}
                            />
                          </>
                        )}
                      </Group>
                      <Group gap="xs" align="center" wrap="wrap">
                        <Badge size="xs" variant="light" color="cyan">
                          R{activeCell.row + 1} · C{activeCell.column + 1}
                        </Badge>
                        {activeCellSpan.rowSpan > 1 || activeCellSpan.colSpan > 1 ? (
                          <Badge size="xs" variant="outline" color="cyan">
                            {activeCellSpan.rowSpan}×{activeCellSpan.colSpan}
                          </Badge>
                        ) : null}
                        <NativeSelect
                          size="xs"
                          aria-label="Active column alignment"
                          data={alignmentOptions}
                          value={activeColumnAlignment}
                          onChange={(event) =>
                            updateAlignment(activeCell.column, inputValue(event))
                          }
                          w={105}
                          leftSection={<Text size="xs">Col</Text>}
                        />
                        {canUseColumnWeight && (
                          <TextInput
                            size="xs"
                            aria-label="Active table column width or weight"
                            placeholder={
                              activeColumnAlignment === "p"
                                ? "3cm or 0.4\\linewidth"
                                : "2 or 1.5cm"
                            }
                            value={activeColumnWeight}
                            onChange={(event) =>
                              updateColumnWeight(
                                activeCell.column,
                                inputValue(event),
                              )
                            }
                            w={116}
                            leftSection={<Text size="xs">X/Q</Text>}
                          />
                        )}
                        <ActionIcon
                          size="sm"
                          variant={activeCellStyle.bold ? "filled" : "light"}
                          color="cyan"
                          onClick={() =>
                            updateActiveCellStyle((style) => ({
                              ...style,
                              bold: !activeCellStyle.bold,
                            }))
                          }
                          aria-label="Toggle bold for selected table cells"
                          aria-pressed={activeCellStyle.bold}
                        >
                          <FontAwesomeIcon icon={faBold} />
                        </ActionIcon>
                        <ActionIcon
                          size="sm"
                          variant={activeCellStyle.italic ? "filled" : "light"}
                          color="cyan"
                          onClick={() =>
                            updateActiveCellStyle((style) => ({
                              ...style,
                              italic: !activeCellStyle.italic,
                            }))
                          }
                          aria-label="Toggle italic for selected table cells"
                          aria-pressed={activeCellStyle.italic}
                        >
                          <FontAwesomeIcon icon={faItalic} />
                        </ActionIcon>
                        <NativeSelect
                          size="xs"
                          aria-label="Selected cell alignment"
                          data={TABLE_CELL_ALIGNMENT_OPTIONS}
                          value={activeCellStyle.alignment || AUTO_OPTION_VALUE}
                          onChange={(event) => {
                            const value = inputValue(event);
                            updateActiveCellStyle((style) => ({
                              ...style,
                              alignment:
                                value === AUTO_OPTION_VALUE ? "" : value || "",
                            }));
                          }}
                          w={140}
                        />
                        {request.mode === "tabularray" && (
                          <NativeSelect
                            size="xs"
                            aria-label="Selected cell vertical alignment"
                            data={TABLE_CELL_VERTICAL_ALIGNMENT_OPTIONS}
                            value={
                              activeCellStyle.verticalAlignment ||
                              AUTO_OPTION_VALUE
                            }
                            onChange={(event) => {
                              const value = inputValue(event);
                              updateActiveCellStyle((style) => ({
                                ...style,
                                verticalAlignment:
                                  value === AUTO_OPTION_VALUE
                                    ? ""
                                    : value || "",
                              }));
                            }}
                            w={118}
                          />
                        )}
                        <ColorInput
                          size="xs"
                          aria-label="Table color"
                          value={tableColor}
                          onChange={setTableColor}
                          w={116}
                          leftSection={<FontAwesomeIcon icon={faFillDrip} />}
                        />
                        <Button
                          size="xs"
                          variant="light"
                          color="cyan"
                          onClick={() =>
                            applyTableColor("selection", "backgroundColor")
                          }
                        >
                          BG cells
                        </Button>
                        <Button
                          size="xs"
                          variant="subtle"
                          color="cyan"
                          onClick={() =>
                            applyTableColor("selection", "textColor")
                          }
                        >
                          Text
                        </Button>
                        <Button
                          size="xs"
                          variant="subtle"
                          color="cyan"
                          onClick={() =>
                            applyTableColor("row", "backgroundColor")
                          }
                        >
                          BG row
                        </Button>
                        <Button
                          size="xs"
                          variant="subtle"
                          color="cyan"
                          onClick={() =>
                            applyTableColor("column", "backgroundColor")
                          }
                        >
                          BG col
                        </Button>
                        <ActionIcon
                          size="sm"
                          variant="subtle"
                          color="var(--app-text-muted)"
                          onClick={clearSelectedTableStyles}
                          aria-label="Clear selected table cell styles"
                        >
                          <FontAwesomeIcon icon={faEraser} />
                        </ActionIcon>
                        <Button
                          size="xs"
                          variant="light"
                          color="cyan"
                          disabled={!hasSelectionRange}
                          onClick={mergeSelection}
                        >
                          {t("packageStudio.tables.merge", {
                            defaultValue: "Merge",
                          })}
                        </Button>
                        <Button
                          size="xs"
                          variant="subtle"
                          color="var(--app-text-muted)"
                          disabled={
                            activeCellSpan.rowSpan <= 1 &&
                            activeCellSpan.colSpan <= 1
                          }
                          onClick={splitActiveCell}
                        >
                          {t("packageStudio.tables.split", {
                            defaultValue: "Split",
                          })}
                        </Button>
                        <Text size="xs" c="dimmed">
                          {t("packageStudio.tables.cellStyleHint", {
                            defaultValue:
                              "Drag across cells, then format or merge.",
                          })}
                        </Text>
                      </Group>
                    </Stack>
                  </Paper>
                  <Box {...gridScroll} style={{ overflowX: "auto", paddingBottom: 4 }}>
                    <Box
                      style={{
                        display: "grid",
                        gridTemplateColumns: `repeat(${request.columns}, minmax(120px, 1fr))`,
                        gap: 6,
                        minWidth: request.columns * 126,
                      }}
                    >
                      {request.cells.map((row, rowIndex) => (
                        <TableGridRow
                          key={`row-${rowIndex}`}
                          rowIndex={rowIndex}
                          cells={row}
                          styles={request.cellStyles[rowIndex]}
                          spans={request.cellSpans[rowIndex]}
                          columnAlignments={request.columnAlignments}
                          activeColumn={activeCell.row === rowIndex ? activeCell.column : -1}
                          minColumn={isSelectedRow(rowIndex) ? selectionRange.minColumn : -1}
                          maxColumn={isSelectedRow(rowIndex) ? selectionRange.maxColumn : -1}
                          onMouseDownCell={beginCellSelection}
                          onMouseEnterCell={extendCellSelection}
                          onFocusCell={focusOnlyTableCell}
                          onChangeCell={updateCell}
                        />
                      ))}
                    </Box>
                  </Box>
                </Stack>
              </Paper>

              <TableImportCard
                tableImportText={tableImportText}
                tableImportSummary={tableImportSummary}
                onChangeText={handleImportTextChange}
                onImport={importDelimitedTable}
              />

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.tables.caption", {
                        defaultValue: "Caption",
                      })}
                      value={request.caption}
                      onChange={(event) =>
                        setRequest((current) => ({
                          ...current,
                          caption: inputValue(event),
                        }))
                      }
                    />
                    <TextInput
                      size="xs"
                      label={t("packageStudio.tables.label", {
                        defaultValue: "Label",
                      })}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={request.label}
                      onChange={(event) =>
                        setRequest((current) => ({
                          ...current,
                          label: inputValue(event),
                        }))
                      }
                    />
                  </SimpleGrid>
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 410, minWidth: 340 }}>
            <Stack gap="md">
              <TablePreview request={request} scroll={previewScroll} />
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.tables.generatedSnippet", {
                        defaultValue: "Generated table snippet",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="cyan">
                      Rust
                    </Badge>
                  </Group>
                  <Textarea
                    className="studio-local-output"
                    readOnly
                    autosize
                    minRows={12}
                    maxRows={18}
                    aria-label={t("packageStudio.tables.generatedSnippet", {
                      defaultValue: "Generated table snippet",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  <Group justify="space-between">
                    <Group gap={6}>
                      {output?.requirements.map((requirement) => (
                        <Badge
                          key={requirement.packageId}
                          size="xs"
                          variant="outline"
                          color="var(--app-text-muted)"
                        >
                          {requirement.packageId}
                        </Badge>
                      ))}
                    </Group>
                    <Group gap={6}>
                      <Text
                        component="span"
                        size="xs"
                        role="status"
                        c={copyState === "failed" ? "red" : "teal"}
                        style={{ minWidth: 1 }}
                      >
                        {copyState === "copied"
                          ? t("common.copied", { defaultValue: "Copied" })
                          : copyState === "failed"
                            ? t("common.copyFailed", {
                                defaultValue: "Copy failed",
                              })
                            : ""}
                      </Text>
                      <Button
                        size="xs"
                        variant="default"
                        leftSection={
                          <FontAwesomeIcon
                            icon={
                              copyState === "copied"
                                ? faCheck
                                : copyState === "failed"
                                  ? faExclamationTriangle
                                  : faCopy
                            }
                          />
                        }
                        disabled={!output?.code.trim()}
                        onClick={() => void handleCopySnippet()}
                      >
                        {t("common.copy", { defaultValue: "Copy" })}
                      </Button>
                      <Button
                        size="xs"
                        leftSection={<FontAwesomeIcon icon={faPlus} />}
                        disabled={!output?.code.trim()}
                        onClick={() => output?.code && onInsertCode(output.code)}
                      >
                        {t("packageStudio.live.stage", {
                          defaultValue: "Preview insertion",
                        })}
                      </Button>
                    </Group>
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

// The snippet label and preview are each truncated to one line. Keep the
// scroll extent independent of the number of buttons currently mounted.
const MATH_ROW_HEIGHT = 48;
const MATH_LIST_HEIGHT = 180;
const MATH_OVERSCAN = 3;
const MATH_PAGE_ROWS = Math.floor(MATH_LIST_HEIGHT / MATH_ROW_HEIGHT);
// The viewport can include a partial row at both ends.
const MATH_VISIBLE_ROWS = Math.ceil(MATH_LIST_HEIGHT / MATH_ROW_HEIGHT) + 1;

const MathImportRow = React.memo(({
  snippet,
  index,
  count,
  selected,
  tabStop,
  onSelect,
}: {
  snippet: MathImportedSnippet;
  index: number;
  count: number;
  selected: boolean;
  tabStop: boolean;
  onSelect: (snippet: MathImportedSnippet, index: number) => void;
}) => (
  <div
    role="listitem"
    aria-posinset={index + 1}
    aria-setsize={count}
    style={{ position: "absolute", top: index * MATH_ROW_HEIGHT, insetInline: 0 }}
  >
    <Button
      size="xs"
      variant={selected ? "light" : "subtle"}
      color={selected ? "teal" : "gray"}
      fullWidth
      justify="flex-start"
      tabIndex={tabStop ? 0 : -1}
      aria-pressed={selected}
      styles={{
        root: { height: MATH_ROW_HEIGHT - 4, outlineOffset: -2 },
        inner: { justifyContent: "flex-start" },
        label: { display: "block", width: "100%", textAlign: "left" },
      }}
      onClick={() => onSelect(snippet, index)}
    >
      <Group justify="space-between" gap={6} wrap="nowrap">
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Group gap={6} wrap="nowrap">
            <Badge size="xs" variant="dot" color="var(--app-success)">
              {snippet.kind}
            </Badge>
            <Text size="xs" fw={600} truncate>
              {snippet.label}
            </Text>
          </Group>
          {snippet.preview && (
            <Text size="xs" c="dimmed" truncate mt={2}>
              {snippet.preview}
            </Text>
          )}
        </Box>
        <Badge size="xs" variant="outline" color="var(--app-text-muted)">
          L{snippet.line}
        </Badge>
      </Group>
    </Button>
  </div>
));

type MathListView = { cursor: number; scrollTop: number };

const MathImportList = React.memo(({
  snippets,
  selectedIndex,
  onSelect,
  view,
}: {
  snippets: readonly MathImportedSnippet[];
  selectedIndex: number;
  onSelect: (snippet: MathImportedSnippet) => void;
  view: React.RefObject<MathListView | null>;
}) => {
  const viewport = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const [cursor, setCursor] = useState(() => view.current?.cursor ?? Math.max(0, selectedIndex));
  const [firstVisible, setFirstVisible] = useState(() =>
    view.current ? Math.floor(view.current.scrollTop / MATH_ROW_HEIGHT) : cursor,
  );
  const count = snippets.length;
  const start = Math.max(0, firstVisible - MATH_OVERSCAN);
  const end = Math.min(count, firstVisible + MATH_VISIBLE_ROWS + MATH_OVERSCAN);
  const indices = Array.from({ length: end - start }, (_, offset) => start + offset);
  // Keep the tab stop mounted even when the user scrolls past it.
  if (cursor < start) indices.unshift(cursor);
  if (cursor >= end) indices.push(cursor);

  const revealCursor = useCallback(() => {
    const list = viewport.current;
    if (!list) return;
    const top = cursor * MATH_ROW_HEIGHT;
    const bottom = top + MATH_ROW_HEIGHT;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + MATH_LIST_HEIGHT) {
      list.scrollTop = bottom - MATH_LIST_HEIGHT;
    }
    setFirstVisible(Math.floor(list.scrollTop / MATH_ROW_HEIGHT));
  }, [cursor]);

  useLayoutEffect(() => {
    // Restore browsing independently of selection, including wheel scrolling
    // that moved the tab stop out of the visible window.
    if (viewport.current && view.current?.cursor === cursor) {
      viewport.current.scrollTop = view.current.scrollTop;
      return;
    }
    revealCursor();
    view.current = { cursor, scrollTop: viewport.current?.scrollTop ?? 0 };
    if (moveFocus.current) {
      moveFocus.current = false;
      viewport.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus({
        preventScroll: true,
      });
    }
  }, [cursor, revealCursor, view]);

  // Moving focus must not overwrite edits. Enter/Space activate the native
  // button, just like clicking it.
  const navigate = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowUp": next = cursor - 1; break;
      case "ArrowDown": next = cursor + 1; break;
      case "PageUp": next = cursor - MATH_PAGE_ROWS; break;
      case "PageDown": next = cursor + MATH_PAGE_ROWS; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    next = Math.max(0, Math.min(count - 1, next));
    if (next === cursor) {
      // The focused row may have been scrolled out of view with the wheel.
      revealCursor();
      return;
    }
    moveFocus.current = true;
    setCursor(next);
  };
  const selectRow = useCallback((snippet: MathImportedSnippet, index: number) => {
    setCursor(index);
    onSelect(snippet);
  }, [onSelect]);

  return (
    <div
      ref={viewport}
      role="list"
      aria-label="Detected math snippets"
      style={{ maxHeight: MATH_LIST_HEIGHT, overflowY: "auto", paddingRight: 2 }}
      onKeyDown={navigate}
      onScroll={(event) => {
        const { scrollTop } = event.currentTarget;
        view.current = { cursor, scrollTop };
        setFirstVisible(Math.floor(scrollTop / MATH_ROW_HEIGHT));
      }}
    >
      <div style={{ position: "relative", height: count * MATH_ROW_HEIGHT }}>
        {indices.map((index) => (
          <MathImportRow
            key={snippets[index].id}
            snippet={snippets[index]}
            index={index}
            count={count}
            selected={selectedIndex === index}
            tabStop={cursor === index}
            onSelect={selectRow}
          />
        ))}
      </div>
    </div>
  );
});

const MathBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onReviewEditPlan?: (
    plan: PackageEditPlan,
    source: string,
    targetFilePath: string,
  ) => boolean;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onInsertCode,
  onReviewEditPlan,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const draft = React.useContext(BuilderDraftContext);
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_MATH_REQUEST,
  );
  const [mathImports, setMathImports] = useDraftState<MathImportedSnippet[]>("imports", []);
  const listView = useRef<MathListView | null>(null);
  const [selectedMathImportId, setSelectedMathImportId] = useDraftState<
    string | null
  >("selectedImport", null);

  useLayoutEffect(() => {
    // Byte ranges from a previous document cannot be used while imports load.
    if (activeFileContent && draft?.importedSource === activeFileContent) return;
    listView.current = null;
    setMathImports((current) => current.length ? [] : current);
    setSelectedMathImportId(null);
  }, [activeFileContent, activeFilePath, draft]);

  useActiveDocumentImport(
    "math",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return listMathImports(activeFileContent)
        .then((imports) => {
          if (!isStillCurrent()) return;
          setMathImports(imports);
          const firstImport = imports[0];
          setSelectedMathImportId(firstImport?.id ?? null);
          importRequest((current) =>
            firstImport
              ? {
                  ...current,
                  ...firstImport.request,
                }
              : {
                  ...current,
                  importedSourceRange: null,
                },
          );
        })
        .catch((caught) => {
          console.error("Failed to import math setup:", caught);
          if (isStillCurrent()) {
            setMathImports([]);
            setSelectedMathImportId(null);
          }
          throw caught;
        });
    },
  );

  const { output, loading, error } = useDebouncedGenerate(
    generateMath,
    request,
    "Failed to generate math snippet:",
  );

  const updateText =
    (key: keyof MathBuilderRequest) =>
    (value: string | null) => {
      setRequest((current) => ({ ...current, [key]: value || "" }));
    };

  const updateSelect =
    (key: keyof MathBuilderRequest) =>
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      const value = inputValue(event);
      setRequest((current) => ({ ...current, [key]: value }));
    };

  const canReplaceImportedSnippet = Boolean(
    activeFilePath &&
      activeFileContent &&
      selectedMathImportId !== null &&
      request.importedSourceRange &&
      output?.code.trim() &&
      onReviewEditPlan,
  );

  const reviewImportedSnippetReplacement = () => {
    if (
      !activeFilePath ||
      !activeFileContent ||
      selectedMathImportId === null ||
      !request.importedSourceRange ||
      !output?.code ||
      !onReviewEditPlan
    ) {
      return;
    }

    const start = utf8ByteOffsetToStringIndex(
      activeFileContent,
      request.importedSourceRange.start.byte,
    );
    const end = utf8ByteOffsetToStringIndex(
      activeFileContent,
      request.importedSourceRange.end.byte,
    );
    const importedSource = activeFileContent.slice(start, end);
    const plan: PackageEditPlan = {
      schemaVersion: 1,
      revision: analysis?.revision ?? Date.now(),
      title: "Replace imported math snippet",
      summary:
        importedSource === output.code
          ? "The imported math snippet already matches the generated output."
          : "Replace the imported math snippet with the generated Math builder output.",
      edits:
        importedSource === output.code
          ? []
          : [
              {
                range: request.importedSourceRange,
                replacement: output.code,
              },
            ],
      diagnostics: [],
    };
    onReviewEditPlan(plan, activeFileContent, activeFilePath);
  };

  const resizeMatrix = (rows: number, columns: number) => {
    const nextRows = Math.max(1, Math.min(12, rows));
    const nextColumns = Math.max(1, Math.min(12, columns));
    setRequest((current) => ({
      ...current,
      matrixRows: nextRows,
      matrixColumns: nextColumns,
      matrixCells: Array.from({ length: nextRows }, (_, rowIndex) =>
        Array.from(
          { length: nextColumns },
          (_, columnIndex) =>
            current.matrixCells[rowIndex]?.[columnIndex] ||
            String.fromCharCode(97 + ((rowIndex * nextColumns + columnIndex) % 26)),
        ),
      ),
    }));
  };

  const updateMatrixCell = (
    rowIndex: number,
    columnIndex: number,
    value: string,
  ) => {
    setRequest((current) => ({
      ...current,
      matrixCells: current.matrixCells.map((row, currentRow) =>
        currentRow === rowIndex
          ? row.map((cell, currentColumn) =>
              currentColumn === columnIndex ? value : cell,
            )
          : row,
      ),
    }));
  };

  const selectMathImport = useCallback((snippet: MathImportedSnippet) => {
    setSelectedMathImportId(snippet.id);
    setRequest((current) => ({ ...current, ...snippet.request }));
  }, []);
  const selectedMathImportIndex = useMemo(
    () => mathImports.findIndex((snippet) => snippet.id === selectedMathImportId),
    [mathImports, selectedMathImportId],
  );
  const selectedMathImport = mathImports[selectedMathImportIndex];
  const activeMode = MATH_MODES.find((mode) => mode.value === request.mode);
  const activeRequirementSummary =
    output?.requirements.map((requirement) => requirement.packageId).join(", ") ||
    (request.mode === "delimited" ? "No package needed" : "Pending");

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-success)">
                <FontAwesomeIcon icon={faSquareRootAlt} />
              </ThemeIcon>
              <Text fw={600}>AMS Math Tools</Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              Build, preview, import, and replace LaTeX math snippets.
            </Text>
          </Box>
          <Button
            size="xs"
            variant="subtle"
            color="var(--app-text-muted)"
            onClick={() => {
              setSelectedMathImportId(null);
              setRequest(DEFAULT_MATH_REQUEST);
            }}
          >
            New snippet
          </Button>
        </Group>

        <Paper withBorder p="xs" radius="md">
          <Group gap="xs" justify="space-between" wrap="wrap">
            <Group gap="xs" wrap="wrap">
              <Badge size="sm" variant="light" color="var(--app-success)">
                {activeMode?.label || request.mode}
              </Badge>
              <Badge size="sm" variant="outline" color="var(--app-text-muted)">
                {activeRequirementSummary}
              </Badge>
              {selectedMathImport ? (
                <Badge size="sm" variant="light" color="var(--app-accent-color)">
                  Imported · L{selectedMathImport.line}
                </Badge>
              ) : (
                <Badge size="sm" variant="light" color="var(--app-text-muted)">
                  Draft
                </Badge>
              )}
            </Group>
            <Text size="xs" c="dimmed">
              {request.importedSourceRange
                ? "Edit the imported snippet, then review replacement."
                : "Create a new snippet and insert it at the cursor."}
            </Text>
          </Group>
        </Paper>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        {output?.warnings.map((warning, index) => (
          <Alert
            key={`${warning.code}-${index}`}
            color={warning.severity === "error" ? "red" : "orange"}
            variant="light"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Text size="sm" fw={600}>
              {warning.code}
            </Text>
            <Text size="xs">{warning.message}</Text>
          </Alert>
        ))}

        <BuilderActivationBar
          builderId="math"
          managedPackageIds={["amsmath", "mathtools"]}
          output={output}
          generatedBlocks={[]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1, minWidth: 440 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        Builder controls
                      </Text>
                      <Text size="xs" c="dimmed">
                        Choose a builder mode, then edit only the fields that
                        apply to that snippet.
                      </Text>
                    </Box>
                    <Badge size="xs" variant="dot" color="var(--app-success)">
                      {request.mode}
                    </Badge>
                  </Group>
                  <NativeSelect
                    size="xs"
                    label="Builder mode"
                    data={MATH_MODES}
                    value={request.mode}
                    onChange={updateSelect("mode")}
                  />

                  {request.mode === "environment" && (
                    <Stack gap="sm">
                      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                        <Select
                          size="xs"
                          label="Environment"
                          data={MATH_ENVIRONMENTS}
                          value={request.environmentType}
                          searchable
                          allowDeselect={false}
                          onChange={updateText("environmentType")}
                        />
                        <TextInput
                          size="xs"
                          label="Label"
                          disabled={request.starred}
                          value={request.label}
                          onChange={(event) =>
                            setRequest((current) => ({
                              ...current,
                              label: inputValue(event),
                            }))
                          }
                        />
                        <Switch
                          size="sm"
                          label="Starred / unnumbered"
                          checked={request.starred}
                          onChange={(event) =>
                            setRequest((current) => ({
                              ...current,
                              starred: inputChecked(event),
                            }))
                          }
                        />
                      </SimpleGrid>
                      <Textarea
                        size="xs"
                        label="Environment content"
                        value={request.content}
                        minRows={4}
                        onChange={(event) =>
                          setRequest((current) => ({
                            ...current,
                            content: inputValue(event),
                          }))
                        }
                      />
                    </Stack>
                  )}

                  {request.mode === "matrix" && (
                    <Stack gap="sm">
                      <SimpleGrid cols={{ base: 1, md: 4 }} spacing="xs">
                        <NativeSelect
                          size="xs"
                          label="Matrix"
                          data={MATH_MATRIX_TYPES}
                          value={request.matrixType}
                          onChange={updateSelect("matrixType")}
                        />
                        <NumberInput
                          size="xs"
                          label="Rows"
                          min={1}
                          max={12}
                          value={request.matrixRows}
                          onChange={(value) =>
                            resizeMatrix(Number(value) || 1, request.matrixColumns)
                          }
                        />
                        <NumberInput
                          size="xs"
                          label="Columns"
                          min={1}
                          max={12}
                          value={request.matrixColumns}
                          onChange={(value) =>
                            resizeMatrix(request.matrixRows, Number(value) || 1)
                          }
                        />
                        <Switch
                          size="sm"
                          label="Starred matrix"
                          checked={request.matrixStarred}
                          onChange={(event) =>
                            setRequest((current) => ({
                              ...current,
                              matrixStarred: inputChecked(event),
                            }))
                          }
                        />
                      </SimpleGrid>
                      {request.matrixStarred && (
                        <NativeSelect
                          size="xs"
                          label="Column alignment"
                          data={[
                            { value: "l", label: "Left" },
                            { value: "c", label: "Center" },
                            { value: "r", label: "Right" },
                          ]}
                          value={request.matrixAlignment}
                          onChange={updateSelect("matrixAlignment")}
                        />
                      )}
                      <Box
                        style={{
                          display: "grid",
                          gridTemplateColumns: `repeat(${request.matrixColumns}, minmax(72px, 1fr))`,
                          gap: 6,
                        }}
                      >
                        {request.matrixCells.map((row, rowIndex) =>
                          row.map((cell, columnIndex) => (
                            <TextInput
                              key={`${rowIndex}-${columnIndex}`}
                              size="xs"
                              value={cell}
                              aria-label={`Matrix cell ${rowIndex + 1}, ${columnIndex + 1}`}
                              onChange={(event) =>
                                updateMatrixCell(
                                  rowIndex,
                                  columnIndex,
                                  inputValue(event),
                                )
                              }
                            />
                          )),
                        )}
                      </Box>
                    </Stack>
                  )}

                  {request.mode === "tool" && (
                    <Stack gap="sm">
                      <NativeSelect
                        size="xs"
                        label="Mathtools snippet"
                        data={MATHTOOLS_TOOL_TYPES}
                        value={request.toolType}
                        onChange={updateSelect("toolType")}
                      />
                      {request.toolType === "arrow" && (
                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                          <Select
                            size="xs"
                            label="Arrow"
                            data={MATHTOOLS_ARROWS}
                            value={request.arrowType}
                            searchable
                            allowDeselect={false}
                            onChange={updateText("arrowType")}
                          />
                          <TextInput
                            size="xs"
                            label="Above"
                            value={request.arrowAbove}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                arrowAbove: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Below"
                            value={request.arrowBelow}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                arrowBelow: inputValue(event),
                              }))
                            }
                          />
                        </SimpleGrid>
                      )}
                      {request.toolType === "bracket" && (
                        <Stack gap="xs">
                          <NativeSelect
                            size="xs"
                            label="Bracket"
                            data={MATHTOOLS_BRACKETS}
                            value={request.bracketType}
                            onChange={updateSelect("bracketType")}
                          />
                          <TextInput
                            size="xs"
                            label="Content"
                            value={request.bracketContent}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                bracketContent: inputValue(event),
                              }))
                            }
                          />
                          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                            <TextInput
                              size="xs"
                              label="Thickness"
                              value={request.bracketThickness}
                              onChange={(event) =>
                                setRequest((current) => ({
                                  ...current,
                                  bracketThickness: inputValue(event),
                                }))
                              }
                            />
                            <TextInput
                              size="xs"
                              label="Height"
                              value={request.bracketHeight}
                              onChange={(event) =>
                                setRequest((current) => ({
                                  ...current,
                                  bracketHeight: inputValue(event),
                                }))
                              }
                            />
                          </SimpleGrid>
                        </Stack>
                      )}
                      {request.toolType === "split_fraction" && (
                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                          <NativeSelect
                            size="xs"
                            label="Type"
                            data={[
                              { value: "splitfrac", label: "\\splitfrac" },
                              { value: "splitdfrac", label: "\\splitdfrac" },
                            ]}
                            value={request.splitFractionType}
                            onChange={updateSelect("splitFractionType")}
                          />
                          <TextInput
                            size="xs"
                            label="Top"
                            value={request.splitFractionTop}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                splitFractionTop: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Bottom"
                            value={request.splitFractionBottom}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                splitFractionBottom: inputValue(event),
                              }))
                            }
                          />
                        </SimpleGrid>
                      )}
                      {request.toolType === "prescript" && (
                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                          <TextInput
                            size="xs"
                            label="Sup"
                            value={request.prescriptSup}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                prescriptSup: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Sub"
                            value={request.prescriptSub}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                prescriptSub: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Argument"
                            value={request.prescriptArg}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                prescriptArg: inputValue(event),
                              }))
                            }
                          />
                        </SimpleGrid>
                      )}
                      {request.toolType === "delimiter" && (
                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                          <TextInput
                            size="xs"
                            label="Command"
                            value={request.delimiterCommand}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                delimiterCommand: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Left"
                            value={request.delimiterLeft}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                delimiterLeft: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Right"
                            value={request.delimiterRight}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                delimiterRight: inputValue(event),
                              }))
                            }
                          />
                        </SimpleGrid>
                      )}
                    </Stack>
                  )}

                  {request.mode === "tag" && (
                    <Stack gap="sm">
                      <NativeSelect
                        size="xs"
                        label="Tag action"
                        data={MATHTOOLS_TAG_ACTIONS}
                        value={request.tagAction}
                        onChange={updateSelect("tagAction")}
                      />
                      {(request.tagAction === "newtagform" ||
                        request.tagAction === "usetagform") && (
                        <TextInput
                          size="xs"
                          label="Tag form name"
                          value={request.tagName}
                          onChange={(event) =>
                            setRequest((current) => ({
                              ...current,
                              tagName: inputValue(event),
                            }))
                          }
                        />
                      )}
                      {request.tagAction === "newtagform" && (
                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                          <TextInput
                            size="xs"
                            label="Left delimiter"
                            value={request.tagLeft}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                tagLeft: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Right delimiter"
                            value={request.tagRight}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                tagRight: inputValue(event),
                              }))
                            }
                          />
                          <TextInput
                            size="xs"
                            label="Optional format"
                            placeholder="\\bfseries"
                            value={request.tagFormat}
                            onChange={(event) =>
                              setRequest((current) => ({
                                ...current,
                                tagFormat: inputValue(event),
                              }))
                            }
                          />
                        </SimpleGrid>
                      )}
                      {(request.tagAction === "eqref" ||
                        request.tagAction === "refeq" ||
                        request.tagAction === "noeqref") && (
                        <TextInput
                          size="xs"
                          label="Equation label"
                          value={request.tagRefLabel}
                          onChange={(event) =>
                            setRequest((current) => ({
                              ...current,
                              tagRefLabel: inputValue(event),
                            }))
                          }
                        />
                      )}
                      <Alert color="var(--app-success)" variant="light">
                        <Text size="xs">
                          Equation references use amsmath for \eqref; tag forms
                          and mathtools references use mathtools. Use the switch
                          above to add or update the required package.
                        </Text>
                      </Alert>
                    </Stack>
                  )}

                  {request.mode === "delimited" && (
                    <Stack gap="sm">
                      <NativeSelect
                        size="xs"
                        label="Delimiter"
                        data={MATH_DELIMITER_TYPES}
                        value={request.delimiterMathType}
                        onChange={updateSelect("delimiterMathType")}
                      />
                      <Textarea
                        size="xs"
                        label="Math content"
                        value={request.delimiterMathContent}
                        minRows={3}
                        onChange={(event) =>
                          setRequest((current) => ({
                            ...current,
                            delimiterMathContent: inputValue(event),
                          }))
                        }
                      />
                      <Alert color="var(--app-accent-color)" variant="light">
                        <Text size="xs">
                          Delimited math preserves inline and display delimiters
                          such as \\( ... \\), \\[ ... \\], $ ... $, and $$
                          ... $$ when replacing imported snippets.
                        </Text>
                      </Alert>
                    </Stack>
                  )}
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 320 }}>
            <Stack gap="md">
              {mathImports.length > 0 && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="xs">
                    <Group justify="space-between">
                      <Text size="sm" fw={600}>
                        Detected math snippets
                      </Text>
                      <Badge size="xs" variant="light" color="var(--app-accent-color)">
                        {mathImports.length}
                      </Badge>
                    </Group>
                    <MathImportList
                      snippets={mathImports}
                      selectedIndex={selectedMathImportIndex}
                      onSelect={selectMathImport}
                      view={listView}
                    />
                    <Text size="xs" c="dimmed">
                      Select an imported snippet to edit it and replace the
                      original through the review panel.
                    </Text>
                  </Stack>
                </Paper>
              )}
              {mathImports.length === 0 && activeFilePath && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap={4}>
                    <Group justify="space-between">
                      <Text size="sm" fw={600}>
                        Detected math snippets
                      </Text>
                      <Badge size="xs" variant="light" color="var(--app-text-muted)">
                        0
                      </Badge>
                    </Group>
                    <Text size="xs" c="dimmed">
                      No supported math snippets were detected in the active
                      file yet. You can still create a new snippet and insert it
                      at the cursor.
                    </Text>
                  </Stack>
                </Paper>
              )}
              <MathLatexPreview
                request={request}
                generatedCode={output?.code || ""}
              />
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Box>
                      <Text size="sm" fw={600}>
                        Source & actions
                      </Text>
                      <Text size="xs" c="dimmed">
                        Review the LaTeX to insert or use as a replacement.
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="var(--app-success)">
                      {request.mode}
                    </Badge>
                  </Group>
                  <Textarea
                    className="studio-local-output"
                    readOnly
                    autosize
                    minRows={6}
                    maxRows={14}
                    aria-label={t("packageStudio.math.generatedSnippet", {
                      defaultValue: "Generated math snippet",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  <Group justify="space-between" align="flex-end">
                    <Group gap={6}>
                      {output?.requirements.length ? (
                        output.requirements.map((requirement) => (
                          <Badge
                            key={requirement.packageId}
                            size="xs"
                            variant="outline"
                            color="var(--app-text-muted)"
                          >
                            {requirement.packageId}
                          </Badge>
                        ))
                      ) : (
                        <Badge size="xs" variant="outline" color="var(--app-text-muted)">
                          no package
                        </Badge>
                      )}
                    </Group>
                    <Group gap={6} justify="flex-end">
                      {request.importedSourceRange && (
                        <Button
                          size="xs"
                          variant="light"
                          color="var(--app-success)"
                          leftSection={<FontAwesomeIcon icon={faFileImport} />}
                          disabled={!canReplaceImportedSnippet}
                          onClick={reviewImportedSnippetReplacement}
                        >
                          {t("packageStudio.replaceImported", {
                            defaultValue: "Replace imported",
                          })}
                        </Button>
                      )}
                      <Button
                        size="xs"
                        leftSection={<FontAwesomeIcon icon={faPlus} />}
                        disabled={!output?.code.trim()}
                        onClick={() => output?.code && onInsertCode(output.code)}
                      >
                        {t("packageStudio.live.stage", {
                          defaultValue: "Preview insertion",
                        })}
                      </Button>
                    </Group>
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const MathLatexPreview: React.FC<{
  request: MathBuilderRequest;
  generatedCode: string;
}> = React.memo(({ request, generatedCode }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const nearViewport = useNearViewportOnce(containerRef);
  const [katexInstance, setKatexInstance] = useState<KatexModule | null>(
    () => loadedKatex,
  );

  useEffect(() => {
    if (katexInstance || !nearViewport) return;
    let mounted = true;
    void loadKatex()
      .then((mod) => {
        if (mounted) setKatexInstance(() => mod);
      })
      .catch((caught) => {
        console.warn("Failed to load KaTeX preview renderer:", caught);
      });
    return () => {
      mounted = false;
    };
  }, [katexInstance, nearViewport]);

  const preview = useMemo(
    () => renderMathPreview(request, generatedCode, katexInstance),
    [request, generatedCode, katexInstance],
  );

  return (
    <Paper ref={containerRef} withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Live math preview
          </Text>
          <Group gap={6}>
            {preview.note && (
              <Badge size="xs" variant="light" color="var(--app-warning)">
                {preview.note}
              </Badge>
            )}
            <Badge size="xs" variant="light" color="violet">
              KaTeX
            </Badge>
          </Group>
        </Group>
        {!katexInstance ? (
          <Group justify="center" style={{ minHeight: 96 }}>
            <Loader size="xs" />
          </Group>
        ) : preview.html ? (
          <Box
            style={{
              minHeight: 96,
              maxHeight: 220,
              overflow: "auto",
              border: "1px solid var(--app-border)",
              borderRadius: 8,
              padding: "16px 12px",
              background: "var(--app-panel-bg)",
            }}
          >
            <Box
              style={{
                color: "var(--app-text)",
                fontSize: 18,
              }}
              dangerouslySetInnerHTML={{ __html: preview.html }}
            />
          </Box>
        ) : (
          <Alert color="var(--app-warning)" variant="light">
            <Text size="xs" fw={600}>
              Preview unavailable
            </Text>
            <Text size="xs">
              KaTeX could not render this snippet. The generated LaTeX source
              below is still available.
            </Text>
          </Alert>
        )}
        {preview.source && (
          <Text
            size="xs"
            c="dimmed"
            style={{
              fontFamily:
                "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            }}
          >
            {preview.source}
          </Text>
        )}
      </Stack>
    </Paper>
  );
});

type MathPreviewRender = {
  html: string;
  source: string;
  note?: string;
};

function renderMathPreview(
  request: MathBuilderRequest,
  generatedCode: string,
  katex: KatexModule | null,
): MathPreviewRender {
  const preview = buildMathPreviewExpression(request, generatedCode);
  const katexPreview = normalizeMathPreviewForKatex(preview.expression);
  if (!katexPreview.expression.trim()) {
    return { html: "", source: "", note: "empty" };
  }
  if (!katex) {
    return {
      html: "",
      source: preview.expression,
      note: preview.note || katexPreview.note,
    };
  }

  try {
    return {
      html: katex.renderToString(katexPreview.expression, {
        displayMode: true,
        throwOnError: false,
        strict: "ignore",
        trust: false,
      }),
      source: preview.expression,
      note: preview.note || katexPreview.note,
    };
  } catch (caught) {
    console.warn("Failed to render KaTeX math preview:", caught);
    return {
      html: "",
      source: preview.expression,
      note: "fallback",
    };
  }
}

function buildMathPreviewExpression(
  request: MathBuilderRequest,
  generatedCode: string,
): { expression: string; note?: string } {
  if (request.mode === "matrix") {
    const matrixType = request.matrixType.replace(/\*$/, "") || "pmatrix";
    const rows = request.matrixCells
      .slice(0, Math.max(1, request.matrixRows))
      .map((row) =>
        row
          .slice(0, Math.max(1, request.matrixColumns))
          .map((cell) => cell.trim() || " ")
          .join(" & "),
      )
      .join(" \\\\\n");
    return {
      expression: `\\begin{${matrixType}}\n${rows || "a"}\n\\end{${matrixType}}`,
      note: request.matrixStarred ? "star preview" : undefined,
    };
  }

  if (request.mode === "tool") {
    return buildMathtoolsPreviewExpression(request);
  }

  if (request.mode === "tag") {
    return buildMathTagPreviewExpression(request);
  }

  if (request.mode === "delimited") {
    return {
      expression: request.delimiterMathContent.trim() || "E = mc^2",
      note:
        request.delimiterMathType === "inline_parens" ||
        request.delimiterMathType === "inline_dollar"
          ? "inline"
          : "display",
    };
  }

  const content =
    stripMathPreviewLabels(request.content).trim() ||
    stripMathPreviewLabels(extractGeneratedMathBody(generatedCode)).trim() ||
    "x = y + z";
  const environment = request.environmentType.replace(/\*$/, "");

  if (["cases", "dcases", "rcases"].includes(environment)) {
    return {
      expression: `\\begin{cases}\n${content}\n\\end{cases}`,
      note: environment === "cases" ? undefined : "normalized",
    };
  }

  if (["align", "aligned", "flalign", "multline", "split"].includes(environment)) {
    return {
      expression: `\\begin{aligned}\n${content}\n\\end{aligned}`,
      note:
        environment === "align" || environment === "aligned"
          ? undefined
          : "normalized",
    };
  }

  if (["gather", "gathered", "lgathered", "rgathered"].includes(environment)) {
    return {
      expression: `\\begin{gathered}\n${content}\n\\end{gathered}`,
      note:
        environment === "gather" || environment === "gathered"
          ? undefined
          : "normalized",
    };
  }

  return { expression: content };
}

function buildMathtoolsPreviewExpression(request: MathBuilderRequest): {
  expression: string;
  note?: string;
} {
  if (request.toolType === "arrow") {
    const below = request.arrowBelow.trim()
      ? `[${request.arrowBelow.trim()}]`
      : "";
    const above = `{${request.arrowAbove.trim() || "f"}}`;
    return {
      expression: `A \\${request.arrowType}${below}${above} B`,
    };
  }

  if (request.toolType === "bracket") {
    const options = [
      request.bracketThickness.trim(),
      request.bracketHeight.trim(),
    ]
      .filter(Boolean)
      .map((value) => `[${value}]`)
      .join("");
    return {
      expression: `\\${request.bracketType}${options}{${
        request.bracketContent.trim() || "a + b"
      }}`,
    };
  }

  if (request.toolType === "split_fraction") {
    return {
      expression: `\\${request.splitFractionType}{${
        request.splitFractionTop.trim() || "a + b"
      }}{${request.splitFractionBottom.trim() || "c + d"}}`,
    };
  }

  if (request.toolType === "prescript") {
    return {
      expression: `\\prescript{${request.prescriptSup.trim() || "14"}}{${
        request.prescriptSub.trim() || "6"
      }}{${request.prescriptArg.trim() || "C"}}`,
    };
  }

  if (request.toolType === "delimiter") {
    return {
      expression: `\\left${request.delimiterLeft.trim() || "\\lVert"} x \\right${
        request.delimiterRight.trim() || "\\rVert"
      }`,
      note: "usage",
    };
  }

  return { expression: "x = y" };
}

const MATH_PREVIEW_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\\splitd?frac\s*\{([^{}]*)}\s*\{([^{}]*)}/g, "\\frac{\\substack{$1}}{\\substack{$2}}"],
  [/\\xhookleftarrow/g, "\\xleftarrow"],
  [/\\xhookrightarrow/g, "\\xrightarrow"],
  [/\\xleftharpoondown/g, "\\xleftarrow"],
  [/\\xleftharpoonup/g, "\\xleftarrow"],
  [/\\xleftrightharpoons/g, "\\xleftrightarrow"],
  [/\\xrightharpoondown/g, "\\xrightarrow"],
  [/\\xrightharpoonup/g, "\\xrightarrow"],
  [/\\xrightleftharpoons/g, "\\xleftrightarrow"],
  [/\\xlongequal/g, "\\xrightarrow"],
];

function normalizeMathPreviewForKatex(expression: string): {
  expression: string;
  note?: string;
} {
  let normalized = expression;

  for (const [pattern, replacement] of MATH_PREVIEW_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return {
    expression: normalized,
    note: normalized === expression ? undefined : "preview-safe",
  };
}

function buildMathTagPreviewExpression(request: MathBuilderRequest): {
  expression: string;
  note?: string;
} {
  if (request.tagAction === "newtagform") {
    return {
      expression: `\\text{${request.tagName.trim() || "tag"}}\\quad ${
        request.tagLeft.trim() || "("
      }1${request.tagRight.trim() || ")"}`,
      note: "tag sample",
    };
  }

  if (request.tagAction === "usetagform") {
    return {
      expression: `\\text{use tag form: }${request.tagName.trim() || "default"}`,
      note: "semantic",
    };
  }

  return {
    expression: `\\text{reference: }${request.tagRefLabel.trim() || "eq:example"}`,
    note: "semantic",
  };
}

const MATH_BEGIN_REGEX = /\\begin\{[^}]+}\s*(?:\[[^\]]+])?/;
const MATH_END_REGEX = /\\end\{[^}]+}/;

function extractGeneratedMathBody(generatedCode: string): string {
  const beginMatch = generatedCode.match(MATH_BEGIN_REGEX);
  if (!beginMatch || beginMatch.index === undefined) return generatedCode;
  const bodyStart = beginMatch.index + beginMatch[0].length;
  const endMatch = generatedCode.slice(bodyStart).match(MATH_END_REGEX);
  if (!endMatch || endMatch.index === undefined) {
    return generatedCode.slice(bodyStart);
  }
  return generatedCode.slice(bodyStart, bodyStart + endMatch.index);
}

function stripMathPreviewLabels(value: string): string {
  return value
    .split("\n")
    .filter((line) => !line.trim().startsWith("\\label"))
    .join("\n")
    .trim();
}

const SiunitxBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onInsertCode,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_SIUNITX_REQUEST,
  );

  useActiveDocumentImport(
    "siunitx",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importSiunitx(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          importRequest((current) => ({
            ...current,
            ...imported,
          }));
        })
        .catch((caught) => {
          console.error("Failed to import siunitx setup:", caught);
          throw caught;
        });
    },
  );

  const { output, loading, error } = useDebouncedGenerate(
    generateSiunitx,
    request,
    "Failed to generate siunitx snippet:",
  );

  const updateText =
    (key: keyof Pick<
      SiunitxBuilderRequest,
      | "snippetMode"
      | "number"
      | "exponentMode"
      | "roundMode"
      | "listContent"
      | "rangeStart"
      | "rangeEnd"
      | "perMode"
      | "interUnitProduct"
      | "rangePhrase"
    >) =>
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      const value = inputValue(event);
      setRequest((current) => ({ ...current, [key]: value }));
    };

  const updateUnit = (
    index: number,
    patch: Partial<SiunitxUnitComponent>,
  ) => {
    setRequest((current) => ({
      ...current,
      units: current.units.map((unit, unitIndex) =>
        unitIndex === index ? { ...unit, ...patch } : unit,
      ),
    }));
  };

  const addUnit = () => {
    setRequest((current) => ({
      ...current,
      units: [
        ...current.units,
        { prefix: "", unit: "\\second", power: "", per: current.units.length > 0 },
      ],
    }));
  };

  const removeUnit = (index: number) => {
    setRequest((current) => ({
      ...current,
      units:
        current.units.length <= 1
          ? current.units
          : current.units.filter((_, unitIndex) => unitIndex !== index),
    }));
  };

  const isSetup = request.snippetMode === "setup";
  const generatedBlocks = isSetup
    ? [{ blockId: "siunitx-setup", code: output?.code || "" }]
    : [];
  const siunitxTarget = isSetup ? "preamble setup" : "body snippet";
  const siunitxWarningCount =
    (output?.warnings.length || 0) + (request.compatibilityWarnings?.length || 0);

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-success)">
                <FontAwesomeIcon icon={faSquareRootAlt} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.siunitx.title", {
                  defaultValue: "Siunitx Units",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.siunitx.description", {
                defaultValue:
                  "Generate SI numbers, units, quantities, ranges, lists, and setup.",
              })}
            </Text>
          </Box>
          <Button
            size="xs"
            variant="subtle"
            color="var(--app-text-muted)"
            onClick={() => setRequest(DEFAULT_SIUNITX_REQUEST)}
          >
            New siunitx snippet
          </Button>
        </Group>

        <Paper withBorder p="xs" radius="md">
          <Group gap="xs" justify="space-between" wrap="wrap">
            <Group gap="xs" wrap="wrap">
              <Badge size="sm" variant="light" color="var(--app-success)">
                {request.snippetMode}
              </Badge>
              <Badge size="sm" variant="outline" color="var(--app-text-muted)">
                {siunitxTarget}
              </Badge>
              <Badge size="sm" variant="light" color="var(--app-accent-color)">
                siunitx
              </Badge>
              <Badge
                size="sm"
                variant="light"
                color={siunitxWarningCount ? "orange" : "green"}
              >
                {siunitxWarningCount
                  ? `${siunitxWarningCount} diagnostics`
                  : "clean"}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed">
              {isSetup
                ? "The package review switch applies setup snippets."
                : "Body snippets can be inserted directly at the cursor."}
            </Text>
          </Group>
        </Paper>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        {output?.warnings.map((warning, index) => (
          <Alert
            key={`${warning.code}-${index}`}
            color={warning.severity === "error" ? "red" : "orange"}
            variant="light"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Text size="sm" fw={600}>
              {warning.code}
            </Text>
            <Text size="xs">{warning.message}</Text>
          </Alert>
        ))}

        <BuilderActivationBar
          builderId="siunitx"
          managedPackageIds={["siunitx"]}
          output={output}
          generatedBlocks={generatedBlocks}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1, minWidth: 420 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        Builder controls
                      </Text>
                      <Text size="xs" c="dimmed">
                        Choose a snippet type, then edit the number, unit,
                        range, or setup fields that apply.
                      </Text>
                    </Box>
                    <Badge size="xs" variant="dot" color="var(--app-success)">
                      {siunitxTarget}
                    </Badge>
                  </Group>
                  <NativeSelect
                    size="xs"
                    label="Snippet type"
                    data={SIUNITX_SNIPPET_MODES}
                    value={request.snippetMode}
                    onChange={updateText("snippetMode")}
                  />

                  {request.snippetMode !== "unit" && !isSetup && (
                    <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                      <TextInput
                        size="xs"
                        label="Number"
                        value={request.number}
                        onChange={(event) =>
                          setRequest((current) => ({
                            ...current,
                            number: inputValue(event),
                          }))
                        }
                      />
                      <NativeSelect
                        size="xs"
                        label="Exponent"
                        data={[
                          { value: "input", label: "As input" },
                          { value: "scientific", label: "Scientific" },
                          { value: "engineering", label: "Engineering" },
                          { value: "fixed", label: "Fixed" },
                        ]}
                        value={request.exponentMode}
                        onChange={updateText("exponentMode")}
                      />
                      <NativeSelect
                        size="xs"
                        label="Round"
                        data={[
                          { value: "none", label: "None" },
                          { value: "places", label: "Places" },
                          { value: "figures", label: "Figures" },
                          { value: "uncertainty", label: "Uncertainty" },
                        ]}
                        value={request.roundMode}
                        onChange={updateText("roundMode")}
                      />
                    </SimpleGrid>
                  )}

                  {(request.roundMode === "places" ||
                    request.roundMode === "figures") &&
                    !isSetup && (
                      <NumberInput
                        size="xs"
                        label="Round precision"
                        min={0}
                        max={20}
                        value={request.roundPrecision}
                        onChange={(value) =>
                          setRequest((current) => ({
                            ...current,
                            roundPrecision: Number(value) || 0,
                          }))
                        }
                      />
                    )}

                  {request.snippetMode === "qtylist" && (
                    <Textarea
                      size="xs"
                      label="List values"
                      description="Separate values with semicolons"
                      value={request.listContent}
                      onChange={(event) =>
                        setRequest((current) => ({
                          ...current,
                          listContent: inputValue(event),
                        }))
                      }
                      minRows={3}
                    />
                  )}

                  {request.snippetMode === "qtyrange" && (
                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                      <TextInput
                        size="xs"
                        label="Range start"
                        value={request.rangeStart}
                        onChange={(event) =>
                          setRequest((current) => ({
                            ...current,
                            rangeStart: inputValue(event),
                          }))
                        }
                      />
                      <TextInput
                        size="xs"
                        label="Range end"
                        value={request.rangeEnd}
                        onChange={(event) =>
                          setRequest((current) => ({
                            ...current,
                            rangeEnd: inputValue(event),
                          }))
                        }
                      />
                    </SimpleGrid>
                  )}

                  {isSetup && (
                    <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                      <NativeSelect
                        size="xs"
                        label="Per mode"
                        data={["power", "fraction", "symbol"]}
                        value={request.perMode}
                        onChange={updateText("perMode")}
                      />
                      <NativeSelect
                        size="xs"
                        label="Inter-unit product"
                        data={["thin", "tight", "cdot"]}
                        value={request.interUnitProduct}
                        onChange={updateText("interUnitProduct")}
                      />
                      <NativeSelect
                        size="xs"
                        label="Range phrase"
                        data={[
                          { value: "to", label: "to" },
                          { value: "--", label: "--" },
                        ]}
                        value={request.rangePhrase}
                        onChange={updateText("rangePhrase")}
                      />
                    </SimpleGrid>
                  )}
                </Stack>
              </Paper>

              {!isSetup && request.snippetMode !== "num" && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="sm">
                    <Group justify="space-between">
                      <Text size="sm" fw={600}>
                        Unit builder
                      </Text>
                      <NativeSelect
                        size="xs"
                        aria-label="Unit preset"
                        data={[
                          { value: "", label: "Preset" },
                          ...SIUNITX_PRESETS.map(({ value, label }) => ({
                            value,
                            label,
                          })),
                        ]}
                        value=""
                        onChange={(event) => {
                          const value = inputValue(event);
                          if (!value) return;
                          const preset = SIUNITX_PRESETS.find(
                            (item) => item.value === value,
                          );
                          if (preset) {
                            setRequest((current) => ({
                              ...current,
                              units: preset.units,
                            }));
                          }
                        }}
                        w={180}
                      />
                    </Group>
                    {request.units.map((unit, index) => (
                      <Group key={`${index}-${unit.unit}`} gap="xs" align="end">
                        <Select
                          size="xs"
                          label={index === 0 ? "Prefix" : undefined}
                          aria-label={
                            index > 0 ? `Unit ${index + 1} prefix` : undefined
                          }
                          data={SIUNITX_PREFIXES}
                          value={unit.prefix}
                          searchable
                          onChange={(value) =>
                            updateUnit(index, { prefix: value || "" })
                          }
                          w={105}
                        />
                        <Select
                          size="xs"
                          label={index === 0 ? "Unit" : undefined}
                          aria-label={
                            index > 0 ? `Unit ${index + 1} unit` : undefined
                          }
                          data={SIUNITX_UNITS}
                          value={unit.unit}
                          searchable
                          onChange={(value) =>
                            updateUnit(index, { unit: value || "\\meter" })
                          }
                          style={{ flex: 1 }}
                        />
                        <NativeSelect
                          size="xs"
                          label={index === 0 ? "Power" : undefined}
                          aria-label={
                            index > 0 ? `Unit ${index + 1} power` : undefined
                          }
                          data={SIUNITX_POWERS}
                          value={unit.power}
                          onChange={(event) =>
                            updateUnit(index, { power: inputValue(event) })
                          }
                          w={86}
                        />
                        <Switch
                          size="sm"
                          label="per"
                          checked={unit.per}
                          disabled={index === 0}
                          onChange={(event) =>
                            updateUnit(index, {
                              per: inputChecked(event),
                            })
                          }
                        />
                        <ActionIcon
                          size="sm"
                          variant="subtle"
                          color="var(--app-danger)"
                          disabled={request.units.length <= 1}
                          onClick={() => removeUnit(index)}
                          aria-label="Remove siunitx unit component"
                        >
                          <FontAwesomeIcon icon={faTrash} />
                        </ActionIcon>
                      </Group>
                    ))}
                    <Button size="xs" variant="light" onClick={addUnit}>
                      Add unit component
                    </Button>
                  </Stack>
                </Paper>
              )}
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 320 }}>
            <Stack gap="md">
              <SiunitxLivePreview request={request} output={output} />
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      Generated siunitx code
                    </Text>
                    <Badge size="xs" variant="light" color="var(--app-success)">
                      {isSetup ? "preamble" : "body"}
                    </Badge>
                  </Group>
                  <Textarea
                    className="studio-local-output"
                    readOnly
                    autosize
                    minRows={isSetup ? 7 : 3}
                    maxRows={12}
                    aria-label="Generated siunitx code"
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  <Group justify="space-between">
                    <Group gap={6}>
                      {output?.requirements.map((requirement) => (
                        <Badge
                          key={requirement.packageId}
                          size="xs"
                          variant="outline"
                          color="var(--app-text-muted)"
                        >
                          {requirement.packageId}
                        </Badge>
                      ))}
                    </Group>
                    <Button
                      size="xs"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      disabled={isSetup || !output?.code.trim()}
                      onClick={() => output?.code && onInsertCode(output.code)}
                    >
                      {t("packageStudio.live.stage", { defaultValue: "Preview insertion" })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const SiunitxLivePreview: React.FC<{
  request: SiunitxBuilderRequest;
  output: BuilderOutput | null;
}> = React.memo(({ request, output }) => {
  const isSetup = request.snippetMode === "setup";
  const unitPreview = siunitxUnitPreview(request.units);
  const listValues = request.listContent
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean);
  const activeNumberOptions = [
    request.exponentMode !== "input" ? `exponent: ${request.exponentMode}` : "",
    request.roundMode !== "none" ? `round: ${request.roundMode}` : "",
    request.roundMode === "places" || request.roundMode === "figures"
      ? `precision: ${request.roundPrecision}`
      : "",
  ].filter(Boolean);

  const previewTitle = isSetup
    ? "Setup preview"
    : request.snippetMode === "num"
      ? "Number preview"
      : request.snippetMode === "unit"
        ? "Unit preview"
        : request.snippetMode === "qtylist"
          ? "List preview"
          : request.snippetMode === "qtyrange"
            ? "Range preview"
            : "Quantity preview";

  const previewValue = (() => {
    if (isSetup) {
      return `per-mode ${request.perMode}, product ${request.interUnitProduct}, ranges ${request.rangePhrase}`;
    }
    if (request.snippetMode === "num") return request.number || "—";
    if (request.snippetMode === "unit") return unitPreview;
    if (request.snippetMode === "qtylist") {
      return `${listValues.join(", ") || "—"} ${unitPreview}`.trim();
    }
    if (request.snippetMode === "qtyrange") {
      return `${request.rangeStart || "—"} – ${request.rangeEnd || "—"} ${unitPreview}`.trim();
    }
    return `${request.number || "—"} ${unitPreview}`.trim();
  })();

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Live siunitx preview
          </Text>
          <Badge size="xs" variant="light" color="var(--app-success)">
            {request.snippetMode}
          </Badge>
        </Group>
        <Paper p="sm" radius="sm" bg="var(--app-surface)">
          <Stack gap={4}>
            <Text size="xs" c="dimmed" fw={500}>
              {previewTitle}
            </Text>
            <Text size="lg" fw={600}>
              {previewValue}
            </Text>
            {!isSetup && request.snippetMode !== "num" && (
              <Text size="xs" c="dimmed">
                Compound unit: {unitPreview}
              </Text>
            )}
          </Stack>
        </Paper>
        <Group gap={6}>
          {activeNumberOptions.map((option) => (
            <Badge key={option} size="xs" variant="light" color="var(--app-accent-color)">
              {option}
            </Badge>
          ))}
          {isSetup && (
            <>
              <Badge size="xs" variant="light" color="violet">
                per {request.perMode}
              </Badge>
              <Badge size="xs" variant="light" color="violet">
                product {request.interUnitProduct}
              </Badge>
            </>
          )}
          {output?.warnings.length ? (
            <Badge size="xs" variant="light" color="var(--app-warning)">
              {output.warnings.length} warning
              {output.warnings.length === 1 ? "" : "s"}
            </Badge>
          ) : (
            <Badge size="xs" variant="light" color="var(--app-success)">
              no warnings
            </Badge>
          )}
        </Group>
      </Stack>
    </Paper>
  );
});

const SIUNITX_PREFIX_LABEL_MAP = new Map(
  SIUNITX_PREFIXES.map((item) => [
    item.value,
    item.label.split("·")[0].trim(),
  ]),
);
const SIUNITX_UNIT_LABEL_MAP = new Map(
  SIUNITX_UNITS.map((item) => [item.value, item.label.split("·")[0].trim()]),
);

const siunitxUnitPreview = (units: SiunitxUnitComponent[]) => {
  const parts = units.map((unit, index) => {
    const prefix = SIUNITX_PREFIX_LABEL_MAP.get(unit.prefix) || unit.prefix;
    const unitLabel = SIUNITX_UNIT_LABEL_MAP.get(unit.unit) || unit.unit;
    const power = siunitxPowerLabel(unit.power);
    const separator = unit.per ? "/" : index === 0 ? "" : " · ";
    const prefixLabel = prefix && prefix !== "none" ? `${prefix} ` : "";
    return `${separator}${prefixLabel}${unitLabel}${power}`;
  });
  return parts.join("") || "unit";
};

const SIUNITX_POWER_REGEX = /^\^\{(.+)\}$/;

const siunitxPowerLabel = (power: string) => {
  if (!power) return "";
  if (power === "\\squared") return "²";
  if (power === "\\cubed") return "³";
  const match = power.match(SIUNITX_POWER_REGEX);
  return match ? toSuperscript(match[1]) : power;
};

const toSuperscript = (value: string) =>
  value
    .replace(/-/g, "⁻")
    .replace(/0/g, "⁰")
    .replace(/1/g, "¹")
    .replace(/2/g, "²")
    .replace(/3/g, "³")
    .replace(/4/g, "⁴")
    .replace(/5/g, "⁵")
    .replace(/6/g, "⁶")
    .replace(/7/g, "⁷")
    .replace(/8/g, "⁸")
    .replace(/9/g, "⁹");

/**
 * Provides a memo boundary per preview row. Cell edits rebuild only the edited
 * row's arrays, so untouched preview rows skip re-creating cell elements on
 * each keystroke. This component renders a fragment so the cells stay direct
 * children of the CSS grid.
 */
const TablePreviewRow: React.FC<{
  rowIndex: number;
  cells: readonly string[];
  styles?: readonly TableCellStyle[];
  spans?: readonly TableCellSpan[];
  columnAlignments: readonly string[];
  hlines: boolean;
  vlines: boolean;
}> = React.memo(
  ({ rowIndex, cells, styles, spans, columnAlignments, hlines, vlines }) => (
    <>
      {cells.map((cell, columnIndex) => {
        const span = spans?.[columnIndex] ?? {
          rowSpan: 1,
          colSpan: 1,
          hidden: false,
        };
        if (span.hidden) return null;
        const style = styles?.[columnIndex];
        const align = tableCssAlign(
          style?.alignment || columnAlignments[columnIndex],
        );
        return (
          <Box
            key={`preview-${rowIndex}-${columnIndex}`}
            p={6}
            style={{
              gridColumn: `span ${span.colSpan}`,
              gridRow: `span ${span.rowSpan}`,
              borderBottom: hlines
                ? "1px solid var(--app-border-color)"
                : undefined,
              borderRight: vlines
                ? "1px solid var(--app-border-color)"
                : undefined,
              fontWeight: style?.bold || rowIndex === 0 ? 700 : 400,
              fontStyle: style?.italic ? "italic" : undefined,
              backgroundColor: style?.backgroundColor || undefined,
              color: style?.textColor || undefined,
              textAlign: align,
              minHeight: 32 * span.rowSpan,
              display: "flex",
              alignItems: tableCssVerticalAlign(style?.verticalAlignment),
              justifyContent:
                align === "right"
                  ? "flex-end"
                  : align === "center"
                    ? "center"
                    : "flex-start",
            }}
          >
            <Text size="xs" truncate>
              {cell || "—"}
            </Text>
          </Box>
        );
      })}
    </>
  ),
);

const TablePreview: React.FC<{
  request: TableBuilderRequest;
  scroll: ReturnType<typeof useTableScroll>;
}> = React.memo(({
  request,
  scroll,
}) => (
  <Paper withBorder p="sm" radius="md">
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          Table sketch
        </Text>
        <Badge size="xs" variant="light" color="cyan">
          {request.mode}
        </Badge>
      </Group>
      <Box {...scroll} style={{ overflowX: "auto" }}>
        <Box
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${request.columns}, minmax(70px, 1fr))`,
            borderTop:
              request.hlines || request.mode === "booktabs"
                ? "2px solid var(--app-accent-color)"
                : "1px solid var(--app-border-color)",
            minWidth: request.columns * 76,
          }}
        >
          {request.cells.map((row, rowIndex) => (
            <TablePreviewRow
              key={`preview-row-${rowIndex}`}
              rowIndex={rowIndex}
              cells={row}
              styles={request.cellStyles[rowIndex]}
              spans={request.cellSpans[rowIndex]}
              columnAlignments={request.columnAlignments}
              hlines={request.hlines}
              vlines={request.vlines}
            />
          ))}
        </Box>
      </Box>
      {(request.caption || request.label) && (
        <Text size="xs" c="dimmed">
          {request.caption || "Untitled table"}
          {request.label ? ` · ${request.label}` : ""}
        </Text>
      )}
    </Stack>
  </Paper>
));

const GraphicxPreview: React.FC<{ request: GraphicxBuilderRequest }> = React.memo(({
  request,
}) => (
  <Paper withBorder p="sm" radius="md">
    <Stack gap="xs">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          Figure sketch
        </Text>
        <Badge size="xs" variant="light" color="var(--app-warning)">
          {request.useFigure ? "figure" : "includegraphics"}
        </Badge>
      </Group>
      <Box
        style={{
          height: 240,
          borderRadius: 8,
          background: "var(--app-panel-bg)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 18,
        }}
      >
        <Box
          style={{
            width: request.width ? 190 : 150,
            height: request.height ? 130 : 115,
            borderRadius: 8,
            border: "1px dashed var(--app-warning)",
            background: "var(--app-surface)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: request.angle ? `rotate(${request.angle}deg)` : undefined,
            transition:
              "width 120ms cubic-bezier(0.22, 1, 0.36, 1), height 120ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <Stack gap={2} align="center">
            <FontAwesomeIcon icon={faImage} />
            <Text size="xs" c="dimmed" maw={160} ta="center" truncate>
              {request.filePath || "imagefile"}
            </Text>
          </Stack>
        </Box>
      </Box>
      {request.useFigure && (
        <Text size="xs" c="dimmed" ta="center">
          {request.caption || "Caption"}
        </Text>
      )}
    </Stack>
  </Paper>
));

type ListingsColorKey = keyof CodeHighlightingBuilderRequest["lstColors"];

const CodeHighlightingBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onInsertCode,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_CODE_HIGHLIGHTING_REQUEST,
  );
  const [snippetSource, setSnippetSource] = useDraftState("snippetSource", CODE_SNIPPET_SAMPLE);
  const [snippetOutput, setSnippetOutput] = useState("");
  const [snippetLoading, setSnippetLoading] = useState(true);
  const [snippetError, setSnippetError] = useState<string | null>(null);
  const hasGeneratedSnippetRef = useRef(false);
  const { options: codeOptions } = useBuilderOptions("code-highlighting");
  const codeOptionByKey = useMemo(
    () =>
      new Map(
        codeOptions.map((item) => [`${item.packageId}:${item.option}`, item]),
      ),
    [codeOptions],
  );
  const codeOption = (option: string) =>
    codeOptionByKey.get(`${request.engine}:${option}`);

  useActiveDocumentImport(
    "code-highlighting",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importCodeHighlighting(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent() || imported.engine === "none") return;
          importRequest((current) => ({
            ...current,
            ...imported,
            language: ensureSupportedCodeLanguage(
              imported.engine,
              imported.language || current.language,
            ),
          }));
        })
        .catch((caught) => {
          console.error("Failed to import code highlighting setup:", caught);
          throw caught;
        });
    },
  );

  useEffect(() => {
    if (!activeFilePath || !analysis || activeFileContent) return;
    const installedEngine = analysis.packages.some(
      (packageId) => packageId.toLowerCase() === "minted",
    )
      ? "minted"
      : analysis.packages.some(
            (packageId) => packageId.toLowerCase() === "listings",
          )
        ? "listings"
        : null;
    if (!installedEngine) return;
    importRequest((current) =>
      current.engine === installedEngine
        ? current
        : { ...current, engine: installedEngine },
    );
  }, [activeFilePath, activeFileContent, analysis]);

  const { output, loading, error } = useDebouncedGenerate(
    generateCodeHighlighting,
    request,
    "Failed to generate code highlighting setup:",
  );

  const codeDraft = React.useContext(BuilderDraftContext);
  const refreshCode = React.useContext(StudioContext)?.refresh;
  useLayoutEffect(() => {
    if (codeDraft?.snippet !== undefined) {
      codeDraft.snippetPending = true;
      codeDraft.snippetError = undefined;
      refreshCode?.();
    }
  }, [request, snippetSource, codeDraft, refreshCode]);
  useEffect(() => {
    let mounted = true;

    const buildSnippet = async () => {
      if (hasGeneratedSnippetRef.current) {
        setSnippetLoading(true);
      }
      hasGeneratedSnippetRef.current = true;
      setSnippetError(null);
      try {
        const generated = await generateCodeHighlightingSnippet(
          request,
          snippetSource,
        );
        if (mounted) {
          if (codeDraft?.snippet !== undefined) {
            codeDraft.snippet = generated;
            codeDraft.snippetPending = false;
            refreshCode?.();
          }
          setSnippetOutput(generated);
        }
      } catch (caught) {
        if (!mounted) return;
        console.error("Failed to generate code highlighting snippet:", caught);
        if (codeDraft?.snippet !== undefined) {
          codeDraft.snippetPending = false;
          codeDraft.snippetError = String(caught);
          refreshCode?.();
        }
        setSnippetError(String(caught));
      } finally {
        if (mounted) setSnippetLoading(false);
      }
    };

    if (!hasGeneratedSnippetRef.current) {
      void buildSnippet();
      return () => {
        mounted = false;
      };
    }

    const timeoutId = window.setTimeout(() => void buildSnippet(), 90);

    return () => {
      mounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [request, snippetSource]);

  const updateBoolean =
    (key: keyof Pick<
      CodeHighlightingBuilderRequest,
      "showNumbers" | "breakLines" | "showFrame"
    >) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const checked = inputChecked(event);
      setRequest((current) => ({
        ...current,
        [key]: checked,
      }));
    };

  const updateColor = (key: ListingsColorKey, value: string) => {
    setRequest((current) => ({
      ...current,
      lstColors: {
        ...current.lstColors,
        [key]: value,
      },
    }));
  };

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="violet">
                <FontAwesomeIcon icon={faCode} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.codeHighlighting.title", {
                  defaultValue: "Code highlighting builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.codeHighlighting.description", {
                defaultValue:
                  "Generate listings or minted setup from the native Rust builder.",
              })}
            </Text>
          </Box>
          <Group gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={() => setRequest(DEFAULT_CODE_HIGHLIGHTING_REQUEST)}
            >
              {t("packageStudio.reset", { defaultValue: "Reset" })}
            </Button>
          </Group>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        {output?.warnings.map((warning, index) => (
          <Alert
            key={`${warning.code}-${index}`}
            color={warning.severity === "error" ? "red" : "orange"}
            variant="light"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Text size="sm" fw={600}>
              {warning.code}
            </Text>
            <Text size="xs">{warning.message}</Text>
          </Alert>
        ))}

        <BuilderActivationBar
          builderId="code-highlighting"
          managedPackageIds={["listings", "minted"]}
          output={output}
          generatedBlocks={[
            { blockId: "code-highlighting", code: output?.code || "" },
          ]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <details className="studio-presets">
          <summary>{t("packageStudio.presets.title", { defaultValue: "Presets" })}</summary>
        <BuilderPresetPanel
          builderId="code-highlighting"
          builderName="Code Highlighting"
          currentRequest={request}
          defaultRequest={DEFAULT_CODE_HIGHLIGHTING_REQUEST}
          requiredPackages={requiredPackagesFromOutput(output, [
            request.engine === "minted" ? "minted" : "listings",
          ])}
          onLoadPreset={(presetRequest) =>
            setRequest({
              ...presetRequest,
              language: ensureSupportedCodeLanguage(
                presetRequest.engine,
                presetRequest.language,
              ),
            })
          }
        />
        </details>

        <Group align="stretch" gap="md" style={{ minHeight: 0 }}>
          <Box style={{ flex: 1.1, minWidth: 360 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <NativeSelect
                    size="xs"
                    label={t("packageStudio.codeHighlighting.engine", {
                      defaultValue: "Highlighting engine",
                    })}
                    description={t("packageStudio.codeHighlighting.engineHint", {
                      defaultValue:
                        "Use listings for pure LaTeX, or minted for Pygments highlighting with shell-escape.",
                    })}
                    data={[
                      { value: "listings", label: "Listings" },
                      { value: "minted", label: "Minted" },
                    ]}
                    value={request.engine}
                    onChange={(event) => {
                      const value = inputValue(event);
                      setRequest((current) => {
                        const engine = value || "listings";
                        return {
                          ...current,
                          engine,
                          language: ensureSupportedCodeLanguage(
                            engine,
                            current.language,
                          ),
                        };
                      });
                    }}
                  />

                  {request.engine !== "none" && (
                    <Select
                      size="xs"
                      label={t("packageStudio.codeHighlighting.language", {
                        defaultValue: "Snippet language",
                      })}
                      description={t("packageStudio.codeHighlighting.languageHint", {
                        defaultValue:
                          "Used for generated lstlisting and minted body snippets.",
                      })}
                      data={codeLanguageOptions(request.engine)}
                      value={ensureSupportedCodeLanguage(
                        request.engine,
                        request.language,
                      )}
                      searchable
                      onChange={(value) =>
                        setRequest((current) => ({
                          ...current,
                          language: value || "python",
                        }))
                      }
                    />
                  )}

                  {request.engine !== "none" && (
                    <Group grow align="flex-start">
                      <Switch
                        size="sm"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.codeHighlighting.lineNumbers", {
                              defaultValue: "Line numbers",
                            })}
                            descriptor={codeOption(
                              request.engine === "minted" ? "linenos" : "numbers=left",
                            )}
                          />
                        }
                        checked={request.showNumbers}
                        onChange={updateBoolean("showNumbers")}
                      />
                      <Switch
                        size="sm"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.codeHighlighting.breakLines", {
                              defaultValue: "Break lines",
                            })}
                            descriptor={codeOption(
                              request.engine === "minted" ? "breaklines" : "breaklines=true",
                            )}
                          />
                        }
                        checked={request.breakLines}
                        onChange={updateBoolean("breakLines")}
                      />
                      <Switch
                        size="sm"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.codeHighlighting.frame", {
                              defaultValue: "Frame",
                            })}
                            descriptor={codeOption(
                              request.engine === "minted" ? "frame=lines" : "frame=single",
                            )}
                          />
                        }
                        checked={request.showFrame}
                        onChange={updateBoolean("showFrame")}
                      />
                    </Group>
                  )}
                </Stack>
              </Paper>

              {request.engine === "listings" && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="sm">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.codeHighlighting.listingsColors", {
                        defaultValue: "Listings colors",
                      })}
                    </Text>
                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
                      <ColorInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.codeHighlighting.keywords", {
                              defaultValue: "Keywords",
                            })}
                            descriptor={codeOption("keywordstyle")}
                          />
                        }
                        value={request.lstColors.keyword}
                        onChange={(value) => updateColor("keyword", value)}
                      />
                      <ColorInput
                        size="xs"
                        label={t("packageStudio.codeHighlighting.strings", {
                          defaultValue: "Strings",
                        })}
                        value={request.lstColors.string}
                        onChange={(value) => updateColor("string", value)}
                      />
                      <ColorInput
                        size="xs"
                        label={t("packageStudio.codeHighlighting.comments", {
                          defaultValue: "Comments",
                        })}
                        value={request.lstColors.comment}
                        onChange={(value) => updateColor("comment", value)}
                      />
                      <ColorInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={t("packageStudio.codeHighlighting.background", {
                              defaultValue: "Background",
                            })}
                            descriptor={codeOption("backgroundcolor")}
                          />
                        }
                        value={request.lstColors.background}
                        onChange={(value) => updateColor("background", value)}
                      />
                    </SimpleGrid>
                  </Stack>
                </Paper>
              )}

              {request.engine === "minted" && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="sm">
                    <Alert
                      variant="light"
                      color="var(--app-warning)"
                      icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
                    >
                      {t("packageStudio.codeHighlighting.mintedRequirement", {
                        defaultValue:
                          "Minted requires -shell-escape and Python with Pygments in the build environment.",
                      })}
                    </Alert>
                    <Select
                      size="xs"
                      label={
                        <OptionControlLabel
                          label={t("packageStudio.codeHighlighting.mintedStyle", {
                            defaultValue: "Minted style",
                          })}
                          descriptor={codeOption("style")}
                        />
                      }
                      data={MINTED_STYLE_OPTIONS}
                      value={request.mintedStyle}
                      searchable
                      onChange={(value) =>
                        setRequest((current) => ({
                          ...current,
                          mintedStyle: value || "friendly",
                        }))
                      }
                    />
                  </Stack>
                </Paper>
              )}

              {request.engine !== "none" && (
                <Paper withBorder p="sm" radius="md">
                  <Stack gap="xs">
                    <Group justify="space-between" gap="xs">
                      <Box>
                        <Text size="sm" fw={600}>
                          {t("packageStudio.codeHighlighting.snippetBuilder", {
                            defaultValue: "Body snippet builder",
                          })}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {t("packageStudio.codeHighlighting.snippetHint", {
                            defaultValue:
                              "Generate a code environment for the selected engine and language.",
                          })}
                        </Text>
                      </Box>
                      <Group gap={6}>
                        {snippetLoading && <Loader size="xs" />}
                        <Badge size="xs" variant="light" color="violet">
                          {request.language}
                        </Badge>
                      </Group>
                    </Group>
                    {snippetError && (
                      <Alert color="var(--app-danger)" variant="light">
                        {snippetError}
                      </Alert>
                    )}
                    <Textarea
                      size="xs"
                      label={t("packageStudio.codeHighlighting.sampleCode", {
                        defaultValue: "Code content",
                      })}
                      minRows={4}
                      autosize
                      value={snippetSource}
                      onChange={(event) => setSnippetSource(inputValue(event))}
                      styles={{
                        input: {
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          fontSize: 12,
                        },
                      }}
                    />
                    <Textarea
                      readOnly
                      size="xs"
                      label={t("packageStudio.codeHighlighting.generatedSnippet", {
                        defaultValue: "Generated body snippet",
                      })}
                      minRows={5}
                      autosize
                      value={snippetOutput}
                      styles={{
                        input: {
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          fontSize: 12,
                        },
                      }}
                    />
                    <Group justify="space-between" gap="xs">
                      <Text size="xs" c="dimmed">
                        {request.engine === "minted"
                          ? t("packageStudio.codeHighlighting.mintedSnippetNote", {
                              defaultValue:
                                "Apply the minted setup before compiling.",
                            })
                          : t("packageStudio.codeHighlighting.listingsSnippetNote", {
                              defaultValue:
                                "Apply the listings setup before compiling.",
                            })}
                      </Text>
                      <Button
                        size="xs"
                        leftSection={<FontAwesomeIcon icon={faPlus} />}
                        disabled={snippetLoading || Boolean(snippetError) || !snippetOutput.trim()}
                        onClick={() => onInsertCode(snippetOutput)}
                      >
                        {t("packageStudio.live.stage", {
                          defaultValue: "Preview insertion",
                        })}
                      </Button>
                    </Group>
                  </Stack>
                </Paper>
              )}
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 330 }}>
            <Stack gap="md" h="100%">
              <CodeHighlightingPreview request={request} />
              <Paper className="studio-local-output" withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.generatedCode", {
                        defaultValue: "Generated code",
                      })}
                    </Text>
                    <Group gap={6}>
                      {output?.buildProfile.shellEscapeRequired && (
                        <Badge size="xs" color="var(--app-warning)" variant="light">
                          shell-escape
                        </Badge>
                      )}
                      <Badge size="xs" variant="light" color="violet">
                        Rust
                      </Badge>
                    </Group>
                  </Group>
                  <Textarea
                    readOnly
                    autosize
                    minRows={6}
                    maxRows={12}
                    aria-label={t("packageStudio.generatedCode", {
                      defaultValue: "Generated code",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                  {output?.requirements.length ? (
                    <Group gap={6}>
                      {output.requirements.map((requirement) => (
                        <Badge
                          key={requirement.packageId}
                          size="xs"
                          variant="outline"
                          color="var(--app-text-muted)"
                        >
                          {requirement.packageId}
                        </Badge>
                      ))}
                    </Group>
                  ) : (
                    <Text size="xs" c="dimmed">
                      {t("packageStudio.noPackageOutput", {
                        defaultValue: "Package output disabled.",
                      })}
                    </Text>
                  )}
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const CodeHighlightingPreview: React.FC<{
  request: CodeHighlightingBuilderRequest;
}> = React.memo(({ request }) => {
  const colors = request.lstColors;
  const isMinted = request.engine === "minted";

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Live style sketch
          </Text>
          <Badge size="xs" variant="light" color={isMinted ? "orange" : "gray"}>
            {request.engine}
          </Badge>
        </Group>
        <Box
          style={{
            borderRadius: 8,
            border: request.showFrame
              ? "1px solid var(--app-border)"
              : "1px solid transparent",
            background:
              request.engine === "listings"
                ? colors.background
                : "var(--mantine-color-dark-7)",
            color:
              request.engine === "listings"
                ? "var(--mantine-color-dark-8)"
                : "var(--mantine-color-gray-2)",
            padding: 12,
            fontFamily:
              "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            fontSize: 12,
            lineHeight: 1.55,
            minHeight: 168,
            overflow: "hidden",
          }}
        >
          {request.engine === "none" ? (
            <Text size="xs" c="dimmed">
              Highlighting is disabled.
            </Text>
          ) : (
            <Box component="pre" m={0}>
              {request.showNumbers && <span style={{ opacity: 0.45 }}>1  </span>}
              <span style={{ color: isMinted ? "#ffcc66" : colors.keyword }}>
                function
              </span>{" "}
              solve
              <span style={{ color: isMinted ? "#89ddff" : colors.keyword }}>
                (
              </span>
              x
              <span style={{ color: isMinted ? "#89ddff" : colors.keyword }}>
                )
              </span>{" "}
              {"{\n"}
              {request.showNumbers && <span style={{ opacity: 0.45 }}>2  </span>}
              {"  "}
              <span style={{ color: isMinted ? "#c3e88d" : colors.string }}>
                "LaTeX"
              </span>{" "}
              + x
              {"\n"}
              {request.showNumbers && <span style={{ opacity: 0.45 }}>3  </span>}
              {"  "}
              <span style={{ color: isMinted ? "#676e95" : colors.comment }}>
                // generated package setup
              </span>
              {"\n}"}
            </Box>
          )}
        </Box>
      </Stack>
    </Paper>
  );
});

type FancyhdrTextKey =
  | "headerOddLeft"
  | "headerOddCenter"
  | "headerOddRight"
  | "headerEvenLeft"
  | "headerEvenCenter"
  | "headerEvenRight"
  | "footerOddLeft"
  | "footerOddCenter"
  | "footerOddRight"
  | "footerEvenLeft"
  | "footerEvenCenter"
  | "footerEvenRight";

const toggleOptionValue = (
  values: string[],
  option: string,
  checked: boolean,
) =>
  checked
    ? values.includes(option)
      ? values
      : [...values, option]
    : values.filter((value) => value !== option);

type RgbColor = [number, number, number];

const STANDARD_XCOLOR_PREVIEWS: Record<string, string> = {
  black: "#000000",
  blue: "#0000ff",
  brown: "#a52a2a",
  cyan: "#00ffff",
  darkgray: "#555555",
  gray: "#808080",
  green: "#008000",
  lightgray: "#d3d3d3",
  lime: "#00ff00",
  magenta: "#ff00ff",
  olive: "#808000",
  orange: "#ffa500",
  pink: "#ffc0cb",
  purple: "#800080",
  red: "#ff0000",
  teal: "#008080",
  violet: "#7f00ff",
  white: "#ffffff",
  yellow: "#ffff00",
};

const clampColor = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

const parseColorComponents = (value: string, count: number) => {
  const values = value.split(",").map((part) => Number(part.trim()));
  return values.length === count && values.every(Number.isFinite) ? values : null;
};

const hsvToRgb = (hue: number, saturation: number, brightness: number): RgbColor => {
  const h = ((hue % 1) + 1) % 1;
  const s = clampColor(saturation);
  const v = clampColor(brightness);
  const sector = Math.floor(h * 6);
  const fraction = h * 6 - sector;
  const p = v * (1 - s);
  const q = v * (1 - fraction * s);
  const t = v * (1 - (1 - fraction) * s);
  const choices: RgbColor[] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ];
  return choices[sector % 6].map((component) => component * 255) as RgbColor;
};

const xcolorDefinitionToRgb = (
  color: XcolorBuilderRequest["colors"][number],
): RgbColor | null => {
  const { model, value } = color;
  if (model === "HTML") {
    const hex = value.trim().replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
    return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as RgbColor;
  }

  if (model === "RGB") {
    const components = parseColorComponents(value, 3);
    return components?.every((component) => component >= 0 && component <= 255)
      ? (components as RgbColor)
      : null;
  }

  if (model === "rgb") {
    const components = parseColorComponents(value, 3);
    return components?.every((component) => component >= 0 && component <= 1)
      ? (components.map((component) => component * 255) as RgbColor)
      : null;
  }

  if (model === "cmy") {
    const components = parseColorComponents(value, 3);
    return components?.every((component) => component >= 0 && component <= 1)
      ? (components.map((component) => (1 - component) * 255) as RgbColor)
      : null;
  }

  if (model === "cmyk") {
    const components = parseColorComponents(value, 4);
    if (!components?.every((component) => component >= 0 && component <= 1)) return null;
    const [cyan, magenta, yellow, black] = components;
    return [
      255 * (1 - cyan) * (1 - black),
      255 * (1 - magenta) * (1 - black),
      255 * (1 - yellow) * (1 - black),
    ];
  }

  if (model === "hsb" || model === "HSB") {
    const components = parseColorComponents(value, 3);
    if (!components) return null;
    const divisor = model === "HSB" ? 255 : 1;
    if (!components.every((component) => component >= 0 && component <= divisor)) return null;
    return hsvToRgb(
      components[0] / divisor,
      components[1] / divisor,
      components[2] / divisor,
    );
  }

  if (model === "gray" || model === "Gray") {
    const components = parseColorComponents(value, 1);
    if (!components) return null;
    const divisor = model === "Gray" ? 15 : 1;
    if (components[0] < 0 || components[0] > divisor) return null;
    const channel = (components[0] / divisor) * 255;
    return [channel, channel, channel];
  }

  return null;
};

const rgbToHex = (rgb: RgbColor) =>
  `#${rgb
    .map((component) => Math.round(clampColor(component, 0, 255)).toString(16).padStart(2, "0"))
    .join("")}`;

const hexToXcolorValue = (hexValue: string, model: string) => {
  const hex = hexValue.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return "";
  const rgb = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as RgbColor;
  const normalized = rgb.map((component) => component / 255);
  const format = (value: number) => Number(value.toFixed(3)).toString();
  if (model === "HTML") return hex.toUpperCase();
  if (model === "RGB") return rgb.map(Math.round).join(",");
  if (model === "rgb") return normalized.map(format).join(",");
  if (model === "cmy") return normalized.map((component) => format(1 - component)).join(",");
  if (model === "cmyk") {
    const black = 1 - Math.max(...normalized);
    if (black >= 0.999) return "0,0,0,1";
    const [red, green, blue] = normalized;
    return [
      (1 - red - black) / (1 - black),
      (1 - green - black) / (1 - black),
      (1 - blue - black) / (1 - black),
      black,
    ]
      .map(format)
      .join(",");
  }
  const max = Math.max(...normalized);
  const min = Math.min(...normalized);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === normalized[0]) hue = ((normalized[1] - normalized[2]) / delta) % 6;
    else if (max === normalized[1]) hue = (normalized[2] - normalized[0]) / delta + 2;
    else hue = (normalized[0] - normalized[1]) / delta + 4;
    hue = ((hue / 6) + 1) % 1;
  }
  const saturation = max === 0 ? 0 : delta / max;
  if (model === "hsb") return [hue, saturation, max].map(format).join(",");
  if (model === "HSB") return [hue, saturation, max].map((value) => Math.round(value * 255)).join(",");
  const luminance = normalized[0] * 0.299 + normalized[1] * 0.587 + normalized[2] * 0.114;
  if (model === "gray") return format(luminance);
  if (model === "Gray") return Math.round(luminance * 15).toString();
  return hex.toUpperCase();
};

const getXcolorPreviewColor = (
  color: XcolorBuilderRequest["colors"][number],
) => {
  const rgb = xcolorDefinitionToRgb(color);
  return rgb ? rgbToHex(rgb) : null;
};

const getContrastingTextColor = (hex: string) => {
  const value = hex.replace(/^#/, "");
  const channels = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  const luminance =
    (channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114) / 255;
  return luminance > 0.62 ? "#111827" : "#ffffff";
};

const mixPreviewColors = (primary: string, secondary: string, percentage: number) => {
  const parse = (hex: string) =>
    [0, 2, 4].map((offset) => Number.parseInt(hex.replace(/^#/, "").slice(offset, offset + 2), 16)) as RgbColor;
  const first = parse(primary);
  const second = parse(secondary);
  const weight = clampColor(percentage, 0, 100) / 100;
  return rgbToHex(
    first.map((channel, index) => channel * weight + second[index] * (1 - weight)) as RgbColor,
  );
};

const builderOptionCache = new Map<
  string,
  BuilderPackageOptionDescriptor[]
>();
const builderOptionRequests = new Map<
  string,
  Promise<BuilderPackageOptionDescriptor[]>
>();

const loadBuilderOptions = (builderId: string) => {
  const cached = builderOptionCache.get(builderId);
  if (cached) return Promise.resolve(cached);

  const pending = builderOptionRequests.get(builderId);
  if (pending) return pending;

  const request = listBuilderOptions(builderId)
    .then((options) => {
      builderOptionCache.set(builderId, options);
      return options;
    })
    .finally(() => builderOptionRequests.delete(builderId));
  builderOptionRequests.set(builderId, request);
  return request;
};

const useBuilderOptions = (builderId: string) => {
  const [options, setOptions] = useState<BuilderPackageOptionDescriptor[]>(
    () => builderOptionCache.get(builderId) || [],
  );
  const [loading, setLoading] = useState(
    () => !builderOptionCache.has(builderId),
  );

  useEffect(() => {
    let mounted = true;
    const cached = builderOptionCache.get(builderId);
    if (cached) {
      setOptions(cached);
      setLoading(false);
      return () => {
        mounted = false;
      };
    }

    setLoading(true);
    void loadBuilderOptions(builderId)
      .then((loaded) => {
        if (mounted) setOptions(loaded);
      })
      .catch((caught) => {
        console.error("Failed to load builder package options:", caught);
        if (mounted) setOptions([]);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [builderId]);

  return { options, loading };
};

const OptionControlLabel: React.FC<{
  label: React.ReactNode;
  descriptor?: BuilderPackageOptionDescriptor;
}> = React.memo(({ label, descriptor }) => (
  <Group gap={4} wrap="nowrap">
    <Text span size="xs">
      {label}
    </Text>
    {descriptor && (
      <Tooltip
        multiline
        w={300}
        label={
          <Stack gap={4}>
            <Text size="xs" fw={600}>
              {descriptor.label} · {descriptor.option}
            </Text>
            <Text size="xs">{descriptor.description}</Text>
          </Stack>
        }
      >
        <ActionIcon
          component="span"
          role="button"
          size={24}
          radius="xl"
          variant="subtle"
          color="var(--app-text-muted)"
          aria-label={`More about ${descriptor.label}`}
          tabIndex={0}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            if (event.key === " ") {
              event.preventDefault();
            }
          }}
          style={{ cursor: "help", flexShrink: 0 }}
        >
          <FontAwesomeIcon icon={faCircleInfo} style={{ width: 11 }} />
        </ActionIcon>
      </Tooltip>
    )}
  </Group>
));

const ACTIONABLE_OPTION_KINDS = new Set([
  "flag",
  "choice",
  "dimension",
  "keyValue",
  "color",
]);

const PackageOptionCatalog: React.FC<{
  builderId: string;
  activePackageId?: string;
  selectedOptions: string[];
  onChangeOptions: (options: string[]) => void;
}> = React.memo(({ builderId, activePackageId, selectedOptions, onChangeOptions }) => {
  const { t } = useTranslation();
  const { options, loading } = useBuilderOptions(builderId);

  const groupedEntries = useMemo(() => {
    const normalizedPackage = activePackageId?.toLowerCase();
    const groups = new Map<string, BuilderPackageOptionDescriptor[]>();
    for (const option of options) {
      if (
        normalizedPackage &&
        option.packageId.toLowerCase() !== normalizedPackage
      ) {
        continue;
      }
      if (!ACTIONABLE_OPTION_KINDS.has(option.valueKind)) {
        continue;
      }
      const key = option.group || "Options";
      const list = groups.get(key);
      if (list) list.push(option);
      else groups.set(key, [option]);
    }
    return Array.from(groups.entries()).map(([group, groupOptions]) => {
      const exclusiveByGroup = new Map<
        string,
        BuilderPackageOptionDescriptor[]
      >();
      const regularOptions: BuilderPackageOptionDescriptor[] = [];
      for (const item of groupOptions) {
        if (item.exclusiveGroup) {
          const list = exclusiveByGroup.get(item.exclusiveGroup);
          if (list) list.push(item);
          else exclusiveByGroup.set(item.exclusiveGroup, [item]);
        } else {
          regularOptions.push(item);
        }
      }
      return {
        group,
        exclusiveGroups: Array.from(exclusiveByGroup.entries()),
        regularOptions,
      };
    });
  }, [activePackageId, options]);

  const selectedOptionSet = useMemo(
    () => new Set(selectedOptions),
    [selectedOptions],
  );

  if (!loading && groupedEntries.length === 0) return null;

  const optionMatches = (
    value: string,
    descriptor: BuilderPackageOptionDescriptor,
  ) =>
    value === descriptor.option ||
    value.startsWith(`${descriptor.option}=`) ||
    descriptor.choices.some((choice) => value === choice.value);

  const removeMatchingOptions = (
    current: string[],
    descriptors: BuilderPackageOptionDescriptor[],
  ) =>
    current.filter(
      (value) =>
        !descriptors.some((descriptor) => optionMatches(value, descriptor)),
    );

  const setDescriptorValue = (
    descriptor: BuilderPackageOptionDescriptor,
    nextValue: string | null,
  ) => {
    const base = removeMatchingOptions(selectedOptions, [descriptor]);
    const value = (nextValue || "").trim();
    if (!value) {
      onChangeOptions(base);
      return;
    }

    if (descriptor.valueKind === "flag") {
      onChangeOptions([...base, descriptor.option]);
      return;
    }

    const suffix = descriptor.valueKind === "dimension" && descriptor.unit
      ? descriptor.unit
      : "";
    onChangeOptions([...base, `${descriptor.option}=${value}${suffix}`]);
  };

  const getDescriptorValue = (descriptor: BuilderPackageOptionDescriptor) => {
    const match = selectedOptions.find((value) =>
      optionMatches(value, descriptor),
    );
    if (!match) return "";
    if (match === descriptor.option) return "true";
    if (match.includes("=")) {
      const rawValue = match.split("=").slice(1).join("=");
      return descriptor.unit && rawValue.endsWith(descriptor.unit)
        ? rawValue.slice(0, -descriptor.unit.length)
        : rawValue;
    }
    return match;
  };

  return (
    <Paper withBorder p="xs" radius="md">
      <Stack gap={8}>
        <Group justify="space-between">
          <Group gap={6}>
            <FontAwesomeIcon
              icon={faWandMagicSparkles}
              style={{ color: "var(--app-accent-color)", width: 13 }}
            />
            <Text size="xs" fw={600}>
              {t("packageStudio.optionCatalog.title", {
                defaultValue: "Available package options",
              })}
            </Text>
          </Group>
          {loading && <Loader size="xs" />}
        </Group>

        {groupedEntries.map(({ group, exclusiveGroups, regularOptions }) => (
          <Stack key={group} gap={4}>
            <Text size="xs" fw={500} c="dimmed">
              {group}
            </Text>
            {exclusiveGroups.map(([exclusiveGroup, exclusiveOptions]) => {
              const selectedExclusive =
                exclusiveOptions.find((item) =>
                  selectedOptionSet.has(item.option),
                )?.option || AUTO_OPTION_VALUE;
              return (
                <Box
                  key={`${group}-${exclusiveGroup}`}
                  px="xs"
                  py={6}
                  style={{
                    border: "1px solid var(--mantine-color-default-border)",
                    borderRadius: "var(--mantine-radius-sm)",
                  }}
                >
                  <NativeSelect
                    size="xs"
                    label={
                      <OptionControlLabel
                        label={group}
                        descriptor={
                          exclusiveOptions.find(
                            (item) => item.option === selectedExclusive,
                          ) || exclusiveOptions[0]
                        }
                      />
                    }
                    data={[
                      {
                        value: AUTO_OPTION_VALUE,
                        label: t("packageStudio.optionCatalog.auto", {
                          defaultValue: "Auto",
                        }),
                      },
                      ...exclusiveOptions.map((item) => ({
                        value: item.option,
                        label: item.label.replace(/^Driver:\s*/i, ""),
                      })),
                    ]}
                    value={selectedExclusive}
                    onChange={(event) => {
                      const value = inputValue(event);
                      const base = removeMatchingOptions(
                        selectedOptions,
                        exclusiveOptions,
                      );
                      onChangeOptions(
                        value && value !== AUTO_OPTION_VALUE
                          ? [...base, value]
                          : base,
                      );
                    }}
                  />
                </Box>
              );
            })}

            <SimpleGrid cols={{ base: 1, md: 2 }} spacing={5}>
              {regularOptions.map((item) => (
                  <Box
                    key={`${item.packageId}-${item.option}`}
                    px="xs"
                    py={6}
                    style={{
                      border: "1px solid var(--mantine-color-default-border)",
                      borderRadius: "var(--mantine-radius-sm)",
                    }}
                  >
                    {item.valueKind === "flag" && (
                      <Switch
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={item.label}
                            descriptor={item}
                          />
                        }
                        checked={selectedOptionSet.has(item.option)}
                        onChange={(event) => {
                          const checked = inputChecked(event);
                          setDescriptorValue(item, checked ? "true" : null);
                        }}
                      />
                    )}
                    {item.valueKind === "choice" && (
                      <Select
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={item.label}
                            descriptor={item}
                          />
                        }
                        data={item.choices.map((choice) => ({
                          value: choice.value,
                          label: choice.label,
                        }))}
                        value={getDescriptorValue(item) || null}
                        placeholder={item.defaultValue || undefined}
                        clearable
                        onChange={(value) => setDescriptorValue(item, value)}
                      />
                    )}
                    {item.valueKind === "dimension" && (
                      <NumberInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={item.label}
                            descriptor={item}
                          />
                        }
                        suffix={item.unit ? ` ${item.unit}` : undefined}
                        value={Number.parseFloat(getDescriptorValue(item)) || ""}
                        placeholder={item.defaultValue || undefined}
                        onChange={(value) =>
                          setDescriptorValue(
                            item,
                            value === "" ? null : String(value),
                          )
                        }
                      />
                    )}
                    {(item.valueKind === "keyValue" ||
                      item.valueKind === "color") && (
                      <TextInput
                        size="xs"
                        label={
                          <OptionControlLabel
                            label={item.label}
                            descriptor={item}
                          />
                        }
                        value={getDescriptorValue(item)}
                        placeholder={item.defaultValue || undefined}
                        onChange={(event) =>
                          setDescriptorValue(item, inputValue(event))
                        }
                      />
                    )}
                  </Box>
                ))}
            </SimpleGrid>
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
});

const buildEnumitemDraftPreview = (
  draft: typeof DEFAULT_ENUMITEM_DRAFT,
) => {
  const name = draft.name.trim() || "questions";
  const baseType =
    draft.inline && ["enumerate", "itemize"].includes(draft.baseType)
      ? `${draft.baseType}*`
      : draft.baseType;
  const options: string[] = [];

  if (draft.baseType !== "description" && draft.label.trim()) {
    options.push(`label=${draft.label.trim()}`);
  }
  if (draft.spacing === "nosep") options.push("nosep");
  if (draft.spacing === "noitemsep") options.push("noitemsep");
  if (draft.spacing === "half") options.push("itemsep=0.5ex");
  if (draft.wide) options.push("wide=0pt");
  if (draft.leftMarginStar) options.push("leftmargin=*");
  const font = `${draft.bold ? "\\bfseries" : ""}${draft.italic ? "\\itshape" : ""}`;
  if (font) options.push(`font=${font}`);
  if (draft.align !== "default") options.push(`align=${draft.align}`);
  if (draft.baseType === "enumerate") {
    if (draft.resume) options.push("resume");
    if (draft.start && draft.start !== 1) options.push(`start=${draft.start}`);
  }

  return `\\newlist{${name}}{${baseType}}{3}\n\\setlist[${name}]{${options.join(", ")}}`;
};

const EnumitemBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_ENUMITEM_REQUEST,
  );
  const [draft, setDraft] = useDraftState("listDraft", DEFAULT_ENUMITEM_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingListName, setEditingListName] = useDraftState<string | null>("editingList", null);

  useActiveDocumentImport(
    "enumitem",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importEnumitem(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          importRequest(imported);
          setDraft(DEFAULT_ENUMITEM_DRAFT);
          setEditingListName(null);
          setFormError(null);
        })
        .catch((caught) => {
          console.error("Failed to import enumitem setup:", caught);
          throw caught;
        });
    },
  );

  useEffect(() => {
    // The full import already sets inline. Late analysis must not overwrite edits.
    if (!activeFilePath || !analysis || activeFileContent) return;
    const declaration = analysis.declarations.find(
      (item) =>
        (item.kind === "usePackage" || item.kind === "requirePackage") &&
        item.name.toLowerCase() === "enumitem",
    );
    if (!declaration) return;
    setRequest((current) => ({
      ...current,
      inline: declaration.options.some(
        (option) => option.trim().toLowerCase() === "inline",
      ),
    }));
  }, [activeFilePath, activeFileContent, analysis]);

  const { output, loading, error } = useDebouncedGenerate(
    generateEnumitem,
    request,
    "Failed to generate enumitem setup:",
  );

  const resetCustomListDraft = () => {
    setDraft(DEFAULT_ENUMITEM_DRAFT);
    setEditingListName(null);
    setFormError(null);
  };

  const saveCustomList = () => {
    const name = draft.name.trim();
    if (!/^[A-Za-z]+$/.test(name)) {
      setFormError(
        t("packageStudio.enumitem.invalidName", {
          defaultValue: "Use only letters in the list name.",
        }),
      );
      return;
    }
    if (
      request.customLists.some(
        (list) =>
          list.name.toLowerCase() === name.toLowerCase() &&
          list.name !== editingListName,
      )
    ) {
      setFormError(
        t("packageStudio.enumitem.duplicateName", {
          defaultValue: "A custom list with this name already exists.",
        }),
      );
      return;
    }

    setRequest((current) => ({
      ...current,
      inline:
        current.inline ||
        (draft.inline && ["enumerate", "itemize"].includes(draft.baseType)),
      customLists: [
        ...current.customLists.filter(
          (list) => list.name !== editingListName,
        ),
        {
          name,
          baseType: draft.baseType,
          inline: draft.inline,
          label: draft.baseType === "description" ? "" : draft.label,
          spacing: draft.spacing,
          wide: draft.wide,
          leftMarginStar: draft.leftMarginStar,
          bold: draft.bold,
          italic: draft.italic,
          align: draft.align,
          resume: draft.resume,
          start: draft.start,
        },
      ],
    }));
    resetCustomListDraft();
  };

  const startEditingCustomList = (
    list: EnumitemBuilderRequest["customLists"][number],
  ) => {
    setEditingListName(list.name);
    setDraft({
      name: list.name,
      baseType: list.baseType,
      inline: list.inline,
      label: list.label,
      spacing: list.spacing,
      wide: list.wide,
      leftMarginStar: list.leftMarginStar,
      bold: list.bold,
      italic: list.italic,
      align: list.align,
      resume: list.resume,
      start: list.start,
    });
    setFormError(null);
  };

  const removeCustomList = (name: string) => {
    setRequest((current) => ({
      ...current,
      customLists: current.customLists.filter((list) => list.name !== name),
    }));
    if (editingListName === name) resetCustomListDraft();
  };

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="indigo">
                <FontAwesomeIcon icon={faListOl} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.enumitem.title", {
                  defaultValue: "Enumitem list builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.enumitem.description", {
                defaultValue:
                  "Configure list spacing, labels, inline lists, and reusable custom environments.",
              })}
            </Text>
          </Box>
          <Button
            size="xs"
            variant="subtle"
            color="var(--app-text-muted)"
            onClick={() => {
              setRequest(DEFAULT_ENUMITEM_REQUEST);
              resetCustomListDraft();
            }}
          >
            {t("packageStudio.reset", { defaultValue: "Reset" })}
          </Button>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        <BuilderActivationBar
          builderId="enumitem"
          managedPackageIds={["enumitem"]}
          output={output}
          generatedBlocks={[
            { blockId: "enumitem-setup", code: output?.code || "" },
          ]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1.1, minWidth: 420 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        {t("packageStudio.enumitem.globalSettings", {
                          defaultValue: "Global list settings",
                        })}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.enumitem.globalHint", {
                          defaultValue:
                            "These settings apply to standard itemize and enumerate lists.",
                        })}
                      </Text>
                    </Box>
                    <Switch
                      size="xs"
                      label={t("packageStudio.enumitem.inline", {
                        defaultValue: "Inline lists",
                      })}
                      checked={request.inline}
                      onChange={(event) => {
                        const checked = inputChecked(event);
                        setRequest((current) => ({
                          ...current,
                          inline: checked,
                        }));
                      }}
                    />
                  </Group>
                  <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.spacing", {
                        defaultValue: "Spacing",
                      })}
                      data={ENUMITEM_SPACING_OPTIONS}
                      value={request.globalSpacing}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setRequest((current) => ({
                          ...current,
                          globalSpacing: value || "default",
                        }));
                      }}
                    />
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.itemize", {
                        defaultValue: "Itemize label",
                      })}
                      data={ENUMITEM_ITEMIZE_LABELS}
                      value={request.itemizeLabel}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setRequest((current) => ({
                          ...current,
                          itemizeLabel: value || "default",
                        }));
                      }}
                    />
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.enumerate", {
                        defaultValue: "Enumerate label",
                      })}
                      data={ENUMITEM_ENUMERATE_LABELS}
                      value={request.enumerateLabel}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setRequest((current) => ({
                          ...current,
                          enumerateLabel: value || "default",
                        }));
                      }}
                    />
                  </SimpleGrid>
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        {t("packageStudio.enumitem.customList", {
                          defaultValue: "Custom list creator",
                        })}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.enumitem.customListHint", {
                          defaultValue:
                            "Create named environments like questions, tasks, or steps.",
                        })}
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="indigo">
                      {editingListName ? "Edit" : "\\newlist"}
                    </Badge>
                  </Group>

                  {formError && (
                    <Alert color="var(--app-warning)" variant="light">
                      {formError}
                    </Alert>
                  )}

                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.enumitem.listName", {
                        defaultValue: "List name",
                      })}
                      placeholder="questions"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={draft.name}
                      onChange={(event) => {
                        const value = inputValue(event).replace(
                          /[^A-Za-z]/g,
                          "",
                        );
                        setDraft((current) => ({
                          ...current,
                          name: value,
                        }));
                      }}
                    />
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.baseType", {
                        defaultValue: "Base type",
                      })}
                      data={[
                        { value: "enumerate", label: "Enumerate" },
                        { value: "itemize", label: "Itemize" },
                        { value: "description", label: "Description" },
                      ]}
                      value={draft.baseType}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setDraft((current) => ({
                          ...current,
                          baseType: value || "enumerate",
                          label:
                            value === "itemize" ? "\\bullet" : "\\arabic*.",
                        }));
                      }}
                    />
                  </SimpleGrid>

                  {draft.baseType !== "description" && (
                    <Stack gap={6}>
                      <Group gap={5} wrap="wrap">
                        {(draft.baseType === "enumerate"
                          ? ENUMITEM_CUSTOM_ENUM_LABELS
                          : ENUMITEM_CUSTOM_ITEMIZE_LABELS
                        ).map((preset) => (
                          <Button
                            key={preset.value}
                            size="compact-xs"
                            variant={
                              draft.label === preset.value ? "light" : "default"
                            }
                            onClick={() =>
                              setDraft((current) => ({
                                ...current,
                                label: preset.value,
                              }))
                            }
                          >
                            {preset.label}
                          </Button>
                        ))}
                      </Group>
                      <TextInput
                        size="xs"
                        label={t("packageStudio.enumitem.labelPattern", {
                          defaultValue: "Label pattern",
                        })}
                        value={draft.label}
                        onChange={(event) => {
                          const value = inputValue(event);
                          setDraft((current) => ({
                            ...current,
                            label: value,
                          }));
                        }}
                      />
                    </Stack>
                  )}

                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.listSpacing", {
                        defaultValue: "List spacing",
                      })}
                      data={ENUMITEM_SPACING_OPTIONS}
                      value={draft.spacing}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setDraft((current) => ({
                          ...current,
                          spacing: value || "default",
                        }));
                      }}
                    />
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.enumitem.align", {
                        defaultValue: "Label alignment",
                      })}
                      data={[
                        { value: "default", label: "Default" },
                        { value: "left", label: "Left" },
                        { value: "parleft", label: "Parbox left" },
                      ]}
                      value={draft.align}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setDraft((current) => ({
                          ...current,
                          align: value || "default",
                        }));
                      }}
                    />
                  </SimpleGrid>

                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <Switch
                      size="xs"
                      label={t("packageStudio.enumitem.inlineCustom", {
                        defaultValue: "Inline environment",
                      })}
                      checked={draft.inline}
                      disabled={draft.baseType === "description"}
                      onChange={(event) => {
                        const checked = inputChecked(event);
                        setDraft((current) => ({
                          ...current,
                          inline: checked,
                        }));
                      }}
                    />
                    <Switch
                      size="xs"
                      label="wide=0pt"
                      checked={draft.wide}
                      onChange={(event) => {
                        const checked = inputChecked(event);
                        setDraft((current) => ({
                          ...current,
                          wide: checked,
                        }));
                      }}
                    />
                    <Switch
                      size="xs"
                      label="leftmargin=*"
                      checked={draft.leftMarginStar}
                      onChange={(event) => {
                        const checked = inputChecked(event);
                        setDraft((current) => ({
                          ...current,
                          leftMarginStar: checked,
                        }));
                      }}
                    />
                    <Group gap="xs" wrap="nowrap">
                      <Tooltip label="Bold label">
                        <ActionIcon
                          size="sm"
                          variant={draft.bold ? "filled" : "default"}
                          aria-label="Bold label"
                          aria-pressed={draft.bold}
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              bold: !current.bold,
                            }))
                          }
                        >
                          <FontAwesomeIcon icon={faBold} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label="Italic label">
                        <ActionIcon
                          size="sm"
                          variant={draft.italic ? "filled" : "default"}
                          aria-label="Italic label"
                          aria-pressed={draft.italic}
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              italic: !current.italic,
                            }))
                          }
                        >
                          <FontAwesomeIcon icon={faItalic} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </SimpleGrid>

                  {draft.baseType === "enumerate" && (
                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                      <Switch
                        size="xs"
                        label={t("packageStudio.enumitem.resume", {
                          defaultValue: "Resume numbering",
                        })}
                        checked={draft.resume}
                        onChange={(event) => {
                          const checked = inputChecked(event);
                          setDraft((current) => ({
                            ...current,
                            resume: checked,
                          }));
                        }}
                      />
                      <NumberInput
                        size="xs"
                        label={t("packageStudio.enumitem.start", {
                          defaultValue: "Start value",
                        })}
                        min={1}
                        value={draft.start ?? ""}
                        onChange={(value) =>
                          setDraft((current) => ({
                            ...current,
                            start:
                              value === "" ? null : Number.parseInt(String(value), 10),
                          }))
                        }
                      />
                    </SimpleGrid>
                  )}

                  <Group gap="xs">
                    <Button
                      size="xs"
                      leftSection={
                        <FontAwesomeIcon
                          icon={editingListName ? faCheck : faPlus}
                        />
                      }
                      onClick={saveCustomList}
                    >
                      {editingListName
                        ? t("packageStudio.enumitem.saveList", {
                            defaultValue: "Save changes",
                          })
                        : t("packageStudio.enumitem.addList", {
                            defaultValue: "Add custom list",
                          })}
                    </Button>
                    {editingListName && (
                      <Button
                        size="xs"
                        variant="default"
                        onClick={resetCustomListDraft}
                      >
                        {t("common.cancel", { defaultValue: "Cancel" })}
                      </Button>
                    )}
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 330 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Text size="sm" fw={600}>
                    {editingListName
                      ? t("packageStudio.enumitem.editPreview", {
                          defaultValue: "Edited list preview",
                        })
                      : t("packageStudio.enumitem.preview", {
                          defaultValue: "New list preview",
                        })}
                  </Text>
                  <Textarea
                    readOnly
                    autosize
                    minRows={4}
                    aria-label={
                      editingListName
                        ? t("packageStudio.enumitem.editPreview", {
                            defaultValue: "Edited list preview",
                          })
                        : t("packageStudio.enumitem.preview", {
                            defaultValue: "New list preview",
                          })
                    }
                    value={buildEnumitemDraftPreview(draft)}
                    styles={{
                      input: {
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                      },
                    }}
                  />
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.enumitem.activeLists", {
                        defaultValue: "Custom lists",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="indigo">
                      {request.customLists.length}
                    </Badge>
                  </Group>
                  {request.customLists.length === 0 ? (
                    <Text size="xs" c="dimmed">
                      {t("packageStudio.enumitem.noLists", {
                        defaultValue: "No custom lists defined yet.",
                      })}
                    </Text>
                  ) : (
                    <Stack gap={6}>
                      {request.customLists.map((list) => (
                        <Box
                          key={list.name}
                          px="xs"
                          py={8}
                          style={{
                            border:
                              "1px solid var(--mantine-color-default-border)",
                            borderRadius: "var(--mantine-radius-sm)",
                          }}
                        >
                          <Group justify="space-between" gap="xs" wrap="nowrap">
                            <Box style={{ minWidth: 0 }}>
                              <Text size="xs" fw={600} truncate>
                                {list.name}
                              </Text>
                              <Text size="xs" c="dimmed" truncate>
                                {list.baseType}
                                {list.inline ? "*" : ""} · {list.spacing}
                              </Text>
                            </Box>
                            <Group gap={2} wrap="nowrap">
                              <Tooltip
                                label={t("packageStudio.enumitem.editList", {
                                  defaultValue: "Edit custom list",
                                })}
                              >
                                <ActionIcon
                                  size="sm"
                                  variant={
                                    editingListName === list.name
                                      ? "light"
                                      : "subtle"
                                  }
                                  aria-label={t(
                                    "packageStudio.enumitem.editList",
                                    { defaultValue: "Edit custom list" },
                                  )}
                                  onClick={() => startEditingCustomList(list)}
                                >
                                  <FontAwesomeIcon icon={faPen} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip
                                label={t("packageStudio.enumitem.removeList", {
                                  defaultValue: "Remove custom list",
                                })}
                              >
                                <ActionIcon
                                  size="sm"
                                  variant="subtle"
                                  color="var(--app-danger)"
                                  aria-label={t(
                                    "packageStudio.enumitem.removeList",
                                    { defaultValue: "Remove custom list" },
                                  )}
                                  onClick={() => removeCustomList(list.name)}
                                >
                                  <FontAwesomeIcon icon={faTrash} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Group>
                        </Box>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Paper>

              <Paper className="studio-local-output" withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.generatedCode", {
                        defaultValue: "Generated code",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="indigo">
                      Rust
                    </Badge>
                  </Group>
                  <Textarea
                    readOnly
                    autosize
                    minRows={8}
                    maxRows={16}
                    aria-label={t("packageStudio.generatedCode", {
                      defaultValue: "Generated code",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                      },
                    }}
                  />
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const FancyhdrBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_FANCYHDR_REQUEST,
  );
  const [activeTextKey, setActiveTextKey] =
    useDraftState<FancyhdrTextKey>("activeTextKey", "headerOddRight");
  const [customOptionDraft, setCustomOptionDraft] = useDraftState("customOption", "");
  const [previewMode, setPreviewMode] = useDraftState<"visual" | "code">("previewMode", "visual");
  const [previewZoom, setPreviewZoom] = useDraftState("previewZoom", 100);
  const twoSide = request.documentType === "twoside";

  useActiveDocumentImport(
    "fancyhdr",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importFancyhdr(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          importRequest((current) => ({
            ...current,
            ...imported,
            packageOptions:
              imported.packageOptions.length > 0
                ? imported.packageOptions
                : current.packageOptions,
          }));
        })
        .catch((caught) => {
          console.error("Failed to import fancyhdr setup:", caught);
          throw caught;
        });
    },
  );

  useEffect(() => {
    if (!activeFilePath || !analysis || activeFileContent) return;
    const declaration = analysis.declarations.find(
      (item) =>
        (item.kind === "usePackage" || item.kind === "requirePackage") &&
        item.name.toLowerCase() === "fancyhdr",
    );
    if (!declaration) return;
    setRequest((current) => ({
      ...current,
      packageOptions: declaration.options,
    }));
  }, [activeFilePath, activeFileContent, analysis]);

  const { output, loading, error } = useDebouncedGenerate(
    generateFancyhdr,
    request,
    "Failed to generate fancyhdr setup:",
  );

  const updateText = (key: FancyhdrTextKey) => (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const value = inputValue(event);
    setRequest((current) => ({ ...current, [key]: value }));
  };

  const updateRule =
    (key: "headRuleWidth" | "footRuleWidth") => (value: string | number) => {
      const numeric =
        typeof value === "number" ? value : Number.parseFloat(value);
      setRequest((current) => ({
        ...current,
        [key]: Number.isFinite(numeric) ? numeric : current[key],
      }));
    };

  const handleChangeFancyhdrOptions = useCallback(
    (packageOptions: string[]) => {
      setRequest((current) => ({
        ...current,
        packageOptions,
      }));
    },
    [],
  );

  const applyPreset = (preset: (typeof FANCYHDR_PRESETS)[number]) => {
    setRequest((current) => ({
      ...preset.request,
      packageOptions: Array.from(
        new Set([...current.packageOptions, ...preset.request.packageOptions]),
      ),
    }));
    setActiveTextKey("headerOddRight");
  };

  const insertCommandIntoActiveField = useCallback(
    (command: string) => {
      setRequest((current) => {
        const existing = current[activeTextKey] || "";
        const separator = existing.trim().length > 0 ? " " : "";
        return {
          ...current,
          [activeTextKey]: `${existing}${separator}${command}`,
        };
      });
    },
    [activeTextKey],
  );

  const textHandlers = useMemo(
    () => ({
      headerOddLeft: updateText("headerOddLeft"),
      headerOddCenter: updateText("headerOddCenter"),
      headerOddRight: updateText("headerOddRight"),
      footerOddLeft: updateText("footerOddLeft"),
      footerOddCenter: updateText("footerOddCenter"),
      footerOddRight: updateText("footerOddRight"),
      headerEvenLeft: updateText("headerEvenLeft"),
      headerEvenCenter: updateText("headerEvenCenter"),
      headerEvenRight: updateText("headerEvenRight"),
      footerEvenLeft: updateText("footerEvenLeft"),
      footerEvenCenter: updateText("footerEvenCenter"),
      footerEvenRight: updateText("footerEvenRight"),
    }),
    [],
  );

  const addCustomPackageOption = () => {
    const value = customOptionDraft.trim();
    if (!value || request.packageOptions.includes(value)) return;
    setRequest((current) => ({
      ...current,
      packageOptions: [...current.packageOptions, value],
    }));
    setCustomOptionDraft("");
  };

  const removePackageOption = (option: string) => {
    setRequest((current) => ({
      ...current,
      packageOptions: current.packageOptions.filter((item) => item !== option),
    }));
  };

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="indigo">
                <FontAwesomeIcon icon={faFileLines} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.fancyhdr.title", {
                  defaultValue: "Fancyhdr builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.fancyhdr.description", {
                defaultValue:
                  "Configure headers, footers, page style, and rule widths.",
              })}
            </Text>
          </Box>
          <Group gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={() => setRequest(DEFAULT_FANCYHDR_REQUEST)}
            >
              {t("packageStudio.reset", { defaultValue: "Reset" })}
            </Button>
          </Group>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        <BuilderActivationBar
          builderId="fancyhdr"
          managedPackageIds={["fancyhdr"]}
          output={output}
          generatedBlocks={[
            { blockId: "fancyhdr-setup", code: output?.code || "" },
          ]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1.1, minWidth: 430 }}>
            <Stack gap="md">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        {t("packageStudio.fancyhdr.presets", {
                          defaultValue: "Layout presets",
                        })}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.fancyhdr.presetsHint", {
                          defaultValue:
                            "Start from a common page-style pattern, then adjust fields below.",
                        })}
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="indigo">
                      {FANCYHDR_PRESETS.length} presets
                    </Badge>
                  </Group>
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    {FANCYHDR_PRESETS.map((preset) => (
                      <Button
                        key={preset.id}
                        variant="default"
                        size="xs"
                        justify="flex-start"
                        onClick={() => applyPreset(preset)}
                        styles={{
                          inner: { justifyContent: "flex-start" },
                          label: { width: "100%" },
                        }}
                      >
                        <Box ta="left">
                          <Text size="xs" fw={600}>
                            {preset.label}
                          </Text>
                          <Text size="xs" c="dimmed" fw={400} truncate>
                            {preset.description}
                          </Text>
                        </Box>
                      </Button>
                    ))}
                  </SimpleGrid>
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
                  <NativeSelect
                    size="xs"
                    label={t("packageStudio.fancyhdr.documentType", {
                      defaultValue: "Document type",
                    })}
                    data={[
                      { value: "oneside", label: "One side" },
                      { value: "twoside", label: "Two side" },
                    ]}
                    value={request.documentType}
                    onChange={(event) => {
                      const value = inputValue(event);
                      setRequest((current) => ({
                        ...current,
                        documentType: value || "oneside",
                      }));
                    }}
                  />
                  <TextInput
                    size="xs"
                    label={t("packageStudio.fancyhdr.pageStyle", {
                      defaultValue: "Page style",
                    })}
                    value={request.pageStyle}
                    onChange={(event) => {
                      const value = inputValue(event);
                      setRequest((current) => ({
                        ...current,
                        pageStyle: value,
                      }));
                    }}
                  />
                  <Switch
                    mt={24}
                    label={t("packageStudio.fancyhdr.clearFields", {
                      defaultValue: "Clear header and footer fields",
                    })}
                    checked={request.clearFields}
                    onChange={(event) => {
                      const checked = inputChecked(event);
                      setRequest((current) => ({
                        ...current,
                        clearFields: checked,
                      }));
                    }}
                  />
                </SimpleGrid>
              </Paper>

              <PackageOptionCatalog
                builderId="fancyhdr"
                selectedOptions={request.packageOptions}
                onChangeOptions={handleChangeFancyhdrOptions}
              />

              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        {t("packageStudio.fancyhdr.customOptions", {
                          defaultValue: "Advanced package options",
                        })}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.fancyhdr.customOptionsHint", {
                          defaultValue:
                            "Add extra fancyhdr package options.",
                        })}
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="var(--app-text-muted)">
                      {request.packageOptions.length}
                    </Badge>
                  </Group>
                  <Group gap="xs" align="flex-end">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.fancyhdr.customOption", {
                        defaultValue: "Custom option",
                      })}
                      placeholder="nocheck"
                      value={customOptionDraft}
                      onChange={(event) =>
                        setCustomOptionDraft(inputValue(event))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addCustomPackageOption();
                        }
                      }}
                      style={{ flex: 1 }}
                    />
                    <Button
                      size="xs"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      onClick={addCustomPackageOption}
                    >
                      {t("packageStudio.add", { defaultValue: "Add" })}
                    </Button>
                  </Group>
                  {request.packageOptions.length > 0 && (
                    <Group gap={6}>
                      {request.packageOptions.map((option) => (
                        <Badge
                          key={option}
                          variant="outline"
                          color="var(--app-text-muted)"
                          rightSection={
                            <ActionIcon
                              size={14}
                              variant="transparent"
                              color="var(--app-text-muted)"
                              aria-label={`Remove ${option}`}
                              onClick={() => removePackageOption(option)}
                            >
                              <FontAwesomeIcon icon={faXmark} />
                            </ActionIcon>
                          }
                        >
                          {option}
                        </Badge>
                      ))}
                    </Group>
                  )}
                </Stack>
              </Paper>

              <HeaderFooterGrid
                title={t("packageStudio.fancyhdr.oddPage", {
                  defaultValue: "Odd / one-sided page",
                })}
                activeField={activeTextKey}
                fieldKeys={ODD_FANCYHDR_FIELD_KEYS}
                headerLeft={request.headerOddLeft}
                headerCenter={request.headerOddCenter}
                headerRight={request.headerOddRight}
                footerLeft={request.footerOddLeft}
                footerCenter={request.footerOddCenter}
                footerRight={request.footerOddRight}
                onHeaderLeft={textHandlers.headerOddLeft}
                onHeaderCenter={textHandlers.headerOddCenter}
                onHeaderRight={textHandlers.headerOddRight}
                onFooterLeft={textHandlers.footerOddLeft}
                onFooterCenter={textHandlers.footerOddCenter}
                onFooterRight={textHandlers.footerOddRight}
                onFieldFocus={setActiveTextKey}
                onInsertCommand={insertCommandIntoActiveField}
              />

              {twoSide && (
                <HeaderFooterGrid
                  title={t("packageStudio.fancyhdr.evenPage", {
                    defaultValue: "Even page",
                  })}
                  activeField={activeTextKey}
                  fieldKeys={EVEN_FANCYHDR_FIELD_KEYS}
                  headerLeft={request.headerEvenLeft}
                  headerCenter={request.headerEvenCenter}
                  headerRight={request.headerEvenRight}
                  footerLeft={request.footerEvenLeft}
                  footerCenter={request.footerEvenCenter}
                  footerRight={request.footerEvenRight}
                  onHeaderLeft={textHandlers.headerEvenLeft}
                  onHeaderCenter={textHandlers.headerEvenCenter}
                  onHeaderRight={textHandlers.headerEvenRight}
                  onFooterLeft={textHandlers.footerEvenLeft}
                  onFooterCenter={textHandlers.footerEvenCenter}
                  onFooterRight={textHandlers.footerEvenRight}
                  onFieldFocus={setActiveTextKey}
                  onInsertCommand={insertCommandIntoActiveField}
                />
              )}

              <Paper withBorder p="sm" radius="md">
                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                  <NumberInput
                    size="xs"
                    label={t("packageStudio.fancyhdr.headRule", {
                      defaultValue: "Header rule width (pt)",
                    })}
                    min={0}
                    step={0.1}
                    value={request.headRuleWidth}
                    onChange={updateRule("headRuleWidth")}
                  />
                  <NumberInput
                    size="xs"
                    label={t("packageStudio.fancyhdr.footRule", {
                      defaultValue: "Footer rule width (pt)",
                    })}
                    min={0}
                    step={0.1}
                    value={request.footRuleWidth}
                    onChange={updateRule("footRuleWidth")}
                  />
                </SimpleGrid>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 330 }}>
            <Stack gap="md" h="100%">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Group gap={6}>
                      <Button
                        size="xs"
                        variant={previewMode === "visual" ? "filled" : "default"}
                        onClick={() => setPreviewMode("visual")}
                      >
                        {t("packageStudio.fancyhdr.visual", {
                          defaultValue: "Visual",
                        })}
                      </Button>
                      <Button
                        size="xs"
                        variant={previewMode === "code" ? "filled" : "default"}
                        onClick={() => setPreviewMode("code")}
                      >
                        {t("packageStudio.generatedCode", {
                          defaultValue: "Generated code",
                        })}
                      </Button>
                    </Group>
                    <Badge size="xs" variant="light" color="indigo">
                      Rust
                    </Badge>
                  </Group>
                  {previewMode === "visual" ? (
                    <>
                      <Group gap="xs" justify="space-between">
                        <Text size="xs" c="dimmed">
                          {t("packageStudio.fancyhdr.previewZoom", {
                            defaultValue: "Preview zoom",
                          })}
                        </Text>
                        <Group gap={4}>
                          {[80, 100, 120].map((zoom) => (
                            <Button
                              key={zoom}
                              size="compact-xs"
                              variant={previewZoom === zoom ? "filled" : "default"}
                              onClick={() => setPreviewZoom(zoom)}
                            >
                              {zoom}%
                            </Button>
                          ))}
                        </Group>
                      </Group>
                      <FancyhdrPreview request={request} zoom={previewZoom} />
                    </>
                  ) : (
                    <Textarea
                      readOnly
                      autosize
                      minRows={16}
                      maxRows={22}
                      aria-label={t("packageStudio.generatedCode", {
                        defaultValue: "Generated code",
                      })}
                      value={output?.code || ""}
                      styles={{
                        input: {
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          fontSize: 12,
                        },
                      }}
                    />
                  )}
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const ODD_FANCYHDR_FIELD_KEYS = {
  headerLeft: "headerOddLeft",
  headerCenter: "headerOddCenter",
  headerRight: "headerOddRight",
  footerLeft: "footerOddLeft",
  footerCenter: "footerOddCenter",
  footerRight: "footerOddRight",
} as const;

const EVEN_FANCYHDR_FIELD_KEYS = {
  headerLeft: "headerEvenLeft",
  headerCenter: "headerEvenCenter",
  headerRight: "headerEvenRight",
  footerLeft: "footerEvenLeft",
  footerCenter: "footerEvenCenter",
  footerRight: "footerEvenRight",
} as const;

const HeaderFooterGrid: React.FC<{
  title: string;
  activeField: FancyhdrTextKey;
  fieldKeys: {
    headerLeft: FancyhdrTextKey;
    headerCenter: FancyhdrTextKey;
    headerRight: FancyhdrTextKey;
    footerLeft: FancyhdrTextKey;
    footerCenter: FancyhdrTextKey;
    footerRight: FancyhdrTextKey;
  };
  headerLeft: string;
  headerCenter: string;
  headerRight: string;
  footerLeft: string;
  footerCenter: string;
  footerRight: string;
  onHeaderLeft: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onHeaderCenter: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onHeaderRight: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFooterLeft: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFooterCenter: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFooterRight: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFieldFocus: (key: FancyhdrTextKey) => void;
  onInsertCommand: (command: string) => void;
}> = React.memo(({
  title,
  activeField,
  fieldKeys,
  headerLeft,
  headerCenter,
  headerRight,
  footerLeft,
  footerCenter,
  footerRight,
  onHeaderLeft,
  onHeaderCenter,
  onHeaderRight,
  onFooterLeft,
  onFooterCenter,
  onFooterRight,
  onFieldFocus,
  onInsertCommand,
}) => {
  const { t } = useTranslation();
  const activeLabel = Object.entries(fieldKeys).find(
    ([, key]) => key === activeField,
  )?.[0];

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" gap="xs">
          <Box>
            <Text size="sm" fw={600}>
              {title}
            </Text>
            <Text size="xs" c="dimmed">
              {t("packageStudio.fancyhdr.quickCommandHint", {
                defaultValue:
                  "Focus a field, then insert common fancyhdr commands.",
              })}
            </Text>
          </Box>
          <Badge size="xs" variant="light" color="indigo">
            {activeLabel || "field"}
          </Badge>
        </Group>
        <Group gap={5}>
          {FANCYHDR_COMMAND_CHIPS.map((command) => (
            <Button
              key={command.value}
              size="compact-xs"
              variant="default"
              onClick={() => onInsertCommand(command.value)}
            >
              {command.label}
            </Button>
          ))}
        </Group>
        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.headerLeft", {
              defaultValue: "Header left",
            })}
            value={headerLeft}
            onChange={onHeaderLeft}
            onFocus={() => onFieldFocus(fieldKeys.headerLeft)}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.headerCenter", {
              defaultValue: "Header center",
            })}
            value={headerCenter}
            onChange={onHeaderCenter}
            onFocus={() => onFieldFocus(fieldKeys.headerCenter)}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.headerRight", {
              defaultValue: "Header right",
            })}
            value={headerRight}
            onChange={onHeaderRight}
            onFocus={() => onFieldFocus(fieldKeys.headerRight)}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.footerLeft", {
              defaultValue: "Footer left",
            })}
            value={footerLeft}
            onChange={onFooterLeft}
            onFocus={() => onFieldFocus(fieldKeys.footerLeft)}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.footerCenter", {
              defaultValue: "Footer center",
            })}
            value={footerCenter}
            onChange={onFooterCenter}
            onFocus={() => onFieldFocus(fieldKeys.footerCenter)}
          />
          <TextInput
            size="xs"
            label={t("packageStudio.fancyhdr.footerRight", {
              defaultValue: "Footer right",
            })}
            value={footerRight}
            onChange={onFooterRight}
            onFocus={() => onFieldFocus(fieldKeys.footerRight)}
          />
        </SimpleGrid>
      </Stack>
    </Paper>
  );
});

const FANCYHDR_THEPAGE_REGEX = /\\thepage/g;
const FANCYHDR_LEFTMARK_REGEX = /\\leftmark/g;
const FANCYHDR_RIGHTMARK_REGEX = /\\rightmark/g;
const FANCYHDR_TODAY_REGEX = /\\today/g;
const FANCYHDR_AUTHOR_REGEX = /\\@author/g;
const FANCYHDR_TITLE_REGEX = /\\@title/g;

const formatFancyhdrPreviewValue = (value: string, fallback: string) =>
  value
    .replace(FANCYHDR_THEPAGE_REGEX, "7")
    .replace(FANCYHDR_LEFTMARK_REGEX, "Chapter")
    .replace(FANCYHDR_RIGHTMARK_REGEX, "Section")
    .replace(FANCYHDR_TODAY_REGEX, "21/7/2026")
    .replace(FANCYHDR_AUTHOR_REGEX, "Author")
    .replace(FANCYHDR_TITLE_REGEX, "Title")
    .trim() || fallback;

const FancyhdrPreview: React.FC<{
  request: FancyhdrBuilderRequest;
  zoom: number;
}> = React.memo(({ request, zoom }) => {
  const { t } = useTranslation();
  const display = formatFancyhdrPreviewValue;
  const scale = zoom / 100;

  return (
    <Box>
      <Stack gap="xs">
        <Box
          style={{
            height: 270,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            background: "var(--app-panel-bg)",
            borderRadius: 8,
          }}
        >
          <Box
            style={{
              width: 170,
              height: 235,
              transform: `scale(${scale})`,
              transformOrigin: "center",
              background: "var(--mantine-color-gray-0)",
              color: "var(--mantine-color-dark-8)",
              borderRadius: 4,
              boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
              padding: 18,
              display: "grid",
              gridTemplateRows: "30px 1fr 30px",
              gap: 8,
              fontFamily: "serif",
              fontSize: 10,
            }}
          >
            <Box
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                alignItems: "end",
                borderBottom:
                  request.headRuleWidth > 0
                    ? "1px solid var(--mantine-color-dark-8)"
                    : "none",
                gap: 4,
              }}
            >
              <Text size="xs" truncate>
                {display(request.headerOddLeft, "—")}
              </Text>
              <Text size="xs" ta="center" truncate>
                {display(request.headerOddCenter, "—")}
              </Text>
              <Text size="xs" ta="right" truncate>
                {display(request.headerOddRight, "—")}
              </Text>
            </Box>
            <Box
              style={{
                border: "1px dashed rgba(0,0,0,0.18)",
                borderRadius: 3,
                background:
                  "linear-gradient(180deg, rgba(0,0,0,0.05), rgba(0,0,0,0.02))",
              }}
            />
            <Box
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                alignItems: "start",
                borderTop:
                  request.footRuleWidth > 0
                    ? "1px solid var(--mantine-color-dark-8)"
                    : "none",
                gap: 4,
              }}
            >
              <Text size="xs" truncate>
                {display(request.footerOddLeft, "—")}
              </Text>
              <Text size="xs" ta="center" truncate>
                {display(request.footerOddCenter, "—")}
              </Text>
              <Text size="xs" ta="right" truncate>
                {display(request.footerOddRight, "—")}
              </Text>
            </Box>
          </Box>
        </Box>
        <Group justify="space-between">
          <Text size="xs" c="dimmed">
            {t("packageStudio.fancyhdr.preview", {
              defaultValue: "Page style preview",
            })}
          </Text>
          <Badge size="xs" variant="light" color="indigo">
            {request.documentType}
          </Badge>
        </Group>
      </Stack>
    </Box>
  );
});

const XcolorBuilderPanelBase: React.FC<{
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  onInsertCode: (code: string) => void;
  onApplyBuilderConfiguration: (configuration: BuilderConfigurationDraft) => void;
}> = ({
  activeFilePath,
  activeFileContent,
  analysis,
  onInsertCode,
  onApplyBuilderConfiguration,
}) => {
  const { t } = useTranslation();
  const [request, setRequest, importRequest] = useDraftState(
    "request", DEFAULT_XCOLOR_REQUEST,
  );
  const [newColor, setNewColor] = useDraftState("newColor", {
    name: "",
    model: "HTML",
    value: "1C7ED6",
  });
  const [colorFormError, setColorFormError] = useState<string | null>(null);
  const [newAlias, setNewAlias] = useDraftState("newAlias", {
    name: "",
    primary: "blue",
    percentage: 50,
    secondary: "white",
  });
  const [aliasFormError, setAliasFormError] = useState<string | null>(null);
  const [snippetType, setSnippetType] = useDraftState("snippetType", "textcolor");
  const [snippetColor, setSnippetColor] = useDraftState("snippetColor", "datatexPrimary");
  const [snippetFrameColor, setSnippetFrameColor] = useDraftState("snippetFrameColor", "black");
  const [snippetText, setSnippetText] = useDraftState("snippetText", "Sample text");

  useActiveDocumentImport(
    "xcolor",
    activeFilePath,
    activeFileContent,
    (isStillCurrent) => {
      if (!activeFileContent) return;
      return importXcolor(activeFileContent)
        .then((imported) => {
          if (!isStillCurrent()) return;
          const hasImportedPalette =
            imported.colors.length > 0 || imported.aliases.length > 0;
          importRequest((current) => ({
            ...current,
            packageOptions:
              imported.packageOptions.length > 0
                ? imported.packageOptions
                : current.packageOptions,
            colors: hasImportedPalette ? imported.colors : current.colors,
            aliases: hasImportedPalette ? imported.aliases : current.aliases,
          }));
        })
        .catch((caught) => {
          console.error("Failed to import xcolor palette:", caught);
          throw caught;
        });
    },
  );

  useEffect(() => {
    if (!activeFilePath || !analysis || activeFileContent) return;
    const declaration = analysis.declarations.find(
      (item) =>
        (item.kind === "usePackage" || item.kind === "requirePackage") &&
        item.name.toLowerCase() === "xcolor",
    );
    if (!declaration) return;
    setRequest((current) => ({
      ...current,
      packageOptions: declaration.options,
    }));
  }, [activeFilePath, activeFileContent, analysis]);

  const { output, loading, error } = useDebouncedGenerate(
    generateXcolor,
    request,
    "Failed to generate xcolor palette:",
  );

  const handleChangeXcolorOptions = useCallback(
    (packageOptions: string[]) => {
      setRequest((current) => ({
        ...current,
        packageOptions,
      }));
    },
    [],
  );

  const updateColor = (
    index: number,
    patch: Partial<XcolorBuilderRequest["colors"][number]>,
  ) => {
    setRequest((current) => ({
      ...current,
      colors: current.colors.map((color, colorIndex) =>
        colorIndex === index ? { ...color, ...patch } : color,
      ),
    }));
  };

  const removeColor = (index: number) => {
    setRequest((current) => ({
      ...current,
      colors: current.colors.filter((_, colorIndex) => colorIndex !== index),
    }));
  };

  const duplicateColor = (index: number) => {
    setRequest((current) => {
      const source = current.colors[index];
      if (!source) return current;
      const used = new Set([
        ...current.colors.map((color) => color.name),
        ...current.aliases.map((alias) => alias.name),
      ]);
      const stem = `${source.name || "color"}Copy`;
      let name = stem;
      let suffix = 2;
      while (used.has(name)) {
        name = `${stem}${suffix}`;
        suffix += 1;
      }
      return {
        ...current,
        colors: [...current.colors, { ...source, name }],
      };
    });
  };

  const addColor = () => {
    const name = newColor.name.trim();
    if (!/^[A-Za-z0-9_]+$/.test(name)) {
      setColorFormError(
        t("packageStudio.xcolor.invalidName", {
          defaultValue: "Use only letters, numbers, and underscores in the color name.",
        }),
      );
      return;
    }
    if (
      request.colors.some((color) => color.name === name) ||
      request.aliases.some((alias) => alias.name === name)
    ) {
      setColorFormError(
        t("packageStudio.xcolor.duplicateName", {
          defaultValue: "A color or mix with this name already exists.",
        }),
      );
      return;
    }
    if (!getXcolorPreviewColor(newColor)) {
      setColorFormError(
        t("packageStudio.xcolor.invalidValue", {
          defaultValue: "The value is not valid for the selected color model.",
        }),
      );
      return;
    }
    setRequest((current) => ({
      ...current,
      colors: [...current.colors, { ...newColor, name }],
    }));
    setNewColor((current) => ({ ...current, name: "" }));
    setColorFormError(null);
  };

  const addAlias = () => {
    const name = newAlias.name.trim();
    if (!/^[A-Za-z0-9_]+$/.test(name)) {
      setAliasFormError(
        t("packageStudio.xcolor.invalidName", {
          defaultValue: "Use only letters, numbers, and underscores in the color name.",
        }),
      );
      return;
    }
    if (
      request.colors.some((color) => color.name === name) ||
      request.aliases.some((alias) => alias.name === name)
    ) {
      setAliasFormError(
        t("packageStudio.xcolor.duplicateName", {
          defaultValue: "A color or mix with this name already exists.",
        }),
      );
      return;
    }
    setRequest((current) => ({
      ...current,
      aliases: [...current.aliases, { ...newAlias, name }],
    }));
    setNewAlias((current) => ({ ...current, name: "" }));
    setAliasFormError(null);
  };

  const colorChoices = useMemo(
    () =>
      Array.from(
        new Set([
          ...Object.keys(STANDARD_XCOLOR_PREVIEWS),
          ...request.colors.map((color) => color.name).filter(Boolean),
          ...request.aliases.map((alias) => alias.name).filter(Boolean),
        ]),
      ).map((name) => ({ value: name, label: name })),
    [request.aliases, request.colors],
  );

  const aliasPreviews = useMemo(() => {
    const previews = new Map<string, string>(Object.entries(STANDARD_XCOLOR_PREVIEWS));
    request.colors.forEach((color) => {
      const preview = getXcolorPreviewColor(color);
      if (preview && color.name) previews.set(color.name, preview);
    });
    return request.aliases.map((alias) => {
      const primary = previews.get(alias.primary) || "#868e96";
      const secondary = previews.get(alias.secondary) || "#ffffff";
      const preview = mixPreviewColors(primary, secondary, alias.percentage);
      if (alias.name) previews.set(alias.name, preview);
      return { alias, preview };
    });
  }, [request.aliases, request.colors]);

  const snippetCode = useMemo(() => {
    switch (snippetType) {
      case "colorbox":
        return `\\colorbox{${snippetColor}}{${snippetText}}`;
      case "fcolorbox":
        return `\\fcolorbox{${snippetFrameColor}}{${snippetColor}}{${snippetText}}`;
      case "pagecolor":
        return `\\pagecolor{${snippetColor}}`;
      case "rowcolor":
        return `\\rowcolor{${snippetColor}}`;
      default:
        return `\\textcolor{${snippetColor}}{${snippetText}}`;
    }
  }, [snippetColor, snippetFrameColor, snippetText, snippetType]);
  useStagedSnippet(snippetCode);

  return (
    <BuilderForm>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="md">
          <Box>
            <Group gap="xs">
              <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-accent-color)">
                <FontAwesomeIcon icon={faImage} />
              </ThemeIcon>
              <Text fw={600}>
                {t("packageStudio.xcolor.title", {
                  defaultValue: "Xcolor palette builder",
                })}
              </Text>
              {loading && <Loader size="xs" />}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {t("packageStudio.xcolor.description", {
                defaultValue:
                  "Configure xcolor options and generate reusable document color definitions.",
              })}
            </Text>
          </Box>
          <Group gap="xs">
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={() => setRequest(DEFAULT_XCOLOR_REQUEST)}
            >
              {t("packageStudio.reset", { defaultValue: "Reset" })}
            </Button>
          </Group>
        </Group>

        {error && (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        )}

        {output?.warnings.map((warning, index) => (
          <Alert
            key={`${warning.code}-${index}`}
            color={warning.severity === "error" ? "red" : "orange"}
            variant="light"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Text size="sm" fw={600}>
              {warning.code}
            </Text>
            <Text size="xs">{warning.message}</Text>
          </Alert>
        ))}

        <BuilderActivationBar
          builderId="xcolor"
          managedPackageIds={["xcolor"]}
          output={output}
          generatedBlocks={[
            { blockId: "xcolor-palette", code: output?.code || "" },
          ]}
          activeFilePath={activeFilePath}
          analysis={analysis}
          loading={loading}
          onApply={onApplyBuilderConfiguration}
        />

        <Group align="stretch" gap="md">
          <Box style={{ flex: 1.1, minWidth: 420 }}>
            <Stack gap="md">
              <PackageOptionCatalog
                builderId="xcolor"
                selectedOptions={request.packageOptions}
                onChangeOptions={handleChangeXcolorOptions}
              />

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Text size="sm" fw={600}>
                        {t("packageStudio.xcolor.createColor", {
                          defaultValue: "Create a color",
                        })}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.xcolor.createColorHint", {
                          defaultValue:
                            "Pick a color, give it a LaTeX name, and add it to the document palette.",
                        })}
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="var(--app-accent-color)">
                      \\definecolor
                    </Badge>
                  </Group>
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.xcolor.colorName", {
                        defaultValue: "Color name",
                      })}
                      placeholder="brandBlue"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={newColor.name}
                      error={colorFormError || undefined}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setNewColor((current) => ({ ...current, name: value }));
                        setColorFormError(null);
                      }}
                    />
                    <ColorInput
                      size="xs"
                      label={t("packageStudio.xcolor.pickColor", {
                        defaultValue: "Pick color",
                      })}
                      value={getXcolorPreviewColor(newColor) || "#1c7ed6"}
                      onChange={(value) =>
                        setNewColor((current) => ({
                          ...current,
                          value: hexToXcolorValue(value, current.model),
                        }))
                      }
                    />
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.xcolor.colorModel", {
                        defaultValue: "Color model",
                      })}
                      data={XCOLOR_COLOR_MODELS}
                      value={newColor.model}
                      onChange={(event) => {
                        const nextModel = inputValue(event) || "HTML";
                        const preview = getXcolorPreviewColor(newColor) || "#1c7ed6";
                        setNewColor((current) => ({
                          ...current,
                          model: nextModel,
                          value: hexToXcolorValue(preview, nextModel),
                        }));
                      }}
                    />
                    <TextInput
                      size="xs"
                      label={t("packageStudio.xcolor.modelValue", {
                        defaultValue: "Model value",
                      })}
                      description={t("packageStudio.xcolor.colorValueHint", {
                        defaultValue:
                          "Comma-separated values matching the selected xcolor model.",
                      })}
                      value={newColor.value}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setNewColor((current) => ({ ...current, value }));
                        setColorFormError(null);
                      }}
                    />
                  </SimpleGrid>
                  <Group justify="flex-end">
                    <Button
                      size="xs"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      onClick={addColor}
                    >
                      {t("packageStudio.xcolor.addColor", {
                        defaultValue: "Add color",
                      })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>

              <Group justify="space-between" align="flex-end">
                <Box>
                  <Text size="sm" fw={600}>
                    {t("packageStudio.xcolor.documentPalette", {
                      defaultValue: "Document palette",
                    })}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {t("packageStudio.xcolor.documentPaletteHint", {
                      defaultValue: "Edit, duplicate, or remove reusable document colors.",
                    })}
                  </Text>
                </Box>
                <Badge size="xs" variant="light" color="var(--app-accent-color)">
                  {request.colors.length}
                </Badge>
              </Group>

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
                {request.colors.map((color, index) => (
                  <Paper key={index} withBorder p="sm" radius="md">
                    <Stack gap="xs">
                      <Group justify="space-between" gap="xs">
                        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                          <Box
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 6,
                              flexShrink: 0,
                              background:
                                getXcolorPreviewColor(color) ||
                                "repeating-linear-gradient(135deg, #495057, #495057 5px, #343a40 5px, #343a40 10px)",
                              border: "1px solid var(--app-border-color)",
                            }}
                          />
                          <Text size="xs" fw={600} truncate>
                            {color.name || t("packageStudio.xcolor.unnamed", { defaultValue: "Unnamed color" })}
                          </Text>
                        </Group>
                        <Group gap={4} wrap="nowrap">
                          <Tooltip
                            label={t("packageStudio.xcolor.duplicateColor", {
                              defaultValue: "Duplicate color",
                            })}
                          >
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color="var(--app-text-muted)"
                              aria-label={
                                color.name
                                  ? `${t("packageStudio.xcolor.duplicateColor", {
                                      defaultValue: "Duplicate color",
                                    })}: ${color.name}`
                                  : t("packageStudio.xcolor.duplicateColor", {
                                      defaultValue: "Duplicate color",
                                    })
                              }
                              onClick={() => duplicateColor(index)}
                            >
                              <FontAwesomeIcon icon={faCopy} />
                            </ActionIcon>
                          </Tooltip>
                          <Tooltip
                            label={t("packageStudio.xcolor.removeColor", {
                              defaultValue: "Remove color",
                            })}
                          >
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color="var(--app-danger)"
                              aria-label={
                                color.name
                                  ? `${t("packageStudio.xcolor.removeColor", {
                                      defaultValue: "Remove color",
                                    })}: ${color.name}`
                                  : t("packageStudio.xcolor.removeColor", {
                                      defaultValue: "Remove color",
                                    })
                              }
                              onClick={() => removeColor(index)}
                            >
                              <FontAwesomeIcon icon={faTrash} />
                            </ActionIcon>
                          </Tooltip>
                        </Group>
                      </Group>
                      <TextInput
                        size="xs"
                        label={t("packageStudio.xcolor.colorName", {
                          defaultValue: "Color name",
                        })}
                        value={color.name}
                        onChange={(event) => {
                          const value = inputValue(event);
                          updateColor(index, { name: value });
                        }}
                      />
                      <NativeSelect
                        size="xs"
                        label={t("packageStudio.xcolor.colorModel", {
                          defaultValue: "Color model",
                        })}
                        data={XCOLOR_COLOR_MODELS}
                        value={color.model}
                        onChange={(event) => {
                          const model = inputValue(event) || "HTML";
                          const preview = getXcolorPreviewColor(color);
                          updateColor(index, {
                            model,
                            value: preview
                              ? hexToXcolorValue(preview, model)
                              : color.value,
                          });
                        }}
                      />
                      {color.model === "HTML" ? (
                        <ColorInput
                          size="xs"
                          label={t("packageStudio.xcolor.colorValue", {
                            defaultValue: "Color value",
                          })}
                          value={`#${color.value.replace(/^#/, "")}`}
                          onChange={(value) =>
                            updateColor(index, {
                              value: value.replace(/^#/, ""),
                            })
                          }
                        />
                      ) : (
                        <Stack gap="xs">
                          <ColorInput
                            size="xs"
                            label={t("packageStudio.xcolor.pickColor", {
                              defaultValue: "Pick color",
                            })}
                            value={getXcolorPreviewColor(color) || "#1c7ed6"}
                            onChange={(value) =>
                              updateColor(index, {
                                value: hexToXcolorValue(value, color.model),
                              })
                            }
                          />
                          <TextInput
                            size="xs"
                            label={t("packageStudio.xcolor.colorValue", {
                              defaultValue: "Color value",
                            })}
                            description={t("packageStudio.xcolor.colorValueHint", {
                              defaultValue:
                                "Comma-separated values matching the selected xcolor model.",
                            })}
                            value={color.value}
                            onChange={(event) => {
                              const value = inputValue(event);
                              updateColor(index, { value });
                            }}
                          />
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                ))}
              </SimpleGrid>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" gap="xs">
                    <Box>
                      <Group gap={6}>
                        <FontAwesomeIcon icon={faFlask} />
                        <Text size="sm" fw={600}>
                          {t("packageStudio.xcolor.mixTitle", {
                            defaultValue: "Mix and alias colors",
                          })}
                        </Text>
                      </Group>
                      <Text size="xs" c="dimmed">
                        {t("packageStudio.xcolor.mixHint", {
                          defaultValue:
                            "Create a named mix with colorlet without writing the expression manually.",
                        })}
                      </Text>
                    </Box>
                    <Badge size="xs" variant="light" color="violet">
                      \\colorlet
                    </Badge>
                  </Group>
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <TextInput
                      size="xs"
                      label={t("packageStudio.xcolor.mixName", {
                        defaultValue: "Mix name",
                      })}
                      placeholder="softBlue"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={newAlias.name}
                      error={aliasFormError || undefined}
                      onChange={(event) => {
                        const value = inputValue(event);
                        setNewAlias((current) => ({ ...current, name: value }));
                        setAliasFormError(null);
                      }}
                    />
                    <Select
                      size="xs"
                      searchable
                      label={t("packageStudio.xcolor.primaryColor", {
                        defaultValue: "Primary color",
                      })}
                      data={colorChoices}
                      value={newAlias.primary}
                      onChange={(value) =>
                        setNewAlias((current) => ({
                          ...current,
                          primary: value || "blue",
                        }))
                      }
                    />
                    <NumberInput
                      size="xs"
                      min={0}
                      max={100}
                      suffix="%"
                      label={t("packageStudio.xcolor.primaryAmount", {
                        defaultValue: "Primary amount",
                      })}
                      value={newAlias.percentage}
                      onChange={(value) => {
                        const numeric = typeof value === "number" ? value : Number(value);
                        setNewAlias((current) => ({
                          ...current,
                          percentage: Number.isFinite(numeric)
                            ? Math.round(clampColor(numeric, 0, 100))
                            : current.percentage,
                        }));
                      }}
                    />
                    <Select
                      size="xs"
                      searchable
                      label={t("packageStudio.xcolor.secondaryColor", {
                        defaultValue: "Secondary color",
                      })}
                      data={colorChoices}
                      value={newAlias.secondary}
                      onChange={(value) =>
                        setNewAlias((current) => ({
                          ...current,
                          secondary: value || "white",
                        }))
                      }
                    />
                  </SimpleGrid>
                  <Text size="xs" ff="monospace" c="dimmed">
                    {`\\colorlet{${newAlias.name || "mixName"}}{${
                      newAlias.percentage >= 100
                        ? newAlias.primary
                        : `${newAlias.primary}!${newAlias.percentage}!${newAlias.secondary}`
                    }}`}
                  </Text>
                  <Group justify="space-between" align="center">
                    <Group gap={6}>
                      {request.aliases.map((alias, index) => (
                        <Badge
                          key={`${alias.name}-${index}`}
                          variant="light"
                          color="violet"
                          rightSection={
                            <ActionIcon
                              size="xs"
                              variant="transparent"
                              color="violet"
                              aria-label={t("packageStudio.xcolor.removeMix", {
                                defaultValue: "Remove mix",
                              })}
                              onClick={() =>
                                setRequest((current) => ({
                                  ...current,
                                  aliases: current.aliases.filter(
                                    (_, aliasIndex) => aliasIndex !== index,
                                  ),
                                }))
                              }
                            >
                              <FontAwesomeIcon icon={faXmark} />
                            </ActionIcon>
                          }
                        >
                          {alias.name}
                        </Badge>
                      ))}
                    </Group>
                    <Button
                      size="xs"
                      variant="light"
                      color="violet"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      onClick={addAlias}
                    >
                      {t("packageStudio.xcolor.addMix", {
                        defaultValue: "Add mix",
                      })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>

              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Box>
                    <Text size="sm" fw={600}>
                      {t("packageStudio.xcolor.useColor", {
                        defaultValue: "Use a color",
                      })}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {t("packageStudio.xcolor.useColorHint", {
                        defaultValue:
                          "Build a common xcolor command and insert it at the editor cursor.",
                      })}
                    </Text>
                  </Box>
                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
                    <NativeSelect
                      size="xs"
                      label={t("packageStudio.xcolor.command", {
                        defaultValue: "Command",
                      })}
                      data={[
                        { value: "textcolor", label: "Text color" },
                        { value: "colorbox", label: "Color box" },
                        { value: "fcolorbox", label: "Framed color box" },
                        { value: "pagecolor", label: "Page color" },
                        { value: "rowcolor", label: "Table row color" },
                      ]}
                      value={snippetType}
                      onChange={(event) => {
                        const nextType = inputValue(event) || "textcolor";
                        setSnippetType(nextType);
                        if (nextType === "rowcolor") {
                          setRequest((current) => ({
                            ...current,
                            packageOptions: toggleOptionValue(
                              current.packageOptions,
                              "table",
                              true,
                            ),
                          }));
                        }
                      }}
                    />
                    <Select
                      size="xs"
                      searchable
                      label={t("packageStudio.xcolor.color", {
                        defaultValue: "Color",
                      })}
                      data={colorChoices}
                      value={snippetColor}
                      onChange={(value) => setSnippetColor(value || "blue")}
                    />
                    {snippetType === "fcolorbox" && (
                      <Select
                        size="xs"
                        searchable
                        label={t("packageStudio.xcolor.frameColor", {
                          defaultValue: "Frame color",
                        })}
                        data={colorChoices}
                        value={snippetFrameColor}
                        onChange={(value) =>
                          setSnippetFrameColor(value || "black")
                        }
                      />
                    )}
                    {!['pagecolor', 'rowcolor'].includes(snippetType) && (
                      <TextInput
                        size="xs"
                        label={t("packageStudio.xcolor.text", {
                          defaultValue: "Text",
                        })}
                        value={snippetText}
                        onChange={(event) => {
                          const value = inputValue(event);
                          setSnippetText(value);
                        }}
                      />
                    )}
                  </SimpleGrid>
                  {snippetType === "rowcolor" && (
                    <Alert color="var(--app-accent-color)" variant="light" py="xs">
                      {t("packageStudio.xcolor.rowColorHint", {
                        defaultValue:
                          "Package Studio enabled the table option. Review the package changes before compiling.",
                      })}
                    </Alert>
                  )}
                  <Group justify="space-between" gap="xs" wrap="nowrap">
                    <Text
                      size="xs"
                      ff="monospace"
                      style={{ overflowWrap: "anywhere" }}
                    >
                      {snippetCode}
                    </Text>
                    <Button
                      size="xs"
                      variant="light"
                      leftSection={<FontAwesomeIcon icon={faPlus} />}
                      onClick={() => onInsertCode(snippetCode)}
                      style={{ flexShrink: 0 }}
                    >
                      {t("packageStudio.live.stage", {
                        defaultValue: "Preview insertion",
                      })}
                    </Button>
                  </Group>
                </Stack>
              </Paper>
            </Stack>
          </Box>

          <Box style={{ width: 390, minWidth: 330 }}>
            <Stack gap="md" h="100%">
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.xcolor.preview", {
                        defaultValue: "Palette preview",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="var(--app-accent-color)">
                      xcolor
                    </Badge>
                  </Group>
                  <SimpleGrid cols={2} spacing="xs">
                    {request.colors.map((color, index) => {
                      const preview = getXcolorPreviewColor(color);
                      return (
                        <Box
                          key={`${color.name}-${index}`}
                          style={{
                            minHeight: 78,
                            borderRadius: 8,
                            padding: 10,
                            background:
                              preview ||
                              "repeating-linear-gradient(135deg, #495057, #495057 8px, #343a40 8px, #343a40 16px)",
                            color: preview
                              ? getContrastingTextColor(preview)
                              : "#ffffff",
                            boxShadow:
                              "inset 0 0 0 1px rgba(127,127,127,0.35)",
                          }}
                        >
                          <Text size="xs" fw={600} lineClamp={1}>
                            {color.name || "unnamed"}
                          </Text>
                          <Text size="xs" style={{ opacity: 0.85 }}>
                            {preview
                              ? `${color.model}: ${color.value}`
                              : t("packageStudio.xcolor.invalidPreview", {
                                  defaultValue: "Invalid value",
                                })}
                          </Text>
                        </Box>
                      );
                    })}
                    {aliasPreviews.map(({ alias, preview }, index) => (
                      <Box
                        key={`${alias.name}-alias-${index}`}
                        style={{
                          minHeight: 78,
                          borderRadius: 8,
                          padding: 10,
                          background: preview,
                          color: getContrastingTextColor(preview),
                          boxShadow: "inset 0 0 0 1px rgba(127,127,127,0.35)",
                        }}
                      >
                        <Text size="xs" fw={600} lineClamp={1}>
                          {alias.name || "unnamed"}
                        </Text>
                        <Text size="xs" style={{ opacity: 0.85 }}>
                          {alias.primary}!{alias.percentage}!{alias.secondary}
                        </Text>
                      </Box>
                    ))}
                  </SimpleGrid>
                </Stack>
              </Paper>

              <Paper className="studio-local-output" withBorder p="sm" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="sm" fw={600}>
                      {t("packageStudio.generatedCode", {
                        defaultValue: "Generated code",
                      })}
                    </Text>
                    <Badge size="xs" variant="light" color="var(--app-accent-color)">
                      Rust
                    </Badge>
                  </Group>
                  <Textarea
                    readOnly
                    autosize
                    minRows={6}
                    maxRows={12}
                    aria-label={t("packageStudio.generatedCode", {
                      defaultValue: "Generated code",
                    })}
                    value={output?.code || ""}
                    styles={{
                      input: {
                        fontFamily:
                          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                        fontSize: 12,
                      },
                    }}
                  />
                </Stack>
              </Paper>
            </Stack>
          </Box>
        </Group>
      </Stack>
    </BuilderForm>
  );
};

const PREVIEW_TEXT_LIMIT = 1800;

const clipPreviewText = (text: string) =>
  text.length > PREVIEW_TEXT_LIMIT
    ? `${text.slice(0, PREVIEW_TEXT_LIMIT)}\n…`
    : text;

const getEditPreviewText = (
  source: string,
  startByte: number,
  endByte: number,
) => {
  const start = utf8ByteOffsetToStringIndex(source, startByte);
  const end = utf8ByteOffsetToStringIndex(source, endByte);
  return source.slice(start, end);
};

const buildFocusedDiffPreview = (currentText: string, nextText: string) => {
  const currentLines = currentText ? currentText.split("\n") : [];
  const nextLines = nextText ? nextText.split("\n") : [];
  let commonPrefix = 0;
  while (
    commonPrefix < currentLines.length &&
    commonPrefix < nextLines.length &&
    currentLines[commonPrefix] === nextLines[commonPrefix]
  ) {
    commonPrefix += 1;
  }

  let commonSuffix = 0;
  while (
    commonSuffix < currentLines.length - commonPrefix &&
    commonSuffix < nextLines.length - commonPrefix &&
    currentLines[currentLines.length - commonSuffix - 1] ===
      nextLines[nextLines.length - commonSuffix - 1]
  ) {
    commonSuffix += 1;
  }

  const contextLines = 2;
  const start = Math.max(0, commonPrefix - contextLines);
  const currentEnd = Math.min(
    currentLines.length,
    currentLines.length - commonSuffix + contextLines,
  );
  const nextEnd = Math.min(
    nextLines.length,
    nextLines.length - commonSuffix + contextLines,
  );

  const focus = (lines: string[], end: number) => {
    const focused = lines.slice(start, end);
    if (start > 0) {
      focused.unshift(`… ${start} unchanged lines above …`);
    }
    const hiddenBelow = lines.length - end;
    if (hiddenBelow > 0) {
      focused.push(`… ${hiddenBelow} unchanged lines below …`);
    }
    return clipPreviewText(focused.join("\n"));
  };

  return {
    currentText: focus(currentLines, currentEnd),
    nextText: focus(nextLines, nextEnd),
  };
};

type InlineDiffRow = {
  kind: "context" | "remove" | "add";
  text: string;
  oldLine?: number;
  newLine?: number;
};

const splitDiffLines = (text: string) => {
  if (!text) return [];
  return text.endsWith("\n") ? text.slice(0, -1).split("\n") : text.split("\n");
};

const buildInlineDiffRows = (
  currentText: string,
  nextText: string,
): InlineDiffRow[] => {
  const currentLines = splitDiffLines(currentText);
  const nextLines = splitDiffLines(nextText);

  if (currentLines.length === 0) {
    return nextLines.map((text, index) => ({
      kind: "add",
      text,
      newLine: index + 1,
    }));
  }

  if (nextLines.length === 0) {
    return currentLines.map((text, index) => ({
      kind: "remove",
      text,
      oldLine: index + 1,
    }));
  }

  const matrix = Array.from({ length: currentLines.length + 1 }, () =>
    Array(nextLines.length + 1).fill(0),
  );

  for (let oldIndex = currentLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = nextLines.length - 1; newIndex >= 0; newIndex -= 1) {
      matrix[oldIndex][newIndex] =
        currentLines[oldIndex] === nextLines[newIndex]
          ? matrix[oldIndex + 1][newIndex + 1] + 1
          : Math.max(matrix[oldIndex + 1][newIndex], matrix[oldIndex][newIndex + 1]);
    }
  }

  const rows: InlineDiffRow[] = [];
  let oldIndex = 0;
  let newIndex = 0;

  while (oldIndex < currentLines.length || newIndex < nextLines.length) {
    if (
      oldIndex < currentLines.length &&
      newIndex < nextLines.length &&
      currentLines[oldIndex] === nextLines[newIndex]
    ) {
      rows.push({
        kind: "context",
        text: currentLines[oldIndex],
        oldLine: oldIndex + 1,
        newLine: newIndex + 1,
      });
      oldIndex += 1;
      newIndex += 1;
    } else if (
      newIndex >= nextLines.length ||
      (oldIndex < currentLines.length &&
        matrix[oldIndex + 1][newIndex] >= matrix[oldIndex][newIndex + 1])
    ) {
      rows.push({
        kind: "remove",
        text: currentLines[oldIndex],
        oldLine: oldIndex + 1,
      });
      oldIndex += 1;
    } else {
      rows.push({
        kind: "add",
        text: nextLines[newIndex],
        newLine: newIndex + 1,
      });
      newIndex += 1;
    }
  }

  return rows;
};

const InlineEditDiff: React.FC<{
  currentText: string;
  nextText: string;
}> = React.memo(({ currentText, nextText }) => {
  const { t } = useTranslation();
  const { rows, removeCount, addCount } = useMemo(() => {
    const computedRows = buildInlineDiffRows(currentText, nextText);
    let removals = 0;
    let additions = 0;
    for (const row of computedRows) {
      if (row.kind === "remove") removals += 1;
      else if (row.kind === "add") additions += 1;
    }
    return { rows: computedRows, removeCount: removals, addCount: additions };
  }, [currentText, nextText]);

  return (
    <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
      <Group
        justify="space-between"
        px="xs"
        py={6}
        style={{
          borderBottom: "1px solid var(--app-border)",
          background: "var(--app-surface)",
        }}
      >
        <Text size="xs" fw={600}>
          {t("packageStudio.editReview.inlineDiff", {
            defaultValue: "Inline diff",
          })}
        </Text>
        <Group gap={6}>
          <Badge size="xs" color="var(--app-danger)" variant="light">
            - {removeCount}
          </Badge>
          <Badge size="xs" color="var(--app-success)" variant="light">
            + {addCount}
          </Badge>
        </Group>
      </Group>

      <Box
        style={{
          maxHeight: 260,
          overflow: "auto",
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
          fontSize: 12,
          lineHeight: 1.55,
        }}
      >
        {rows.map((row, index) => {
          const isRemove = row.kind === "remove";
          const isAdd = row.kind === "add";
          return (
            <Box
              key={`${row.kind}-${row.oldLine ?? ""}-${row.newLine ?? ""}-${index}`}
              style={{
                display: "grid",
                gridTemplateColumns: "42px 42px 24px minmax(0, 1fr)",
                columnGap: 8,
                padding: "2px 8px",
                background: isRemove
                  ? "color-mix(in srgb, var(--app-danger) 13%, transparent)"
                  : isAdd
                    ? "color-mix(in srgb, var(--app-success) 13%, transparent)"
                    : "transparent",
                color: isRemove
                  ? "var(--app-danger)"
                  : isAdd
                    ? "var(--app-success)"
                    : undefined,
              }}
            >
              <Text size="xs" c="dimmed" ta="right" ff="monospace">
                {row.oldLine ?? ""}
              </Text>
              <Text size="xs" c="dimmed" ta="right" ff="monospace">
                {row.newLine ?? ""}
              </Text>
              <Text size="xs" fw={600} ff="monospace">
                {isRemove ? "-" : isAdd ? "+" : " "}
              </Text>
              <Box
                component="code"
                style={{
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  minWidth: 0,
                }}
              >
                {row.text || " "}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Paper>
  );
});

const PackageEditReviewPanel: React.FC<{
  review: PackageStudioEditReview;
  onApply?: () => void;
  onDismiss?: () => void;
  onRevealSourceLine?: (line: number) => void;
  applyLabel?: string;
  destinationFilePath?: string;
}> = React.memo(({
  review,
  onApply,
  onDismiss,
  onRevealSourceLine,
  applyLabel,
  destinationFilePath,
}) => {
  const { t } = useTranslation();
  const fileName = review.targetFilePath
    ? review.targetFilePath.split(/[/\\]/).pop() || review.targetFilePath
    : t("packageStudio.editReview.activeDocument", {
        defaultValue: "active document",
      });
  const destinationFileName = destinationFilePath
    ? destinationFilePath.split(/[/\\]/).pop() || destinationFilePath
    : null;
  const visibleEditPreviews = useMemo(
    () =>
      review.plan.edits.slice(0, 4).map((edit) => {
        const currentRangeText = getEditPreviewText(
          review.source,
          edit.range.start.byte,
          edit.range.end.byte,
        );
        const { currentText, nextText } = buildFocusedDiffPreview(
          currentRangeText,
          edit.replacement,
        );
        return {
          edit,
          currentText,
          nextText,
          isInsertion: edit.range.start.byte === edit.range.end.byte,
        };
      }),
    [review.plan.edits, review.source],
  );
  const remainingEdits = Math.max(
    0,
    review.plan.edits.length - visibleEditPreviews.length,
  );
  const firstEditLine = review.plan.edits[0]?.range.start.line;

  return (
    <Paper
      withBorder
      p="md"
      radius="md"
      style={{
        borderColor: "var(--app-accent-color)",
      }}
    >
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" gap="md">
          <Group gap="xs" align="flex-start" style={{ minWidth: 0 }}>
            <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-accent-color)">
              <FontAwesomeIcon icon={faWandMagicSparkles} />
            </ThemeIcon>
            <Box style={{ minWidth: 0 }}>
              <Text size="sm" fw={600}>
                {t("packageStudio.editReview.title", {
                  defaultValue: "Review source changes",
                })}
              </Text>
              <Text size="xs" c="dimmed" lineClamp={2}>
                {review.plan.title} · {review.plan.summary}
              </Text>
              <Group gap={6} mt={6}>
                <Badge size="xs" variant="light" color="var(--app-accent-color)">
                  {fileName}
                </Badge>
                {destinationFileName && (
                  <Badge
                    size="xs"
                    variant="light"
                    color="var(--app-success)"
                    title={destinationFilePath}
                  >
                    Save as → {destinationFileName}
                  </Badge>
                )}
                <Badge size="xs" variant="light" color="var(--app-text-muted)">
                  {review.plan.edits.length}{" "}
                  {t("packageStudio.editReview.edits", {
                    defaultValue: "edits",
                  })}
                </Badge>
                {review.plan.diagnostics.length > 0 && (
                  <Badge size="xs" variant="light" color="var(--app-warning)">
                    {review.plan.diagnostics.length} diagnostics
                  </Badge>
                )}
              </Group>
            </Box>
          </Group>

          <Group gap="xs" justify="flex-end">
            {firstEditLine && onRevealSourceLine && (
              <Button
                size="compact-xs"
                variant="light"
                color="var(--app-text-muted)"
                leftSection={<FontAwesomeIcon icon={faExternalLinkAlt} />}
                onClick={() => onRevealSourceLine(firstEditLine)}
              >
                {t("packageStudio.editReview.jumpToFirstEdit", {
                  defaultValue: "Jump to first edit",
                })}
              </Button>
            )}
            <Button
              size="compact-xs"
              variant="subtle"
              color="var(--app-text-muted)"
              leftSection={<FontAwesomeIcon icon={faXmark} />}
              onClick={onDismiss}
              disabled={!onDismiss}
            >
              {t("packageStudio.editReview.discard", {
                defaultValue: "Discard",
              })}
            </Button>
            <Button
              size="compact-xs"
              color="var(--app-accent-color)"
              leftSection={<FontAwesomeIcon icon={faCheck} />}
              onClick={onApply}
              disabled={!onApply || review.plan.edits.length === 0}
            >
              {applyLabel ??
                t("packageStudio.editReview.apply", {
                  defaultValue: "Apply changes",
                })}
            </Button>
          </Group>
        </Group>

        {review.plan.diagnostics.length > 0 && (
          <Alert
            variant="light"
            color="var(--app-warning)"
            icon={<FontAwesomeIcon icon={faExclamationTriangle} />}
          >
            <Stack gap={4}>
              {review.plan.diagnostics.slice(0, 3).map((diagnostic) => (
                <Text key={diagnostic.code} size="xs">
                  {diagnostic.message}
                </Text>
              ))}
            </Stack>
          </Alert>
        )}

        {visibleEditPreviews.length === 0 ? (
          <Text size="xs" c="dimmed">
            {t("packageStudio.editReview.noEdits", {
              defaultValue: "This plan does not change the source.",
            })}
          </Text>
        ) : (
          <Stack gap="xs">
            {visibleEditPreviews.map(
              ({ edit, currentText, nextText, isInsertion }, index) => (
                <Card
                  key={`${edit.range.start.byte}-${index}`}
                  withBorder
                  p="xs"
                  radius="md"
                >
                  <Stack gap="xs">
                    <Group justify="space-between" gap="xs">
                      <Group gap={6}>
                        <Badge size="xs" variant="light" color="var(--app-accent-color)">
                          {t("packageStudio.currentDocument.line", {
                            defaultValue: "line",
                          })}{" "}
                          {edit.range.start.line}
                        </Badge>
                        <Text size="xs" c="dimmed">
                          {isInsertion
                            ? t("packageStudio.editReview.insertOperation", {
                                defaultValue: "Insert",
                              })
                            : t("packageStudio.editReview.replaceOperation", {
                                defaultValue: "Replace",
                              })}
                        </Text>
                      </Group>
                      {onRevealSourceLine && (
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          color="var(--app-text-muted)"
                          onClick={() =>
                            onRevealSourceLine(edit.range.start.line)
                          }
                        >
                          {t("packageStudio.editReview.jump", {
                            defaultValue: "Jump",
                          })}
                        </Button>
                      )}
                    </Group>

                    <InlineEditDiff
                      currentText={currentText}
                      nextText={nextText}
                    />
                  </Stack>
                </Card>
              ),
            )}

            {remainingEdits > 0 && (
              <Text size="xs" c="dimmed">
                +{remainingEdits}{" "}
                {t("packageStudio.editReview.moreEdits", {
                  defaultValue: "more edits in this plan.",
                })}
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
});

const MANAGED_BLOCK_ID_BY_BUILDER: Record<string, string> = {
  "code-highlighting": "code-highlighting",
  xcolor: "xcolor-palette",
  fancyhdr: "fancyhdr-setup",
};

/** Returns `true` when the source already contains this builder's generated block. */
const hasGeneratedBlock = (
  builderId: string | undefined,
  source: string | undefined,
) => {
  if (!builderId || !source) return false;
  const managedBlockId = MANAGED_BLOCK_ID_BY_BUILDER[builderId];
  if (!managedBlockId) return false;
  return (
    source.includes(
      `% --- DataTeX Package Studio: ${managedBlockId}:start ---`,
    ) ||
    (builderId === "code-highlighting" &&
      source.includes("% --- Code Highlighting ("))
  );
};

const DIAGNOSTIC_QUICK_FIX_CODES = new Set([
  "package-conflict-color-xcolor",
  "obsolete-package-epsfig",
  "package-conflict-subfigure-subcaption",
  "package-order-hyperref-late",
  "package-order-cleveref-after-hyperref",
]);

const hasDiagnosticQuickFix = (diagnostic: PackageDiagnostic) =>
  DIAGNOSTIC_QUICK_FIX_CODES.has(diagnostic.code);

const CompactBuilderContext: React.FC<{
  activeBuilder: BuilderDescriptor;
  activeFilePath?: string;
  generatedBlockPresent: boolean;
  analysis: LatexPackageAnalysis | null;
  loading: boolean;
  error: string | null;
  onRevealSourceLine?: (line: number) => void;
  onFixDiagnostic?: (diagnostic: PackageDiagnostic) => void;
}> = React.memo(({
  activeBuilder,
  activeFilePath,
  generatedBlockPresent,
  analysis,
  loading,
  error,
  onRevealSourceLine,
  onFixDiagnostic,
}) => {
  const { t } = useTranslation();
  const { presentPackages, declaration } = useMemo(() => {
    const present = new Set(
      (analysis?.packages || []).map((packageId) => packageId.toLowerCase()),
    );
    const builderPackageIds = new Set(
      activeBuilder.packageIds.map((packageId) => packageId.toLowerCase()),
    );
    const foundDeclaration =
      analysis?.declarations.find(
        (item) =>
          (item.kind === "usePackage" || item.kind === "requirePackage") &&
          builderPackageIds.has(item.name.toLowerCase()),
      ) ?? null;
    return { presentPackages: present, declaration: foundDeclaration };
  }, [activeBuilder.packageIds, analysis]);
  const configured = Boolean(declaration || generatedBlockPresent);
  const diagnostics = analysis?.diagnostics || [];
  const firstDiagnostic = diagnostics[0];
  const fileName = activeFilePath
    ? activeFilePath.split(/[/\\]/).pop() || activeFilePath
    : t("packageStudio.currentDocument.noActiveFile", {
        defaultValue: "No active LaTeX document",
      });
  const capabilities = [
    ["Preview", activeBuilder.capabilities.supportsPreview],
    ["Import", activeBuilder.capabilities.supportsImport],
    ["Presets", activeBuilder.capabilities.supportsPresets],
    ["Exact compile", activeBuilder.capabilities.requiresExactCompile],
  ] as const;

  return (
    <Paper withBorder p="sm" radius="md" h="100%">
      <Stack gap={8}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Group gap={7} wrap="nowrap" style={{ minWidth: 0 }}>
            <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-success)">
              <FontAwesomeIcon icon={faFileLines} />
            </ThemeIcon>
            <Box style={{ minWidth: 0 }}>
              <Text size="xs" fw={600} truncate>
                {fileName}
              </Text>
              <Text size="xs" c="dimmed">
                {SUPPORT_LABELS[activeBuilder.supportLevel]}
              </Text>
            </Box>
          </Group>
          <Group gap={5} wrap="nowrap">
            {loading && <Loader size="xs" />}
            {declaration && onRevealSourceLine && (
              <Tooltip
                label={t("packageStudio.currentDocument.jumpToDeclaration", {
                  defaultValue: "Jump to declaration",
                })}
              >
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="var(--app-success)"
                  aria-label={t("packageStudio.currentDocument.jumpToDeclaration", {
                    defaultValue: "Jump to declaration",
                  })}
                  onClick={() => onRevealSourceLine(declaration.range.start.line)}
                >
                  <FontAwesomeIcon icon={faExternalLinkAlt} />
                </ActionIcon>
              </Tooltip>
            )}
            <Badge size="xs" variant="light" color={configured ? "teal" : "gray"}>
              {configured
                ? t("packageStudio.currentDocument.configured", {
                    defaultValue: "configured",
                  })
                : t("packageStudio.currentDocument.notConfigured", {
                    defaultValue: "not configured",
                  })}
            </Badge>
            {diagnostics.length > 0 && (
              <Badge size="xs" variant="light" color="var(--app-warning)">
                {diagnostics.length} diagnostics
              </Badge>
            )}
          </Group>
        </Group>

        {error ? (
          <Text size="xs" c="var(--app-danger)" lineClamp={2}>
            {error}
          </Text>
        ) : (
          <Group gap={5} align="center">
            <Text size="xs" c="dimmed" fw={600}>
              {t("packageStudio.requirements", {
                defaultValue: "Packages",
              })}
            </Text>
            {activeBuilder.packageIds.map((packageId) => {
              const present = presentPackages.has(packageId.toLowerCase());
              return (
                <Tooltip
                  key={packageId}
                  label={present ? "Detected in the document" : "Required by this builder"}
                >
                  <Badge
                    size="xs"
                    variant={present ? "filled" : "outline"}
                    color={present ? "teal" : "gray"}
                  >
                    {packageId}
                  </Badge>
                </Tooltip>
              );
            })}
            <Text size="xs" c="dimmed" mx={2}>·</Text>
            {activeBuilder.outputTargets.map((target) => (
              <Tooltip key={target} label={t("packageStudio.outputTargets", { defaultValue: "Output target" })}>
                <Badge size="xs" variant="light" color="var(--app-accent-color)">
                  {OUTPUT_TARGET_LABELS[target]}
                </Badge>
              </Tooltip>
            ))}
          </Group>
        )}

        <Group gap={5}>
          {capabilities
            .filter(([, enabled]) => enabled)
            .map(([label]) => (
              <Tooltip key={label} label={`${label} capability`}>
                <Badge size="xs" variant="dot" color="violet">
                  {label}
                </Badge>
              </Tooltip>
            ))}
          {generatedBlockPresent && (
            <Badge size="xs" variant="dot" color="violet">
              Generated block
            </Badge>
          )}
        </Group>

        {firstDiagnostic && (
          <Group justify="space-between" gap="xs" wrap="nowrap">
            <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
              <FontAwesomeIcon
                icon={faExclamationTriangle}
                style={{ color: "var(--app-warning)", flexShrink: 0 }}
              />
              <Tooltip label={firstDiagnostic.message} multiline maw={420}>
                <Text size="xs" c="dimmed" truncate>
                  {firstDiagnostic.message}
                </Text>
              </Tooltip>
            </Group>
            {onFixDiagnostic && hasDiagnosticQuickFix(firstDiagnostic) && (
              <Button
                size="compact-xs"
                variant="subtle"
                color="var(--app-warning)"
                onClick={() => onFixDiagnostic(firstDiagnostic)}
              >
                {t("packageStudio.currentDocument.reviewFix", {
                  defaultValue: "Review fix",
                })}
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Paper>
  );
});

export const CurrentDocumentPackageStatus: React.FC<{
  activeBuilder: BuilderDescriptor;
  activeFilePath?: string;
  activeFileContent?: string;
  analysis: LatexPackageAnalysis | null;
  loading: boolean;
  error: string | null;
  onRevealSourceLine?: (line: number) => void;
  onRemovePackage?: (packageId: string) => void;
  onUpdatePackageOptions?: (packageId: string, options: string[]) => void;
  onFixDiagnostic?: (diagnostic: PackageDiagnostic) => void;
}> = ({
  activeBuilder,
  activeFilePath,
  activeFileContent,
  analysis,
  loading,
  error,
  onRevealSourceLine,
  onRemovePackage,
  onUpdatePackageOptions,
  onFixDiagnostic,
}) => {
  const { t } = useTranslation();
  const presentPackages = new Set(
    (analysis?.packages || []).map((packageId) => packageId.toLowerCase()),
  );
  const builderPackageIds = activeBuilder.packageIds.map((packageId) =>
    packageId.toLowerCase(),
  );
  const matchedRequirements = activeBuilder.packageIds.filter((packageId) =>
    presentPackages.has(packageId.toLowerCase()),
  );
  const firstBuilderDeclaration =
    analysis?.declarations.find(
      (declaration) =>
        (declaration.kind === "usePackage" ||
          declaration.kind === "requirePackage") &&
        builderPackageIds.includes(declaration.name.toLowerCase()),
    ) ?? null;
  const firstDiagnosticWithRange =
    analysis?.diagnostics.find((diagnostic) => diagnostic.range) ?? null;
  const managedBlockIdByBuilder: Record<string, string> = {
    "code-highlighting": "code-highlighting",
    xcolor: "xcolor-palette",
    fancyhdr: "fancyhdr-setup",
  };
  const managedBlockId = managedBlockIdByBuilder[activeBuilder.id];
  const generatedBlockPresent = Boolean(
    managedBlockId &&
      (activeFileContent?.includes(
        `% --- DataTeX Package Studio: ${managedBlockId}:start ---`,
      ) ||
        (activeBuilder.id === "code-highlighting" &&
          activeFileContent?.includes("% --- Code Highlighting ("))),
  );
  const builderConfigured =
    matchedRequirements.length > 0 || generatedBlockPresent;
  const fileName = activeFilePath
    ? activeFilePath.split(/[/\\]/).pop() || activeFilePath
    : "";
  const diagnostics = analysis?.diagnostics || [];
  const visiblePackages = analysis?.packages.slice(0, 18) || [];
  const removableRequirement = matchedRequirements[0] ?? null;
  const [optionDraft, setOptionDraft] = useState("");
  const currentOptionText = firstBuilderDeclaration?.options.join(", ") ?? "";
  const optionDraftValues = optionDraft
    .split(",")
    .map((option) => option.trim())
    .filter(Boolean);
  const optionDraftChanged = optionDraft.trim() !== currentOptionText;

  useEffect(() => {
    setOptionDraft(currentOptionText);
  }, [currentOptionText, firstBuilderDeclaration?.raw]);

  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" gap="sm" align="flex-start">
          <Group gap="xs" style={{ minWidth: 0 }}>
            <ThemeIcon size="sm" radius="sm" variant="light" color="var(--app-success)">
              <FontAwesomeIcon icon={faFileLines} />
            </ThemeIcon>
            <Box style={{ minWidth: 0 }}>
              <Text size="sm" fw={600}>
                {t("packageStudio.currentDocument.title", {
                  defaultValue: "Current document package status",
                })}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {fileName ||
                  t("packageStudio.currentDocument.noActiveFile", {
                    defaultValue: "No active LaTeX document",
                  })}
              </Text>
            </Box>
          </Group>
          <Group gap={6} justify="flex-end">
            {loading && <Loader size="xs" />}
            {firstBuilderDeclaration && onRevealSourceLine && (
              <Button
                size="compact-xs"
                variant="light"
                color="var(--app-success)"
                leftSection={<FontAwesomeIcon icon={faExternalLinkAlt} />}
                onClick={() =>
                  onRevealSourceLine(firstBuilderDeclaration.range.start.line)
                }
              >
                {t("packageStudio.currentDocument.jumpToDeclaration", {
                  defaultValue: "Jump to declaration",
                })}
              </Button>
            )}
            {firstDiagnosticWithRange?.range && onRevealSourceLine && (
              <Button
                size="compact-xs"
                variant="light"
                color="var(--app-warning)"
                leftSection={<FontAwesomeIcon icon={faExclamationTriangle} />}
                onClick={() =>
                  onRevealSourceLine(firstDiagnosticWithRange.range!.start.line)
                }
              >
                {t("packageStudio.currentDocument.jumpToDiagnostic", {
                  defaultValue: "Jump to diagnostic",
                })}
              </Button>
            )}
            {removableRequirement && onRemovePackage && (
              <Button
                size="compact-xs"
                variant="light"
                color="var(--app-danger)"
                leftSection={<FontAwesomeIcon icon={faXmark} />}
                onClick={() => onRemovePackage(removableRequirement)}
              >
                {t("packageStudio.currentDocument.removePackage", {
                  defaultValue: "Remove package",
                })}
              </Button>
            )}
            <Badge
              size="xs"
              variant="light"
              color={builderConfigured ? "teal" : "gray"}
            >
              {builderConfigured
                ? t("packageStudio.currentDocument.configured", {
                    defaultValue: "configured",
                  })
                : t("packageStudio.currentDocument.notConfigured", {
                    defaultValue: "not configured",
                  })}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              color={diagnostics.length ? "orange" : "blue"}
            >
              {diagnostics.length} diagnostics
            </Badge>
          </Group>
        </Group>

        {error ? (
          <Alert color="var(--app-danger)" variant="light">
            {error}
          </Alert>
        ) : !activeFilePath ? (
          <Text size="xs" c="dimmed">
            {t("packageStudio.currentDocument.openDocumentHint", {
              defaultValue:
                "Open a LaTeX document to see package status for this builder.",
            })}
          </Text>
        ) : (
          <Stack gap="sm">
            <SimpleGrid cols={{ base: 1, md: 3 }} spacing="sm">
              <Box>
              <Text size="xs" fw={500} c="dimmed" mb={6}>
                {t("packageStudio.currentDocument.builderRequirements", {
                  defaultValue: "Builder requirements",
                })}
              </Text>
              <Group gap={6}>
                {activeBuilder.packageIds.map((packageId) => {
                  const present = presentPackages.has(packageId.toLowerCase());
                  return (
                    <Badge
                      key={packageId}
                      size="xs"
                      variant={present ? "filled" : "light"}
                      color={present ? "teal" : "gray"}
                    >
                      {packageId}
                    </Badge>
                  );
                })}
                {generatedBlockPresent && (
                  <Badge size="xs" variant="filled" color="violet">
                    generated block
                  </Badge>
                )}
              </Group>
              </Box>

              <Box>
              <Text size="xs" fw={500} c="dimmed" mb={6}>
                {t("packageStudio.currentDocument.detectedPackages", {
                  defaultValue: "Detected packages",
                })}
              </Text>
              {visiblePackages.length ? (
                <Group gap={6}>
                  {visiblePackages.map((packageId) => (
                    <Badge
                      key={packageId}
                      size="xs"
                      variant="outline"
                      color={
                        activeBuilder.packageIds.some((required) =>
                          required.toLowerCase() === packageId.toLowerCase(),
                        )
                          ? "teal"
                          : "gray"
                      }
                    >
                      {packageId}
                    </Badge>
                  ))}
                  {(analysis?.packages.length || 0) > visiblePackages.length && (
                    <Badge size="xs" variant="light" color="var(--app-text-muted)">
                      +{(analysis?.packages.length || 0) - visiblePackages.length}
                    </Badge>
                  )}
                </Group>
              ) : (
                <Text size="xs" c="dimmed">
                  {t("packageStudio.currentDocument.noPackages", {
                    defaultValue: "No package declarations detected.",
                  })}
                </Text>
              )}
              </Box>

              <Box>
              <Text size="xs" fw={500} c="dimmed" mb={6}>
                {t("packageStudio.currentDocument.diagnostics", {
                  defaultValue: "Diagnostics",
                })}
              </Text>
              {diagnostics.length ? (
                <Stack gap={4}>
                  {diagnostics.slice(0, 3).map((diagnostic) => (
                    <Group
                      key={diagnostic.code}
                      gap={6}
                      wrap="nowrap"
                      justify="space-between"
                    >
                      <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                        <FontAwesomeIcon
                          icon={faExclamationTriangle}
                          style={{
                            width: 12,
                            height: 12,
                            color: "var(--app-warning)",
                            flexShrink: 0,
                          }}
                        />
                        <Text size="xs" lineClamp={1}>
                          {diagnostic.message}
                          {diagnostic.range
                            ? ` · ${t("packageStudio.currentDocument.line", {
                                defaultValue: "line",
                              })} ${diagnostic.range.start.line}`
                            : ""}
                        </Text>
                      </Group>
                      {onFixDiagnostic && hasDiagnosticQuickFix(diagnostic) && (
                        <Button
                          size="compact-xs"
                          variant="light"
                          color="var(--app-warning)"
                          onClick={() => onFixDiagnostic(diagnostic)}
                          style={{ flexShrink: 0 }}
                        >
                          {t("packageStudio.currentDocument.reviewFix", {
                            defaultValue: "Review fix",
                          })}
                        </Button>
                      )}
                    </Group>
                  ))}
                </Stack>
              ) : (
                <Text size="xs" c="dimmed">
                  {t("packageStudio.currentDocument.noDiagnostics", {
                    defaultValue: "No package diagnostics.",
                  })}
                </Text>
              )}
              </Box>
            </SimpleGrid>

            {firstBuilderDeclaration && onUpdatePackageOptions && (
              <Paper withBorder p="xs" radius="md">
                <Stack gap="xs">
                  <Group justify="space-between" gap="xs" align="flex-end">
                    <TextInput
                      size="xs"
                      style={{ flex: 1 }}
                      label={t("packageStudio.currentDocument.packageOptions", {
                        defaultValue: "Package options",
                      })}
                      description={t(
                        "packageStudio.currentDocument.packageOptionsHint",
                        {
                          defaultValue:
                            "Comma-separated options for the detected builder package.",
                        },
                      )}
                      placeholder="margin=2cm, includehead"
                      value={optionDraft}
                      onChange={(event) =>
                        setOptionDraft(inputValue(event))
                      }
                    />
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      color="var(--app-text-muted)"
                      onClick={() => setOptionDraft(currentOptionText)}
                    >
                      {t("packageStudio.reset", { defaultValue: "Reset" })}
                    </Button>
                    <Button
                      size="compact-xs"
                      color="var(--app-accent-color)"
                      disabled={!optionDraftChanged}
                      onClick={() =>
                        onUpdatePackageOptions(
                          firstBuilderDeclaration.name,
                          optionDraftValues,
                        )
                      }
                    >
                      {t("packageStudio.currentDocument.reviewOptionChange", {
                        defaultValue: "Review option change",
                      })}
                    </Button>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {t("packageStudio.currentDocument.packageOptionsSource", {
                      defaultValue:
                        "Current declaration: {{packageId}} on line {{line}}.",
                      packageId: firstBuilderDeclaration.name,
                      line: firstBuilderDeclaration.range.start.line,
                    })}
                  </Text>
                </Stack>
              </Paper>
            )}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
};

const PackageBuilderHero: React.FC<{ builder: BuilderDescriptor }> = React.memo(({
  builder,
}) => {
  const meta = CATEGORY_META[builder.category];

  return (
    <Paper
      withBorder
      p="md"
      radius="md"
      h="100%"
    >
      <Group justify="space-between" align="flex-start" gap="md">
        <Group gap="md" align="flex-start" style={{ minWidth: 0, flex: 1 }}>
          <ThemeIcon size={46} radius="md" variant="filled" color={meta.color}>
            <FontAwesomeIcon icon={meta.icon} />
          </ThemeIcon>
          <Box style={{ minWidth: 0 }}>
            <Group gap="xs">
              <Title order={3}>{builder.displayName}</Title>
              <Badge variant="light" color={meta.color}>
                {meta.label}
              </Badge>
            </Group>
            <Text size="sm" c="dimmed" maw={760}>
              {builder.description}
            </Text>
          </Box>
        </Group>
        <Text size="xs" c="dimmed" style={{ fontFamily: "var(--font-mono)" }}>
          {builder.id}
        </Text>
      </Group>
    </Paper>
  );
});

// These wrappers memoize the builder panels. Each panel reads
// `activeFileContent` only inside `isActive`-gated import effects and a
// `disabled` flag rather than during render, so passing debounced content lets
// `React.memo` skip re-rendering mounted panels during typing bursts.
const GeometryBuilderPanel = React.memo(GeometryBuilderPanelBase);
const GraphicxBuilderPanel = React.memo(GraphicxBuilderPanelBase);
const TableBuilderPanel = React.memo(TableBuilderPanelBase);
const MathBuilderPanel = React.memo(MathBuilderPanelBase);
const SiunitxBuilderPanel = React.memo(SiunitxBuilderPanelBase);
const CodeHighlightingBuilderPanel = React.memo(CodeHighlightingBuilderPanelBase);
const EnumitemBuilderPanel = React.memo(EnumitemBuilderPanelBase);
const FancyhdrBuilderPanel = React.memo(FancyhdrBuilderPanelBase);
const XcolorBuilderPanel = React.memo(XcolorBuilderPanelBase);
