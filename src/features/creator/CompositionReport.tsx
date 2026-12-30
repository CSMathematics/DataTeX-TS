import { Alert, Anchor, Stack, Text } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../../stores/settingsStore";
import type { DocumentDraft, DocumentNode } from "./documentDraft";
import type { ExamEdition } from "./examOutputs";

type Origin = { nodeId: string; path: string | null; line: number };
type Reference = { origin: Origin; name: string };
export type Composition = {
  blocked: boolean;
  firstError: number | null;
  fingerprint: string;
  revision: number;
  engine: string;
  preamble: string;
  preamblePath: string | null;
  page?: { setup: string; front: string; logo: string | null } | null;
  parts: Array<Pick<Origin, "nodeId" | "path"> & {
    prefix?: string; body: string; bodyLine: number; preamble: string; preamblePath: string | null;
  }>;
  packages: Record<string, string[]>;
  definitions: Record<string, string>;
  dependencies: Array<{ origin: Origin; kind: string; argument: string; path: string }>;
  labels: Record<string, Origin>;
  references: Reference[];
  citations: Reference[];
  edition?: string;
  diagnostics: Array<{ origin: Origin; code: string; detail: string }>;
};

export function compositionDefaults() {
  const { texEngine, compilation } = useSettingsStore.getState().settings;
  return {
    defaultEngine: texEngine.defaultEngine, defaultPreamble: compilation.defaultFilePreamble || "auto",
  };
}

export function draftRequest(scope: string, draft: DocumentDraft, edition?: ExamEdition) {
  return { scope, id: draft.id, revision: draft.revision, ...compositionDefaults(),
    ...(edition ? { edition } : {}) };
}

export async function composeDraft(scope: string, draft: DocumentDraft, edition?: ExamEdition) {
  const plan = await invoke<Composition>("compose_draft_cmd", draftRequest(scope, draft, edition));
  if (plan.revision !== draft.revision) throw "draft_conflict";
  return plan;
}

export function compositionInputs(plan: Composition) {
  return [...new Set([plan.preamblePath, ...plan.parts.flatMap(p => [p.path, p.preamblePath]),
    ...plan.dependencies.map(d => d.path)].filter((path): path is string => !!path))];
}

export function inputSummary(paths: string[]) {
  return paths.slice(0, 12).join("\n") + (paths.length > 12 ? `\n+${paths.length - 12}` : "");
}

export function withCompileError(plan: Composition, detail: string, nodeId?: string | null, line?: number | null): Composition {
  const origin = { nodeId: nodeId ?? "", line: line ?? 1, path: null };
  return { ...plan, diagnostics: [...plan.diagnostics, { origin, code: "compile", detail }] };
}

export function CompositionReport({ plan, nodes, onSelect, source }: {
  plan: Composition; nodes: DocumentNode[]; onSelect?: (nodeId: string) => void; source?: string;
}) {
  const { t } = useTranslation();
  const titles = new Map(nodes.map((n, i) => [n.nodeId, `${i + 1}. ${n.title}`]));
  const files = [...new Set(plan.dependencies.map(d => d.path))];
  const packages = Object.entries(plan.packages).map(([name, options]) =>
    options.length ? `${name}[${options.join(", ")}]` : name);
  const count = plan.diagnostics.length;
  return <Alert color={count ? "orange" : "blue"} styles={{ body: { minWidth: 0 } }}
    style={{ overflowWrap: "anywhere" }}>
    <Stack gap="xs">
      <div role="status" tabIndex={-1} ref={focusReport}>
        <Text fw={600} size="sm">{plan.engine} · {count
          ? t("composition.issues", { n: count }) : t("composition.clear")}</Text>
        <Text size="xs">{source ?? t("composition.scope", { n: plan.revision })}</Text>
      </div>
      {count > 0 && <Stack gap="xs" mah={220} style={{ overflowY: "auto" }}>
        {plan.diagnostics.map(({ origin, code, detail }, index) => {
          const title = titles.get(origin.nodeId);
          return <div key={index}>
            {title ? <Anchor component="button" type="button" size="sm" ta="left" underline="always" c="inherit" fw={600}
              onClick={() => onSelect ? onSelect(origin.nodeId) : document.getElementById(`draft-node-${origin.nodeId}`)?.focus()}>
              {title}
            </Anchor> : <Text size="sm" fw={500}>{source ?? t("composition.document")}</Text>}
            <Text size="sm">{code === "gradingRules" ? `${t("rules.blocked")} ${t(`rules.issue.${detail}`)}`
              : code === "answers"
                ? `${t("composition.problem.answers")}: ${t(`answers.outputIssue.${detail}`, { defaultValue: detail })}`
                : code === "rubric"
                  ? t("composition.problem.rubric")
                  : t(`composition.problem.${code}`) + (detail ? `: ${detail}` : "")}</Text>
            <Text size="xs">{origin.path && `${origin.path} · `}{t("composition.line", { n: origin.line })}</Text>
          </div>;
        })}
      </Stack>}
      <details>
        <summary style={{ cursor: "pointer" }}>{t("composition.details", { files: files.length, packages: packages.length })}</summary>
        <Stack gap="xs" mt="xs">
          {packages.length > 0 && <Text size="sm">{packages.join(", ")}</Text>}
          {Object.keys(plan.definitions).length > 0 && <Text size="sm">{Object.keys(plan.definitions).join(", ")}</Text>}
          {files.map(path => <Text key={path} size="xs">{path}</Text>)}
          <Text size="sm" fw={500}>{t("composition.preamble")}</Text>
          {plan.preamblePath && <Text size="xs">{plan.preamblePath}</Text>}
          <Text component="pre" size="xs" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>{plan.preamble}{plan.page && `\n${plan.page.setup}`}</Text>
        </Stack>
      </details>
    </Stack>
  </Alert>;
}

function focusReport(element: HTMLDivElement | null) {
  element?.focus();
}
