import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, Group, Text, Tooltip } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { IconCrop, IconFileTypePdf, IconHistory, IconMaximize, IconRefresh } from "@tabler/icons-react";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useTabsStore } from "../../stores/useTabsStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { localPdfUrl } from "../../hooks/usePdfState";
import { loadLocalMonaco } from "../../services/monacoLoader";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { packageLabel, requiredLatexFiles } from "../../services/latexRequirements";
import { LoadingState } from "../ui";
import {
  PdfViewerContainer, PdfiumThumbnailPreview, releaseDocument,
  type PdfViewLink, type PdfViewMemory, type PdfiumOpenDocumentResponse,
} from "./PdfViewerContainer";
import styles from "./Basket.module.css";

const CodeEditor = lazy(() => loadLocalMonaco().then(({ reactMonaco }) => ({
  default: reactMonaco.default,
})));

export const itemTitle = (item: InsertBasketItem) => item.title || item.path.split(/[/\\]/).pop() || item.id;

export function CodePreview({ items }: { items: InsertBasketItem[] }) {
  const { t } = useTranslation();
  const theme = useSettingsStore(state => state.settings.editor.theme);
  const [sources, setSources] = useState(new Map<string, string>());
  const [error, setError] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  // Reordering a combined preview changes the join, not the set of sources to read.
  const paths = JSON.stringify(items.map(item => item.path).sort());
  useEffect(() => {
    let active = true;
    setError("");
    setMissing([]);
    setSources(new Map());
    const load = async () => {
      const entries = new Map<string, string>();
      for (const path of JSON.parse(paths) as string[]) {
        if (!active) return;
        try { entries.set(path, await readTextFile(path)); }
        catch (cause) { throw Error(`${path}: ${cause}`); }
      }
      if (!active) return;
      setSources(entries);
      const files = requiredLatexFiles([...entries.values()]);
      if (files.length) {
        const result = await invoke<string[]>("missing_latex_files_cmd", { files });
        if (active) setMissing(result);
      }
    };
    void load().catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, [paths]);
  const ready = items.every(item => sources.has(item.path));
  const code = items.map(item => items.length === 1 ? sources.get(item.path)
    : `% Inserted from: ${itemTitle(item)}\n${sources.get(item.path)?.trimEnd()}`).join("\n\n");
  return <>
    {error && <Text role="alert" size="sm" c="var(--app-danger)">{error}</Text>}
    {missing.length > 0 && <Text size="sm" role="status">
      {t("database.basket.missingFiles", { list: missing.map(packageLabel).join(", ") })}
    </Text>}
    <div className={styles.viewport}>
      <Suspense fallback={<LoadingState message={t("common.loading")} />}>
        {ready ? <CodeEditor value={code} language="my-latex" beforeMount={configureLatexMonaco}
          onMount={editor => editor.layout()}
          theme={theme} options={{ readOnly: true, minimap: { enabled: false }, lineNumbers: "on",
            scrollBeyondLastLine: false, wordWrap: "on", fontSize: 14, automaticLayout: true }}/>
          : !error && <LoadingState message={t("common.loading")} />}
      </Suspense>
    </div>
  </>;
}

export async function inspectPdf(path: string) {
  const pdfPath = path.replace(/\.tex$/i, ".pdf");
  const [source, pdf] = await Promise.all([path, pdfPath].map(file => stat(file).catch(() => null)));
  const sourceTime = source?.mtime?.getTime() ?? NaN;
  const pdfTime = pdf?.mtime?.getTime() ?? NaN;
  const status = !source?.isFile ? "sourceMissing" : !pdf?.isFile ? "pdfMissing"
    : !pdf.size ? "emptyPdf" : !Number.isFinite(sourceTime) || !Number.isFinite(pdfTime) ? "unknownPdf"
    : pdfTime < sourceTime ? "pdfStale" : "ready";
  return { status, pdfPath, time: pdf?.mtime, available: Boolean(pdf?.isFile && pdf.size) };
}

export function useNearViewport() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "260px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, near };
}

// Ignore isolated page numbers in the footer. The complete page remains available.
export function contentBounds(pixels: Uint8ClampedArray, width: number, height: number) {
  let left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y++) {
    let start = width, end = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3] && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 234) {
        start = Math.min(start, x);
        end = x;
      }
    }
    if (start > end || (y > height * .8 && start > width * .46 && end < width * .54)) continue;
    left = Math.min(left, start);
    right = Math.max(right, end);
    top = Math.min(top, y);
    bottom = y;
  }
  if (top > bottom) return;
  const padding = Math.ceil(width * .035);
  // Avoid magnifying a single symbol to the width of the whole reader.
  const extra = Math.max(padding, (width * .53 - (right - left)) / 2);
  const x = Math.max(0, left - extra);
  const y = Math.max(0, top - padding);
  return { x, y, w: Math.min(width, right + extra + 1) - x, h: Math.min(height, bottom + padding + 1) - y };
}

function PageImage({ doc, page, card }: { doc: PdfiumOpenDocumentResponse; page: number; card: boolean }) {
  const { t } = useTranslation();
  const size = doc.pageSizes[page];
  const { ref, near } = useNearViewport();
  const [bounds, setBounds] = useState<ReturnType<typeof contentBounds>>();
  const [full, setFull] = useState(false);
  const width = 300;
  const height = Math.min(1200, Math.ceil(width * size.height / size.width));
  const crop = !full && bounds;
  return <div ref={ref}>
    <div className={styles.image} style={{ aspectRatio: crop
      ? `${crop.w}/${crop.h * size.height * width / (height * size.width)}` : `${size.width}/${size.height}` }}
      onLoadCapture={e => {
        if (bounds || !(e.target instanceof HTMLImageElement)) return;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        try {
          ctx.drawImage(e.target, 0, 0, width, height);
          setBounds(contentBounds(ctx.getImageData(0, 0, width, height).data, width, height));
        } catch { /* Asset protocols without canvas access show the full page. */ }
      }}>
    <div style={crop ? { width: `${100 * width / crop.w}%`, transform: `translate(${-100 * crop.x / width}%, ${-100 * crop.y / height}%)` } : undefined}>
    {near && <PdfiumThumbnailPreview docId={doc.docId} pageNumber={page + 1} pageSize={size}
      thumbnailWidth={Math.min(card ? 640 : 1500, 2400 * size.width / size.height)}
      isActive={false} rotation={0} />}
    </div>
    </div>
    {bounds && (() => {
      const label = `${t(full ? "database.basket.trim" : "database.basket.fullPage")} · ${page + 1}`;
      return <Tooltip label={label}>
        <ActionIcon size="xs" variant="subtle" aria-label={label} onClick={() => setFull(!full)}>
          {full ? <IconCrop size={13} /> : <IconMaximize size={13} />}
        </ActionIcon>
      </Tooltip>;
    })()}
  </div>;
}

function Pages({ path, card }: { path: string; card: boolean }) {
  const [doc, setDoc] = useState<PdfiumOpenDocumentResponse>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let id: string | undefined;
    void invoke<PdfiumOpenDocumentResponse>("pdfium_open_document_cmd", { path }).then(result => {
      if (!active) return releaseDocument(result.docId);
      id = result.docId;
      setDoc(result);
    }).catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; if (id) releaseDocument(id); };
  }, [path]);
  if (error) return <Text c="var(--app-danger)" size="sm" role="alert">{error}</Text>;
  if (!doc) return <div className={styles.placeholder}/>;
  return <>{doc.pageSizes.slice(0, card ? 1 : undefined).map((_, page) =>
    <PageImage key={page} doc={doc} page={page} card={card}/>)}</>;
}

export function compileError(cause: unknown) {
  const lines = String(cause).split("\n").map(line => line.trim()).filter(Boolean);
  const start = Math.max(0, lines.findIndex(line => line.startsWith("!")));
  return lines.slice(start, start + 3).join(" ").slice(0, 400);
}

export async function buildPreview(item: InsertBasketItem, mismatch: string) {
  const db = useDatabaseStore.getState();
  // A solution linked to an existing file has a separate solution and resource ID.
  const id = "sourcePath" in item
    ? await invoke<string | null>("find_latex_resource_id_cmd", { path: item.path })
    : item.id;
  if (!id) throw Error(mismatch);
  const resource = await db.getResourceById(id);
  if (resource?.path !== item.path) throw Error(mismatch);
  await db.compileResource(id, undefined, false);
}

// Keep only small view bookmarks; the native document is released on unmount.
const memories = new Map<string, PdfViewMemory>();
export function ExercisePreview({ item, mode, comparison }: {
  item: InsertBasketItem;
  mode: "pdf" | "code" | "cards" | "reading";
  comparison?: { self: PdfViewLink; peer: PdfViewLink };
}) {
  const { t } = useTranslation();
  const dirty = useTabsStore(s => s.tabs.some(tab => tab.id === item.path && tab.isDirty));
  const [info, setInfo] = useState<Awaited<ReturnType<typeof inspectPdf>>>();
  const [revision, setRevision] = useState(0);
  const [allowOld, setAllowOld] = useState(false);
  const [error, setError] = useState("");
  const [building, setBuilding] = useState(false);
  const memory = useMemo(() => {
    const value = memories.get(item.path) ?? { zoom: "fit-width" as const };
    memories.delete(item.path);
    memories.set(item.path, value);
    if (memories.size > 200) memories.delete(memories.keys().next().value!);
    return value;
  }, [item.path]);
  const isTex = /\.tex$/i.test(item.path);
  const showCode = mode === "code" || !isTex;
  useEffect(() => {
    if (showCode) return;
    let active = true;
    setInfo(undefined);
    setAllowOld(false);
    void inspectPdf(item.path).then(result => { if (active) setInfo(result); });
    return () => { active = false; };
  }, [item.path, revision, showCode, dirty]);

  const build = async () => {
    setBuilding(true);
    setError("");
    try {
      if (!await ask(t("database.basket.trust", { files: item.path }), { kind: "warning" })) return;
      await buildPreview(item, t("database.basket.sourceChanged"));
      setRevision(n => n + 1);
    } catch (cause) { setError(compileError(cause)); }
    finally { setBuilding(false); }
  };
  const warning = dirty && <Text role="status" size="sm">{t("database.basket.unsaved")}</Text>;
  if (/\.pdf$/i.test(item.path)) return <div className={styles.viewport}>
    <PdfViewerContainer pdfPath={item.path} pdfUrl={localPdfUrl(item.path, 0)}
      documentKey={`basket:${item.path}`} viewMemory={memory} comparison={comparison}/>
  </div>;
  if (showCode) return <>{warning}<CodePreview key={item.path} items={[item]}/></>;
  if (!info || info.pdfPath !== item.path.replace(/\.tex$/i, ".pdf")) return <LoadingState message={t("common.loading")} />;
  const ready = info.status === "ready";
  return <>
    {warning}
    {(!ready || mode === "pdf") && <Group gap="xs" p="xs" justify="space-between">
      <Text size="xs" role="status" fw={ready ? 400 : 600} c={ready ? undefined : "orange.8"} style={{ flex: "1 1 130px" }}>
        {ready ? t("database.basket.pdfBuiltAt", { date: info.time?.toLocaleString() })
          : t(`database.basket.${info.status}`)}
      </Text>
      {!ready && info.available && !allowOld && (() => {
        const label = t("database.basket.showOld");
        return <Tooltip label={label}>
          <ActionIcon size="sm" variant="default" aria-label={label} onClick={() => setAllowOld(true)}>
            <IconHistory size={14} />
          </ActionIcon>
        </Tooltip>;
      })()}
      {info.status !== "sourceMissing" && (() => {
        const label = t(ready ? "database.basket.rebuild" : "database.basket.compile");
        return <Tooltip label={label}>
          <ActionIcon size="sm" variant="light" loading={building} aria-label={label} onClick={build}>
            {ready ? <IconRefresh size={14} /> : <IconFileTypePdf size={14} />}
          </ActionIcon>
        </Tooltip>;
      })()}
    </Group>}
    {error && <Text size="sm" c="var(--app-danger)" role="alert">{t("database.basket.buildFailed")} {error}</Text>}
    {(ready || allowOld) && (mode === "pdf" ?
      <div className={styles.viewport}>
        <PdfViewerContainer pdfPath={info.pdfPath} pdfUrl={localPdfUrl(info.pdfPath, revision)}
          documentKey={`basket:${item.path}`} viewMemory={memory} comparison={comparison}/>
      </div> : <Pages key={info.pdfPath} path={info.pdfPath} card={mode === "cards"}/>)}
  </>;
}
