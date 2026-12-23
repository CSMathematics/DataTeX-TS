export type FileIconColorKind =
  | "folder"
  | "code"
  | "bib"
  | "pdf"
  | "image"
  | "package"
  | "data"
  | "default";

/** Theme-aware categorical colors for file tree/tab icons. */
export function fileIconColor(kind: FileIconColorKind): string {
  return `var(--app-icon-${kind})`;
}

export function fileIconColorKind(nameOrExt: string): FileIconColorKind {
  const value = nameOrExt.trim().toLowerCase();
  if (!value) return "default";
  const ext = value.includes(".") ? value.split(".").pop() ?? "" : value;
  switch (ext) {
    case "tex":
    case "latex":
    case "ltx":
      return "code";
    case "bib":
      return "bib";
    case "pdf":
      return "pdf";
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "svg":
    case "webp":
      return "image";
    case "sty":
    case "cls":
    case "dtx":
    case "ins":
      return "package";
    case "dtex":
    case "csv":
    case "xls":
    case "xlsx":
      return "data";
    default:
      return "default";
  }
}
