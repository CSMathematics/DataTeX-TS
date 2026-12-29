import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Checkbox, Group, Loader, Modal, SegmentedControl, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import type { BasketReview } from "../../services/quickInsert";
import {
  stringIndexToUtf8ByteOffset as byte, utf8ByteOffsetToStringIndex as index,
  type LatexPackageAnalysis, type PackageStudioSourceFocus,
} from "../../services/packageStudioService";
import { bodyRange, destinations, planStudio, position, resolveDocument, type StudioPlan } from "./studioDocument";
import type { StudioDocument } from "./useStudioDocument";
import { StudioSource } from "./StudioSource";

type Props = {
  studio: StudioDocument;
  activeId: string;
  analysis: LatexPackageAnalysis | null;
  analysisError?: string | null;
  focus?: PackageStudioSourceFocus | null;
  showCode: number;
  graphics?: {
    plan?: StudioPlan;
    error?: string;
    warnings?: string[];
    select?: (next: PackageStudioSourceFocus) => void;
    requestReview?: () => void;
    validate: () => boolean;
    apply: () => boolean;
    dismiss: () => void;
    save: boolean;
    saveAs?: string;
  };
};

async function syncPreamble(id: string) {
  try {
    await invoke("sync_preamble_content_cmd", { resourceId: id });
  } catch (error) {
    notifications.show({ color: "yellow", title: "Preamble Library", message: String(error) });
  }
  window.dispatchEvent(new Event("datatex:preamble-catalog-changed"));
  void useDatabaseStore.getState().fetchResourcesForLoadedCollections();
}

export function StudioChanges({ studio, activeId, analysis, analysisError, focus: captured, showCode, graphics }: Props) {
  const { t } = useTranslation();
  const { host, session, path, source, context, revision } = studio;
  const { drafts } = session;
  const focus = !graphics && session.focus?.source === source && session.focus?.documentId === path
    ? session.focus ?? null : captured?.source === source && captured?.documentId === path ? captured ?? null : null;
  const active = drafts[activeId];
  const target = active && destinations(activeId, active);
  const prefersBody = Boolean(graphics) || (target ? Boolean(target.body) : ["graphicx", "math", "tables", "siunitx"].includes(activeId));
  const [tab, setTab] = useState(prefersBody ? "body" : "preamble");
  const [mode, setMode] = useState(session.mode ?? "Live");
  const [review, setReview] = useState<StudioPlan>();
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<{ key: object; plan?: StudioPlan; error?: string }>();
  const restore = session.restore;
  const key = useMemo(() => ({}), [context, analysis, revision, source, drafts, focus]);
  const plan = graphics ? graphics.plan : outcome?.key === key ? outcome.plan : undefined;
  const current = useRef(plan);
  current.current = plan;
  const included = graphics ? [] : Object.keys(drafts).filter(id => drafts[id].included);
  const basket = included.includes("basket") ? drafts.basket.fields.get("request") as BasketReview : undefined;
  const name = path?.split(/[\\/]/).pop();
  const whole = Boolean(plan?.wholeDocument);
  const range = context && source !== undefined ? whole ? [0, source.length] : bodyRange(context, source) : null;
  useEffect(() => {
    setTab(prefersBody && range ? "body" : "preamble");
  }, [activeId, prefersBody, Boolean(range), showCode]);
  useEffect(() => {
    setReview(undefined);
    setError("");
    if (!context || source === undefined || graphics) return;
    let active = true;
    planStudio(context, source, analysis, drafts, focus).then(
      plan => { if (active && plan) setOutcome({ key, plan }); },
      error => { if (active) setOutcome({ key, error: String(error) }); },
    );
    return () => { active = false; };
  }, [key, Boolean(graphics)]);
  const frozen = graphics && !graphics.requestReview ? graphics.plan : undefined;
  useEffect(() => {
    if (!frozen) return;
    setShared(false);
    setReview(frozen);
  }, [frozen]);
  useEffect(() => () => { current.current = undefined; }, []);
  const stale = t("packageStudio.live.stale", { defaultValue: "The source or assignment changed. Reload and review again. Close any open preamble tab first." });
  const copy = t("packageStudio.live.copy", { defaultValue: "Create a copy and assign it to this file only" });
  const sharedLabel = t("packageStudio.live.shared", { defaultValue: "Save the original preamble for all files using it" });
  const assignments = context?.assignmentCount == null ? "" : t("preambles.explicitAssignments", {
    defaultValue: "File assignments ({{count}})", count: context.assignmentCount,
  });

  const apply = async () => {
    if (!host || !path || source === undefined || !context || !plan || plan !== review || busy) return;
    setBusy(true);
    setError("");
    try {
      const check = () => {
        if (basket && (!plan.bodyEdit || drafts.basket?.fields.get("request") !== basket || !basket.current(focus))) {
          throw new Error(t("database.basket.targetChanged"));
        }
        if (current.current !== plan || (graphics && !graphics.validate()) ||
            !host.check(path, source, context.preamblePath)) throw new Error(stale);
      };
      check();
      const newPath = plan.external && !shared ? await save({
        defaultPath: path.replace(/(\.tex)?$/i, "-preamble.tex"),
        filters: [{ name: "LaTeX", extensions: ["tex"] }],
      }) : null;
      if (plan.external && !shared && !newPath) return;
      if (basket) await basket.verify();
      const fresh = await resolveDocument(host, path, source);
      check();
      if (JSON.stringify(context) !== JSON.stringify(fresh)) throw new Error(stale);
      let revert: (() => Promise<void>) | undefined;
      let updatedId = "";
      if (plan.external) {
        const resourceId = context.resourceId;
        if (!resourceId) throw new Error(stale);
        if (shared && context.kind === "user" && context.preambleId) {
          updatedId = context.preambleId;
          await invoke("write_preamble_resource_cmd", {
            resourceId: updatedId, content: plan.preamble, expectedContent: plan.original,
          });
          revert = async () => {
            await invoke("write_preamble_resource_cmd", {
              resourceId: updatedId, content: plan.original, expectedContent: plan.preamble,
            });
            await syncPreamble(updatedId);
          };
        } else if (newPath) {
          const created = await invoke<Resource>("studio_copy_preamble_cmd", {
            resourceId, expectedAssignment: context.assigned, path: newPath, content: plan.preamble,
          });
          updatedId = created.id;
          revert = async () => {
            const now = await resolveDocument(host, path, source);
            if (now.resourceId !== resourceId || now.assigned !== created.id) throw new Error(stale);
            const saved = await invoke<NonNullable<Resource["metadata"]>>("assign_file_preamble_cmd", {
              resourceId, preambleId: context.assigned,
            });
            useDatabaseStore.getState().setResourceMetadataLocal(resourceId, saved);
            window.dispatchEvent(new CustomEvent("datatex:preamble-assigned", {
              detail: { resourceId, preambleId: context.assigned },
            }));
          };
        } else throw new Error(stale);
      }
      try {
        check();
        if (!(graphics ? graphics.apply() :
          host.apply(path, source, plan.edits, plan.bodyEdit ? focus : null))) throw new Error(stale);
      } catch (cause) {
        if (revert) {
          try { await revert(); }
          catch (rollback) { throw new Error(`${cause} · Preamble rollback failed: ${rollback}`); }
        }
        throw cause;
      }
      if (updatedId) {
        if (newPath) {
          window.dispatchEvent(new CustomEvent("datatex:preamble-assigned", {
            detail: { resourceId: context.resourceId, preambleId: updatedId },
          }));
        }
        void syncPreamble(updatedId);
      }
      if (revert) session.restore = revert;
      if (basket) {
        useInsertBasketStore.getState().consume(basket.items);
        delete drafts.basket;
      }
      for (const id of included) studio.include(id, false);
      session.focus = undefined;
      setReview(undefined);
      studio.reload();
      if (!graphics?.save && !graphics?.saveAs) notifications.show({ color: "teal", message: t("packageStudio.live.applied", {
        defaultValue: "Changes applied. Save the editor document to keep its edits.",
      }) });
    } catch (err) {
      setError(String(err));
      setReview(undefined);
    } finally { setBusy(false); }
  };

  const problem = error || studio.error || graphics?.error || analysisError || (outcome?.key === key && outcome.error);
  const preamble = !whole && (tab === "preamble" || !range);
  const anchor = graphics && plan?.bodyEdit && !whole ? plan.bodyEdit.range.start
    : source !== undefined && focus ? position(source, index(source, focus.cursorByte)) : null;
  const label = context?.kind === "embedded" ? name : context?.label || "—";
  const start = range?.[0] ?? 0;
  const end = range?.[1] ?? 0;
  const text = source ?? "";
  const from = plan?.bodyEdit ? index(text, plan.bodyEdit.range.start.byte) - start
    : focus ? index(text, focus.selectionStartByte) - start : -1;
  const to = plan?.bodyEdit ? index(text, plan.bodyEdit.range.end.byte) - start
    : focus ? index(text, focus.selectionEndByte) - start : -1;
  const body = text.slice(start, end);
  const liveBody = plan?.bodyEdit ? body.slice(0, from) + plan.bodyEdit.replacement + body.slice(to) : body;
  const external = context && context.kind !== "embedded";
  const inBody = Boolean(range && from >= 0 && to <= body.length);
  const inPreamble = context?.kind === "embedded" && focus && focus.selectionEndByte <=
    (context.bounds?.[0] ?? byte(text, text.length));
  const preambleSelection = inPreamble && focus && context ? [focus.selectionStartByte, focus.selectionEndByte].map(offset => {
    let value = index(text, offset);
    if (mode === "Live" && plan) {
      for (const edit of plan.edits) {
        if (edit === plan.bodyEdit || offset < edit.range.start.byte) continue;
        const a = index(text, edit.range.start.byte);
        const b = index(text, edit.range.end.byte);
        value = offset < edit.range.end.byte ? a : value + edit.replacement.length - (b - a);
      }
    }
    return value;
  }) as [number, number] : undefined;
  const canApply = context && plan && !plan.blocked && (plan.external || plan.edits.length > 0);
  const retry = t("packageStudio.live.reload", { defaultValue: "Reload" });
  return <>
    <Stack gap={6} p="xs">
      <Text size="xs" fw={600} truncate pr={62} title={path}>
        {name} · {external ? "Fragment" : "LaTeX"} · {anchor
          ? `${whole ? "LaTeX" : inBody ? "Body" : inPreamble ? "Preamble" : "LaTeX"} ${anchor.line}:${anchor.column}` : "—"}
      </Text>
      <Group gap={5} justify="space-between">
        {whole ? <Text size="xs" fw={600}>LaTeX</Text> : <SegmentedControl size="xs" value={preamble ? "preamble" : "body"} onChange={setTab} data={[
          { value: "preamble", label: `Preamble${plan && plan.original !== plan.preamble ? " •" : ""}` },
          { value: "body", label: `Body${plan?.proposed ? " •" : ""}`, disabled: !range },
        ]} />}
        <SegmentedControl size="xs" value={mode} data={["Original", "Live", "Diff"]}
          onChange={value => { session.mode = value as typeof mode; setMode(session.mode); }} />
      </Group>
      <Group justify="space-between" gap={4} wrap="nowrap">
        <Text size="xs" c="dimmed" truncate title={context?.preamblePath || path}>
          {preamble ? label : name}{preamble && external && context.engine ? ` · ${context.engine.split(/[\\/]/).pop()}` : ""}
        </Text>
        {(external || studio.error) && <Button variant="subtle" size="compact-xs"
          onClick={() => host?.openLibrary(context?.preambleId ?? "auto", context?.resourceId ?? undefined)}>
          {t("packageStudio.live.library", { defaultValue: "Preamble Library" })}
        </Button>}
      </Group>
    </Stack>
    {context && <StudioSource key={mode === "Diff" ? "diff" : "source"} mode={mode}
      original={preamble ? context.preamble : body}
      live={preamble ? plan?.preamble ?? context.preamble : liveBody}
      lineOffset={preamble ? 0 : position(text, start).line - 1}
      selection={whole && plan?.bodyEdit ? undefined : preamble ? preambleSelection : inBody
        ? [from, plan?.bodyEdit && mode === "Live" ? from + plan.bodyEdit.replacement.length : to] : undefined}
      onSelect={basket || (graphics && !graphics.select) || preamble || !path ? undefined : (a, b) => {
        const next = { documentId: path, source: text, cursorByte: byte(text, start + b),
          selectionStartByte: byte(text, start + a), selectionEndByte: byte(text, start + b) };
        if (graphics) return graphics.select?.(next);
        session.focus = next;
        studio.refresh();
      }} />}
    <Stack gap={6} className="studio-panel-footer">
      {problem && <Alert color="var(--app-danger)">{problem} <Button size="compact-xs" onClick={studio.reload}>{retry}</Button></Alert>}
      {plan?.blocked === "registration" && <Alert color="var(--app-warning)">{t("packageStudio.live.register", {
        defaultValue: "Register this fragment in the library to attach a preamble. No packages will be written into its body.",
      })}</Alert>}
      {plan?.blocked === "position" && <Alert color="var(--app-warning)">{t("packageStudio.live.choose", {
        defaultValue: "Choose an insertion point in Body. The current cursor is outside the document body.",
      })}</Alert>}
      {plan?.external && <Text size="xs">{copy}</Text>}
      {plan?.shellEscape && <Text size="xs" c="var(--app-warning)">LaTeX · shell-escape</Text>}
      <Group gap={6}>
        {included.map(id => <Button key={id} size="compact-xs" variant="light" disabled={busy}
          onClick={() => studio.include(id, false)}>{id} ×</Button>)}
      </Group>
      <Group justify="space-between" gap={5}>
        {frozen && graphics && <Button size="xs" variant="default" disabled={busy} onClick={graphics.dismiss}>
          {t("packageStudio.editReview.discard", { defaultValue: "Discard" })}
        </Button>}
        {!plan && !problem ? <Loader size="xs" /> : <Text size="xs" c="dimmed">
          {whole ? "LaTeX" : plan?.bodyEdit ? (plan.original !== plan.preamble ? "Preamble + Body" : "Body") : canApply ? "Preamble" : "—"}
        </Text>}
        <Button size="xs" disabled={!canApply || busy} onClick={() => {
          if (graphics?.requestReview) return graphics.requestReview();
          setShared(false);
          setReview(plan);
        }}>
          {t("packageStudio.live.review", { defaultValue: "Review changes" })}
        </Button>
      </Group>
      {restore && <Button size="compact-xs" variant="subtle" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await restore(); session.restore = undefined; studio.reload(); }
        catch (err) { setError(String(err)); }
        finally { setBusy(false); }
      }}>{t("packageStudio.live.restore", { defaultValue: "Restore previous preamble · body undo in editor" })}</Button>}
    </Stack>
    <Modal opened={Boolean(review && review === plan && (!graphics || frozen))} onClose={() => {
      if (busy) return;
      setReview(undefined);
      if (frozen) graphics?.dismiss();
    }}
      zIndex={graphics ? 2100 : undefined}
      transitionProps={{ duration: 0 }}
      title={`${name} · ${graphics ? "TikZ" : included.join(", ")}`} size="xl">
      {review && <Stack gap="sm">
        {graphics?.saveAs && <Text size="sm" style={{ overflowWrap: "anywhere" }}>Save As: {graphics.saveAs}</Text>}
        {graphics?.warnings?.map(message => <Alert key={message} color="var(--app-warning)">{message}</Alert>)}
        {review.preamble !== review.original && <>
          <Text size="sm" fw={600}>Preamble · {label}</Text>
          <div style={{ display: "flex", height: "28vh" }}>
            <StudioSource original={review.original} live={review.preamble} mode="Diff" />
          </div>
          {review.external && <Text size="sm">{shared ? sharedLabel : copy} · {context?.engine}</Text>}
          {review.external && assignments && <Text size="xs" c="dimmed">{assignments}</Text>}
          {review.external && context?.kind === "user" && <Checkbox checked={shared} disabled={busy}
            label={sharedLabel} onChange={event => setShared(event.currentTarget.checked)} />}
        </>}
        {review.bodyEdit && <>
          <Text size="sm" fw={600}>{whole ? "LaTeX" : "Body"} · {name} · {review.bodyEdit.range.start.line}:{review.bodyEdit.range.start.column}</Text>
          <div style={{ display: "flex", height: "28vh" }}>
            <StudioSource original={text} live={review.body} mode="Diff" />
          </div>
        </>}
        <Button loading={busy} onClick={() => void apply()}>
          {graphics?.saveAs ? t("packageStudio.live.saveAs", { defaultValue: "Apply and save as" })
            : graphics?.save ? t("packageStudio.live.save", { defaultValue: "Apply and save" })
            : t("packageStudio.live.apply", { defaultValue: "Apply changes" })}
        </Button>
      </Stack>}
    </Modal>
  </>;
}
