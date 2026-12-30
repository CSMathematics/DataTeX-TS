import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

import {
  buildAiAssetCatalog,
  commandExpectsArguments,
  expandPromptCommand,
  loadAiAssetCatalog,
  parseFrontmatter,
} from "./aiAssets";
import { useProjectStore } from "../../stores/projectStore";

beforeEach(() => {
  invokeMock.mockReset();
  useProjectStore.setState({
    rootPath: null,
    projectRoots: [],
    projectData: [],
    loadingFiles: false,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("parseFrontmatter", () => {
  it("parses simple key/value frontmatter and body", () => {
    expect(
      parseFrontmatter(
        "---\nname: my-skill\ndescription: Does things\n---\nBody line",
      ),
    ).toEqual({
      attributes: { name: "my-skill", description: "Does things" },
      body: "Body line",
    });
  });

  it("unquotes values and supports multiline values", () => {
    expect(
      parseFrontmatter(
        '---\ndescription: "Quoted: value"\nnotes: |\n  line one\n  line two\n---\nBody',
      ),
    ).toEqual({
      attributes: { description: "Quoted: value", notes: "line one\nline two" },
      body: "Body",
    });
  });

  it("returns the raw text when there is no frontmatter", () => {
    expect(parseFrontmatter("Just instructions")).toEqual({
      attributes: {},
      body: "Just instructions",
    });
  });
});

describe("buildAiAssetCatalog", () => {
  it("builds skills and commands with fallbacks and precedence", () => {
    const catalog = buildAiAssetCatalog({
      files: [
        {
          path: "/project/.agents/skills/table-builder/SKILL.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "skill",
          raw: "---\ndescription: Build tables\n---\nProject table instructions.",
        },
        {
          path: "/user/skills/table-builder/SKILL.md",
          scope: "global",
          sourceRoot: "/user",
          kind: "skill",
          raw: "---\nname: table-builder\ndescription: Global\n---\nGlobal table instructions.",
        },
        {
          path: "/project/.agents/commands/explain.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "command",
          raw: "---\ndescription: Explain it\nargument-hint: '[text]'\n---\nExplain $ARGUMENTS.",
        },
        {
          path: "/project/.agents/commands/empty.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "command",
          raw: "---\ndescription: Empty\n---\n   ",
        },
      ],
    });

    expect(catalog.skills).toHaveLength(1);
    expect(catalog.skills[0]).toMatchObject({
      id: "table-builder",
      name: "table-builder",
      description: "Build tables",
      body: "Project table instructions.",
      source: "project",
    });
    expect(catalog.commands).toHaveLength(1);
    expect(catalog.commands[0]).toMatchObject({
      id: "explain",
      description: "Explain it",
      argumentHint: "[text]",
      template: "Explain $ARGUMENTS.",
    });
    expect(catalog.warnings).toEqual([
      {
        path: "/user/skills/table-builder/SKILL.md",
        reason: "duplicate",
        duplicateOf: "/project/.agents/skills/table-builder/SKILL.md",
      },
      { path: "/project/.agents/commands/empty.md", reason: "empty" },
    ]);
  });

  it("skips skills whose folder name or frontmatter name collides", () => {
    const catalog = buildAiAssetCatalog({
      files: [
        {
          path: "/project/.claude/skills/alpha/SKILL.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "skill",
          raw: "---\nname: beta\n---\nFirst instructions.",
        },
        {
          path: "/project/.opencode/skills/beta/SKILL.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "skill",
          raw: "---\ndescription: Same name as folder\n---\nSecond instructions.",
        },
        {
          path: "/home/user/.claude/skills/alpha/SKILL.md",
          scope: "global",
          sourceRoot: "/home/user/.claude",
          kind: "skill",
          raw: "---\ndescription: Same folder name\n---\nThird instructions.",
        },
      ],
    });

    expect(catalog.skills).toHaveLength(1);
    expect(catalog.skills[0]).toMatchObject({
      id: "beta",
      path: "/project/.claude/skills/alpha/SKILL.md",
    });
    expect(catalog.warnings).toEqual([
      {
        path: "/project/.opencode/skills/beta/SKILL.md",
        reason: "duplicate",
        duplicateOf: "/project/.claude/skills/alpha/SKILL.md",
      },
      {
        path: "/home/user/.claude/skills/alpha/SKILL.md",
        reason: "duplicate",
        duplicateOf: "/project/.claude/skills/alpha/SKILL.md",
      },
    ]);
  });

  it("reports duplicate paths found by the backend", () => {
    const catalog = buildAiAssetCatalog({
      files: [
        {
          path: "/home/user/.claude/skills/real/SKILL.md",
          scope: "global",
          sourceRoot: "/home/user/.claude",
          kind: "skill",
          raw: "---\nname: real\n---\nBody.",
        },
      ],
      duplicates: [
        {
          path: "/home/user/.codex/skills/link/SKILL.md",
          keptPath: "/home/user/.claude/skills/real/SKILL.md",
        },
      ],
    });

    expect(catalog.skills).toHaveLength(1);
    expect(catalog.warnings).toEqual([
      {
        path: "/home/user/.codex/skills/link/SKILL.md",
        reason: "duplicate",
        duplicateOf: "/home/user/.claude/skills/real/SKILL.md",
      },
    ]);
  });
});

describe("prompt command helpers", () => {
  const base = {
    id: "summarize",
    name: "summarize",
    description: "",
    template: "Summarize the document.",
    source: "project" as const,
    path: "/p/.agents/commands/summarize.md",
  };

  it("detects commands that need arguments", () => {
    expect(commandExpectsArguments(base)).toBe(false);
    expect(
      commandExpectsArguments({
        ...base,
        template: "Explain $ARGUMENTS",
      }),
    ).toBe(true);
    expect(
      commandExpectsArguments({ ...base, argumentHint: "[x]" }),
    ).toBe(true);
  });

  it("expands argument placeholders and appends trailing args", () => {
    expect(
      expandPromptCommand(
        { ...base, template: "Explain $ARGUMENTS and $ARGUMENTS" },
        "limits",
      ),
    ).toBe("Explain limits and limits");
    expect(expandPromptCommand(base, "extra")).toBe(
      "Summarize the document.\n\nextra",
    );
    expect(expandPromptCommand(base, "")).toBe("Summarize the document.");
  });
});

describe("loadAiAssetCatalog", () => {
  it("passes project roots to the backend command and parses the result", async () => {
    useProjectStore.setState({
      rootPath: "/project",
      projectRoots: ["/project", "/other"],
    });
    invokeMock.mockResolvedValue({
      files: [
        {
          path: "/project/.agents/skills/table-builder/SKILL.md",
          scope: "project",
          sourceRoot: "/project",
          kind: "skill",
          raw: "---\ndescription: Tables\n---\nBuild tables.",
        },
      ],
      duplicates: [
        {
          path: "/home/user/.claude/skills/table-builder/SKILL.md",
          keptPath: "/project/.agents/skills/table-builder/SKILL.md",
        },
      ],
      globalRoot: "/home/user/.config/datatex",
      projectRoots: ["/project", "/other"],
    });

    const loaded = await loadAiAssetCatalog();
    expect(invokeMock).toHaveBeenCalledWith("list_ai_asset_files_cmd", {
      projectRoots: ["/project", "/other"],
    });
    expect(loaded.globalRoot).toBe("/home/user/.config/datatex");
    expect(loaded.catalog.skills.map((skill) => skill.id)).toEqual([
      "table-builder",
    ]);
    expect(loaded.catalog.warnings).toEqual([
      {
        path: "/home/user/.claude/skills/table-builder/SKILL.md",
        reason: "duplicate",
        duplicateOf: "/project/.agents/skills/table-builder/SKILL.md",
      },
    ]);
  });
});
