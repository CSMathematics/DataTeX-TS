export type OutlineNodeKind =
  | "part"
  | "chapter"
  | "section"
  | "subsection"
  | "subsubsection"
  | "paragraph"
  | "subparagraph"
  | "label";

export interface OutlineNode {
  id: string;
  kind: OutlineNodeKind;
  title: string;
  level: number;
  starred: boolean;
  lineNumber: number;
  children: OutlineNode[];
}

export interface FlattenedOutlineItem {
  node: OutlineNode;
  depth: number;
  parentId: string | null;
  number: string;
  displayTitle: string;
  hasChildren: boolean;
  isExpanded: boolean;
  visibleChildCount: number;
}

const ROMAN_NUMERALS: ReadonlyArray<readonly [number, string]> = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

export function toRoman(value: number): string {
  if (value <= 0) return "";
  let remaining = Math.floor(value);
  let result = "";
  for (const [amount, symbol] of ROMAN_NUMERALS) {
    while (remaining >= amount) {
      result += symbol;
      remaining -= amount;
    }
  }
  return result;
}

function hasChapterNode(nodes: readonly OutlineNode[]): boolean {
  for (const node of nodes) {
    if (node.kind === "chapter") return true;
    if (node.children.length > 0 && hasChapterNode(node.children)) return true;
  }
  return false;
}

/**
 * Compute LaTeX-style hierarchical numbers keyed by node id.
 * Starred sections, paragraphs, subparagraphs, and labels are left unnumbered.
 */
export function computeOutlineNumbers(
  nodes: readonly OutlineNode[],
): Map<string, string> {
  const numbers = new Map<string, string>();
  const usesChapters = hasChapterNode(nodes);
  const counters = {
    part: 0,
    chapter: 0,
    section: 0,
    subsection: 0,
    subsubsection: 0,
  };

  const visit = (list: readonly OutlineNode[]) => {
    for (const node of list) {
      if (!node.starred) {
        switch (node.kind) {
          case "part": {
            counters.part += 1;
            numbers.set(node.id, toRoman(counters.part));
            break;
          }
          case "chapter": {
            counters.chapter += 1;
            counters.section = 0;
            counters.subsection = 0;
            counters.subsubsection = 0;
            numbers.set(node.id, `${counters.chapter}`);
            break;
          }
          case "section": {
            counters.section += 1;
            counters.subsection = 0;
            counters.subsubsection = 0;
            const prefix =
              usesChapters && counters.chapter > 0
                ? `${counters.chapter}.`
                : "";
            numbers.set(node.id, `${prefix}${counters.section}`);
            break;
          }
          case "subsection": {
            counters.subsection += 1;
            counters.subsubsection = 0;
            const parts: number[] = [];
            if (usesChapters && counters.chapter > 0) {
              parts.push(counters.chapter);
            }
            if (counters.section > 0 || parts.length > 0) {
              parts.push(counters.section);
            }
            parts.push(counters.subsection);
            numbers.set(node.id, parts.join("."));
            break;
          }
          case "subsubsection": {
            counters.subsubsection += 1;
            const parts: number[] = [];
            if (usesChapters && counters.chapter > 0) {
              parts.push(counters.chapter);
            }
            if (counters.section > 0 || parts.length > 0) {
              parts.push(counters.section);
            }
            if (counters.subsection > 0 || parts.length > 0) {
              parts.push(counters.subsection);
            }
            parts.push(counters.subsubsection);
            numbers.set(node.id, parts.join("."));
            break;
          }
          default:
            break;
        }
      }
      if (node.children.length > 0) {
        visit(node.children);
      }
    }
  };

  visit(nodes);
  return numbers;
}

const TEXT_WRAPPER_COMMANDS = new Set([
  "textbf",
  "textit",
  "emph",
  "texttt",
  "textsc",
  "underline",
  "textup",
  "textnormal",
  "mbox",
]);

/**
 * Lightly simplify common LaTeX text wrappers for readable sidebar display
 * while preserving inline math spans and keeping raw titles for tooltips.
 */
export function formatOutlineTitle(rawTitle: string): string {
  let out = "";
  let i = 0;
  let inMath = false;

  const readBalanced = (start: number): [string, number] | null => {
    if (rawTitle[start] !== "{") return null;
    let depth = 0;
    let cursor = start;
    while (cursor < rawTitle.length) {
      const ch = rawTitle[cursor];
      if (ch === "\\") {
        cursor += 2;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return [rawTitle.slice(start + 1, cursor), cursor + 1];
        }
      }
      cursor += 1;
    }
    return null;
  };

  while (i < rawTitle.length) {
    const ch = rawTitle[i];
    if (ch === "$") {
      inMath = !inMath;
      out += ch;
      i += 1;
      continue;
    }
    if (!inMath && ch === "~") {
      out += " ";
      i += 1;
      continue;
    }
    if (ch === "\\") {
      const next = rawTitle[i + 1];
      if (
        !inMath &&
        (next === "&" || next === "%" || next === "$" || next === "_" || next === "#")
      ) {
        out += next;
        i += 2;
        continue;
      }
      if (!inMath && next && /[A-Za-z]/.test(next)) {
        let end = i + 1;
        while (end < rawTitle.length && /[A-Za-z]/.test(rawTitle[end])) {
          end += 1;
        }
        const cmd = rawTitle.slice(i + 1, end);
        if (TEXT_WRAPPER_COMMANDS.has(cmd) && rawTitle[end] === "{") {
          const parsed = readBalanced(end);
          if (parsed) {
            out += formatOutlineTitle(parsed[0]);
            i = parsed[1];
            continue;
          }
        }
        out += rawTitle.slice(i, end);
        i = end;
        continue;
      }
    }
    out += ch;
    i += 1;
  }

  return out.replace(/\s+/g, " ").trim();
}

export function countSectionNodes(nodes: readonly OutlineNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind !== "label") count += 1;
    if (node.children.length > 0) count += countSectionNodes(node.children);
  }
  return count;
}

export function countLabelNodes(nodes: readonly OutlineNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "label") count += 1;
    if (node.children.length > 0) count += countLabelNodes(node.children);
  }
  return count;
}

function getVisibleChildren(
  node: OutlineNode,
  showLabels: boolean,
): OutlineNode[] {
  return showLabels
    ? node.children
    : node.children.filter((child) => child.kind !== "label");
}

export function collectCollapsibleIds(
  nodes: readonly OutlineNode[],
  showLabels: boolean,
): string[] {
  const ids: string[] = [];
  const visit = (list: readonly OutlineNode[]) => {
    for (const node of list) {
      if (!showLabels && node.kind === "label") continue;
      const children = getVisibleChildren(node, showLabels);
      if (children.length > 0) {
        ids.push(node.id);
        visit(children);
      }
    }
  };
  visit(nodes);
  return ids;
}

export function flattenVisibleOutline(
  nodes: readonly OutlineNode[],
  numbers: ReadonlyMap<string, string>,
  collapsedIds: ReadonlySet<string>,
  showLabels: boolean,
): FlattenedOutlineItem[] {
  const items: FlattenedOutlineItem[] = [];

  const visit = (
    list: readonly OutlineNode[],
    depth: number,
    parentId: string | null,
  ) => {
    for (const node of list) {
      if (!showLabels && node.kind === "label") continue;
      const visibleChildren = getVisibleChildren(node, showLabels);
      const hasChildren = visibleChildren.length > 0;
      const isExpanded = !collapsedIds.has(node.id);

      items.push({
        node,
        depth,
        parentId,
        number: numbers.get(node.id) ?? "",
        displayTitle:
          node.kind === "label" ? node.title : formatOutlineTitle(node.title),
        hasChildren,
        isExpanded,
        visibleChildCount: visibleChildren.length,
      });

      if (hasChildren && isExpanded) {
        visit(visibleChildren, depth + 1, node.id);
      }
    }
  };

  visit(nodes, 0, null);
  return items;
}

/**
 * Resolve which visible node represents the current editor cursor line.
 * When the matching node sits inside a collapsed branch, returns its nearest
 * visible ancestor so the user keeps orientation.
 */
export function findActiveVisibleOutlineId(
  nodes: readonly OutlineNode[],
  cursorLine: number,
  collapsedIds: ReadonlySet<string>,
  showLabels: boolean,
): string | null {
  if (cursorLine < 1) return null;

  let activeVisibleId: string | null = null;
  let lastLine = -1;

  const visit = (
    list: readonly OutlineNode[],
    collapsedAncestorId: string | null,
  ) => {
    for (const node of list) {
      if (!showLabels && node.kind === "label") continue;
      if (node.lineNumber <= cursorLine && node.lineNumber >= lastLine) {
        lastLine = node.lineNumber;
        activeVisibleId = collapsedAncestorId ?? node.id;
      }
      const visibleChildren = getVisibleChildren(node, showLabels);
      if (visibleChildren.length > 0) {
        const nextCollapsed =
          collapsedAncestorId ?? (collapsedIds.has(node.id) ? node.id : null);
        visit(visibleChildren, nextCollapsed);
      }
    }
  };

  visit(nodes, null);
  return activeVisibleId;
}
