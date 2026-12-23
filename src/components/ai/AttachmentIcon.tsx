import {
  IconBook2,
  IconFileFunction,
  IconFileSettings,
  IconFileText,
  IconFileTypePdf,
  IconMarkdown,
  IconPackage,
  IconPhoto,
  IconSparkles,
  IconTable,
  IconTex,
} from "@tabler/icons-react";

interface AttachmentIconProps {
  attachmentKind: "resource" | "skill";
  resourceKind?: string;
  path?: string;
  size?: number;
}

export function attachmentToneColor(
  attachmentKind: "resource" | "skill",
  resourceKind?: string,
  path?: string,
): string {
  if (attachmentKind === "skill") {
    return "var(--app-success)";
  }
  const extension = (path ?? "").split(".").pop()?.toLowerCase() ?? "";
  const kind = (resourceKind ?? "").toLowerCase();
  if (kind === "bibliography" || extension === "bib") {
    return "var(--app-icon-bib)";
  }
  if (
    kind === "table" ||
    ["csv", "xls", "xlsx", "tsv"].includes(extension)
  ) {
    return "var(--app-icon-data)";
  }
  if (
    kind === "figure" ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg", "pdf"].includes(extension)
  ) {
    return "var(--app-icon-image)";
  }
  if (
    kind === "package" ||
    kind === "class" ||
    ["sty", "cls", "dtx", "ins"].includes(extension)
  ) {
    return "var(--app-icon-package)";
  }
  if (kind === "preamble") {
    return "var(--app-success)";
  }
  if (kind === "command") {
    return "var(--app-info)";
  }
  if (kind === "document" || ["tex", "latex", "ltx"].includes(extension)) {
    return "var(--app-icon-code)";
  }
  if (["md", "markdown", "txt"].includes(extension)) {
    return "var(--app-success)";
  }
  return "var(--app-icon-default)";
}

export function AttachmentIcon({
  attachmentKind,
  resourceKind,
  path,
  size = 12,
}: AttachmentIconProps) {
  if (attachmentKind === "skill") {
    return <IconSparkles size={size} aria-hidden="true" />;
  }
  const extension = (path ?? "").split(".").pop()?.toLowerCase() ?? "";
  const kind = (resourceKind ?? "").toLowerCase();
  if (kind === "bibliography" || extension === "bib") {
    return <IconBook2 size={size} aria-hidden="true" />;
  }
  if (
    kind === "table" ||
    ["csv", "xls", "xlsx", "tsv"].includes(extension)
  ) {
    return <IconTable size={size} aria-hidden="true" />;
  }
  if (extension === "pdf") {
    return <IconFileTypePdf size={size} aria-hidden="true" />;
  }
  if (
    kind === "figure" ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extension)
  ) {
    return <IconPhoto size={size} aria-hidden="true" />;
  }
  if (
    kind === "package" ||
    kind === "class" ||
    ["sty", "cls", "dtx", "ins"].includes(extension)
  ) {
    return <IconPackage size={size} aria-hidden="true" />;
  }
  if (kind === "preamble") {
    return <IconFileSettings size={size} aria-hidden="true" />;
  }
  if (kind === "command") {
    return <IconFileFunction size={size} aria-hidden="true" />;
  }
  if (kind === "document" || ["tex", "latex", "ltx"].includes(extension)) {
    return <IconTex size={size} aria-hidden="true" />;
  }
  if (extension === "md" || extension === "markdown") {
    return <IconMarkdown size={size} aria-hidden="true" />;
  }
  return <IconFileText size={size} aria-hidden="true" />;
}

export function commandToneColor(type: "builtin" | "command"): string {
  return type === "builtin"
    ? "var(--app-icon-package)"
    : "var(--app-info)";
}
