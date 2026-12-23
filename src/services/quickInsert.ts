import type { editor } from "monaco-editor";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { bodyRange, resolveDocument, type StudioDraft, type StudioHost } from "../components/packages/studioDocument";
import i18n from "../i18n";
import { useInsertBasketStore, type InsertBasketItem } from "../stores/insertBasketStore";
import { useTabsStore } from "../stores/useTabsStore";
import { basketBody, type basketDestination } from "./basketEditor";
import { portableSetup } from "./fragmentRequirements";
import { analyzeLatexPackages, type PackageStudioSourceFocus } from "./packageStudioService";

type Destination = NonNullable<ReturnType<typeof basketDestination>>;
type Defaults = Pick<StudioHost, "defaultEngine" | "defaultPreamble">;
export type BasketReview = {
  items: InsertBasketItem[];
  current: (focus: PackageStudioSourceFocus | null) => boolean;
  verify: () => Promise<void>;
};
export type BasketReport = {
  target: string;
  failed: { path: string; reason: string }[];
  ready: number;
  review: boolean;
  proceed?: () => Promise<void>;
};

function reason(cause: unknown) {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (message === "draft_database_changed") return i18n.t("database.basket.targetChanged");
  return message.startsWith("draft_")
    ? i18n.t(`draftOutput.errors.${message}`, { defaultValue: message }) : message;
}

type Sources = Record<string, { path: string; packages: string[] }>;

async function lookup(scope: string, items: InsertBasketItem[]) {
  try {
    return await invoke<Sources>("basket_sources_cmd", { scope, ids: items.map(item => item.id) });
  } catch (error) {
    throw Error(reason(error));
  }
}

/** The destination is captured synchronously in App, before loading this module. */
export async function quickInsert(
  destination: Destination, items: InsertBasketItem[], defaults: Defaults,
  active: (view: "editor" | "package-studio") => editor.IStandaloneCodeEditor | null,
  stage: (target: string, draft: StudioDraft) => void,
): Promise<BasketReport | undefined> {
  const { target, scope, source, range, current } = destination;
  const changed = () => Error(i18n.t("database.basket.targetChanged"));
  const check = () => { if (!current(active("editor"))) throw changed(); };
  check();
  if (useInsertBasketStore.getState().target !== target ||
      items.some(item => useTabsStore.getState().getTabById(item.path)?.isDirty)) {
    if (!await ask(i18n.t("database.basket.confirmTarget", { target }), { kind: "warning" })) return;
    check();
  }
  const context = await resolveDocument(defaults, target, source, false);
  if ((context.bounds && (range.start.byte < context.bounds[1] || range.end.byte > context.bounds[2])) ||
      (!context.bounds && context.kind === "embedded")) {
    throw Error(i18n.t("draftOutput.errors.draft_position"));
  }
  const sources = await lookup(scope, items);
  const selected: InsertBasketItem[] = [];
  const parts: string[] = [];
  const saved = new Map<string, string>();
  const failed: BasketReport["failed"] = [];
  const requirements: ReturnType<typeof portableSetup>["requirements"] = [];
  const dependencies: ReturnType<typeof portableSetup>["blocks"] = [];
  for (const item of items) {
    check();
    try {
      const registered = sources[item.id];
      if (registered?.path !== item.path) throw i18n.t("database.basket.sourceChanged");
      const text = await readTextFile(item.path);
      const origin = await resolveDocument(defaults, item.path, text, false);
      const bounds = bodyRange(origin, text);
      if (!bounds) throw i18n.t("composition.problem.malformed");
      const body = await basketBody(item, text, text.slice(...bounds).trim(), target);
      if (!body || /^\s*\\(?:usepackage|RequirePackage|documentclass|usetikzlibrary)\b/m.test(body)) {
        throw i18n.t(body ? "composition.problem.malformed" : "composition.problem.empty");
      }
      const setup = portableSetup(body, origin.preamble, await analyzeLatexPackages(origin.preamble, 1), registered.packages);
      requirements.push(...setup.requirements);
      dependencies.push(...setup.blocks);
      selected.push(item);
      saved.set(item.id, text);
      parts.push(`% Inserted from: ${(item.title || item.path).replace(/[\r\n]/g, " ")}\n${body}`);
    } catch (error) {
      failed.push({ path: item.path, reason: reason(error) });
    }
  }
  check();
  const review = requirements.length > 0;
  const verify = async () => {
    const now = await lookup(scope, selected);
    for (const item of selected) {
      if (now[item.id]?.path !== item.path ||
          JSON.stringify(now[item.id].packages) !== JSON.stringify(sources[item.id].packages) ||
          await readTextFile(item.path) !== saved.get(item.id)) {
        throw Error(`${i18n.t("draftOutput.errors.draft_sources_changed")} ${item.path}`);
      }
    }
    if (await invoke<string>("get_db_path") !== scope) throw changed();
  };
  async function proceed() {
    check();
    if (failed.length || !review) await verify();
    check();
    const code = `${parts.join("\n\n")}\n`;
    if (review) {
      const request: BasketReview = {
        items: selected, verify,
        current: focus => current(active("package-studio")) && focus?.documentId === target &&
          focus.source === source && focus.selectionStartByte === range.start.byte && focus.selectionEndByte === range.end.byte,
      };
      stage(target, {
        fields: new Map([["request", request]]), included: true, dependencies,
        generated: { request, output: { code, requirements, warnings: [] } },
      });
    } else {
      if (!destination.insert(active("editor"), code)) throw changed();
      useInsertBasketStore.getState().consume(selected);
    }
  }
  if (failed.length) return { target, failed, ready: selected.length, review, proceed: selected.length ? proceed : undefined };
  await proceed();
}
