import { invoke } from "@tauri-apps/api/core";
import { useProjectStore } from "../../stores/projectStore";

export type AiAssetScope = "project" | "global";

export interface AiAssetFile {
  path: string;
  scope: AiAssetScope;
  sourceRoot: string;
  kind: "skill" | "command";
  raw: string;
}

export interface AiAssetDuplicate {
  path: string;
  keptPath: string;
}

export interface AiAssetListing {
  files: AiAssetFile[];
  duplicates?: AiAssetDuplicate[];
  globalRoot: string;
  projectRoots: string[];
}

export interface SkillDefinition {
  id: string;
  name: string;
  description: string;
  body: string;
  source: AiAssetScope;
  path: string;
}

export interface PromptCommandDefinition {
  id: string;
  name: string;
  description: string;
  argumentHint?: string;
  template: string;
  source: AiAssetScope;
  path: string;
}

export type AiAssetWarningReason = "empty" | "missing-name" | "duplicate";

export interface AiAssetWarning {
  path: string;
  reason: AiAssetWarningReason;
  duplicateOf?: string;
}

export interface AiAssetCatalog {
  skills: SkillDefinition[];
  commands: PromptCommandDefinition[];
  warnings: AiAssetWarning[];
}

export interface LoadedAiAssetCatalog {
  catalog: AiAssetCatalog;
  globalRoot: string;
  projectRoots: string[];
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function parseFrontmatter(raw: string): {
  attributes: Record<string, string>;
  body: string;
} {
  const text = (raw ?? "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  if (lines.length === 0 || lines[0].trim() !== "---") {
    return { attributes: {}, body: text.trim() };
  }
  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === "---") {
      closing = index;
      break;
    }
  }
  if (closing < 0) {
    return { attributes: {}, body: text.trim() };
  }

  const attributes: Record<string, string> = {};
  let currentKey: string | null = null;
  let multilineMode: "|" | ">" | null = null;
  for (let index = 1; index < closing; index += 1) {
    const line = lines[index];
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (match) {
      const key = match[1].toLowerCase();
      const value = match[2].trim();
      currentKey = key;
      if (value === "|" || value === ">") {
        multilineMode = value;
        attributes[key] = "";
      } else {
        multilineMode = null;
        attributes[key] = unquote(value);
      }
      continue;
    }
    if (currentKey && /^\s+/.test(line)) {
      const continuation = line.trim();
      if (!continuation) continue;
      const existing = attributes[currentKey] ?? "";
      if (multilineMode === "|") {
        attributes[currentKey] = existing ? `${existing}\n${continuation}` : continuation;
      } else {
        attributes[currentKey] = existing ? `${existing} ${continuation}` : continuation;
      }
    }
  }

  return {
    attributes,
    body: lines.slice(closing + 1).join("\n").trim(),
  };
}

function normalizeAssetId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^[/@]+/, "")
    .replace(/\/+$/, "");
}

function baseName(path: string): string {
  const parts = (path ?? "").split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

function parentDirName(path: string): string {
  const parts = (path ?? "").split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : "";
}

function fileNameWithoutExt(path: string): string {
  return baseName(path).replace(/\.md$/i, "");
}

export function buildAiAssetCatalog(
  listing: Pick<AiAssetListing, "files" | "duplicates">,
): AiAssetCatalog {
  const skills = new Map<string, SkillDefinition>();
  // A skill can be known by its frontmatter name and its folder name.
  // If either alias is already taken, the skill is a duplicate and is skipped.
  const skillAliases = new Map<string, string>();
  const commands = new Map<string, PromptCommandDefinition>();
  const warnings: AiAssetWarning[] = [];

  for (const file of listing.files ?? []) {
    const { attributes, body } = parseFrontmatter(file.raw ?? "");
    if (!body.trim()) {
      warnings.push({ path: file.path, reason: "empty" });
      continue;
    }
    if (file.kind === "skill") {
      const folderName = parentDirName(file.path);
      const displayName = attributes.name?.trim() || folderName;
      const id = normalizeAssetId(displayName) || normalizeAssetId(folderName);
      if (!id) {
        warnings.push({ path: file.path, reason: "missing-name" });
        continue;
      }
      const aliases = new Set<string>([id]);
      const folderId = normalizeAssetId(folderName);
      if (folderId) aliases.add(folderId);
      let duplicateId: string | undefined;
      for (const alias of aliases) {
        const existingId = skillAliases.get(alias);
        if (existingId) {
          duplicateId = existingId;
          break;
        }
      }
      if (duplicateId) {
        warnings.push({
          path: file.path,
          reason: "duplicate",
          duplicateOf: skills.get(duplicateId)?.path,
        });
        continue;
      }
      for (const alias of aliases) skillAliases.set(alias, id);
      skills.set(id, {
        id,
        name: displayName || folderName,
        description: attributes.description?.trim() || "",
        body,
        source: file.scope,
        path: file.path,
      });
      continue;
    }

    const fallbackName = fileNameWithoutExt(file.path);
    const displayName = attributes.name?.trim() || fallbackName;
    const id = normalizeAssetId(displayName) || normalizeAssetId(fallbackName);
    if (!id) {
      warnings.push({ path: file.path, reason: "missing-name" });
      continue;
    }
    if (commands.has(id)) continue;
    commands.set(id, {
      id,
      name: displayName,
      description: attributes.description?.trim() || "",
      argumentHint:
        attributes["argument-hint"]?.trim() ||
        attributes["argument_hint"]?.trim() ||
        attributes.hint?.trim() ||
        undefined,
      template: body,
      source: file.scope,
      path: file.path,
    });
  }

  for (const duplicate of listing.duplicates ?? []) {
    warnings.push({
      path: duplicate.path,
      reason: "duplicate",
      duplicateOf: duplicate.keptPath,
    });
  }

  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  return {
    skills: Array.from(skills.values()).sort(byName),
    commands: Array.from(commands.values()).sort(byName),
    warnings,
  };
}

export function commandExpectsArguments(
  command: PromptCommandDefinition,
): boolean {
  return command.template.includes("$ARGUMENTS") || Boolean(command.argumentHint);
}

export function expandPromptCommand(
  command: PromptCommandDefinition,
  args: string,
): string {
  const trimmedArgs = args.trim();
  if (command.template.includes("$ARGUMENTS")) {
    return command.template.split("$ARGUMENTS").join(trimmedArgs);
  }
  return trimmedArgs ? `${command.template}\n\n${trimmedArgs}` : command.template;
}

export function collectProjectRoots(): string[] {
  const project = useProjectStore.getState();
  const roots: string[] = [];
  const push = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    if (!roots.includes(trimmed)) roots.push(trimmed);
  };
  push(project.rootPath);
  for (const root of project.projectRoots ?? []) push(root);
  return roots;
}

export async function loadAiAssetCatalog(): Promise<LoadedAiAssetCatalog> {
  const projectRoots = collectProjectRoots();
  const listing = await invoke<AiAssetListing>("list_ai_asset_files_cmd", {
    projectRoots,
  });
  const files = Array.isArray(listing?.files) ? listing.files : [];
  const duplicates = Array.isArray(listing?.duplicates)
    ? listing.duplicates
    : [];
  return {
    catalog: buildAiAssetCatalog({ files, duplicates }),
    globalRoot:
      typeof listing?.globalRoot === "string" ? listing.globalRoot : "",
    projectRoots: Array.isArray(listing?.projectRoots)
      ? listing.projectRoots
      : projectRoots,
  };
}
