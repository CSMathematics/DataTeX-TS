import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Box, Button, Loader } from "@mantine/core";
import type { editor } from "monaco-editor";
import { useTranslation } from "react-i18next";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { loadLocalMonaco } from "../../services/monacoLoader";
import { useSettingsStore } from "../../stores/settingsStore";
import type { StudioSession } from "./studioDocument";

const Code = lazy(async () => ({ default: (await loadLocalMonaco()).reactMonaco.Editor }));
const Diff = lazy(async () => ({ default: (await loadLocalMonaco()).reactMonaco.DiffEditor }));

export function StudioSource({ original, live, mode, selection, onSelect, lineOffset = 0 }: {
  original: string;
  live: string;
  mode: StudioSession["mode"];
  selection?: [number, number];
  onSelect?: (start: number, end: number) => void;
  lineOffset?: number;
}) {
  const { t } = useTranslation();
  const theme = useSettingsStore(s => s.settings.editor.theme);
  const fontSize = useSettingsStore(s => s.settings.editor.fontSize);
  const [instance, setInstance] = useState<editor.IStandaloneCodeEditor>();
  const container = useRef<HTMLDivElement>(null);
  const mounted = useRef<editor.IStandaloneCodeEditor | editor.IStandaloneDiffEditor | null>(null);
  const layout = () => {
    const node = container.current;
    if (node?.clientWidth && node.clientHeight) {
      mounted.current?.layout({ width: node.clientWidth, height: node.clientHeight });
    }
  };
  useEffect(layout, [live, original, mode]);
  const highlights = useRef<editor.IEditorDecorationsCollection | null>(null);
  const content = mode === "Original" ? original : live;
  const options = {
    readOnly: true, automaticLayout: true, minimap: { enabled: false },
    scrollBeyondLastLine: false, fontSize, wordWrap: "on" as const,
    lineNumbers: (n: number) => String(n + lineOffset), glyphMargin: false,
  };
  const start = selection?.[0], end = selection?.[1];
  useEffect(() => {
    const model = instance?.getModel();
    if (!instance || !model || mode === "Diff") return;
    const decorations: editor.IModelDeltaDecoration[] = [];
    let reveal = 0;
    if (mode === "Live" && original !== live) {
      const old = new Set(original.split(/\r?\n/));
      model.getLinesContent().forEach((line, i) => {
        if (old.has(line)) return;
        reveal ||= i + 1;
        decorations.push({
          range: { startLineNumber: i + 1, startColumn: 1, endLineNumber: i + 1, endColumn: 1 },
          options: { isWholeLine: true, className: "studio-added", linesDecorationsClassName: "studio-added-mark" },
        });
      });
    }
    if (start !== undefined && end !== undefined) {
      const from = model.getPositionAt(start), to = model.getPositionAt(end);
      reveal = from.lineNumber;
      instance.setSelection({
        startLineNumber: from.lineNumber, startColumn: from.column,
        endLineNumber: to.lineNumber, endColumn: to.column,
      });
      decorations.push({
        range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column },
        options: { beforeContentClassName: "studio-caret", inlineClassName: "studio-selection", showIfCollapsed: true },
      });
    }
    highlights.current?.set(decorations);
    if (reveal) instance.revealLineInCenterIfOutsideViewport(reveal);
  }, [instance, mode, original, live, start, end]);
  return <>
    <Box style={{ flex: 1, minHeight: 0, minWidth: 0, position: "relative" }}>
      <div ref={container} style={{ position: "absolute", inset: 0 }}>
      <Suspense fallback={<Loader size="sm" />}>
        {mode === "Diff" ? (
          <Diff language="my-latex" original={original} modified={live} theme={theme}
            beforeMount={configureLatexMonaco}
            onMount={editor => { mounted.current = editor; layout(); }}
            options={{ ...options, renderSideBySide: false, originalEditable: false }} />
        ) : (
          <Code language="my-latex" value={content} theme={theme} options={options}
            beforeMount={configureLatexMonaco}
            onMount={editor => {
              mounted.current = editor;
              layout();
              highlights.current = editor.createDecorationsCollection();
              setInstance(editor);
            }} />
        )}
      </Suspense>
      </div>
    </Box>
    {onSelect && mode !== "Diff" && (
      <Button size="compact-xs" variant="subtle" disabled={!instance} onClick={() => {
        const range = instance?.getSelection(), model = instance?.getModel();
        if (!range || !model) return;
        const map = (offset: number) => {
          if (mode === "Original" || start === undefined || end === undefined) return offset;
          const delta = live.length - original.length;
          if (offset <= start) return offset;
          if (offset < end) return start;
          return offset - delta;
        };
        onSelect(map(model.getOffsetAt(range.getStartPosition())), map(model.getOffsetAt(range.getEndPosition())));
      }}>
        {t("packageStudio.live.anchor", { defaultValue: "Use cursor or selection here" })}
      </Button>
    )}
  </>;
}
