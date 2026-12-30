import React, {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import { Box, Loader, Stack, Text } from "@mantine/core";
import type { editor, IDisposable } from "monaco-editor";
import { useTranslation } from "react-i18next";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { loadLocalMonaco } from "../../services/monacoLoader";
import { useSettingsStore } from "../../stores/settingsStore";

const LazyDiffEditor = lazy(async () => ({
  default: (await loadLocalMonaco()).reactMonaco.DiffEditor,
}));

export interface DiffLine {
  line_type: string;
  old_line_no: number | null;
  new_line_no: number | null;
  content: string;
}

export interface DiffStats {
  additions: number;
  deletions: number;
}

export interface StructuredDiff {
  file_path: string;
  old_content: string;
  new_content: string;
  lines: DiffLine[];
  stats: DiffStats;
}

export interface DiffViewerHandle {
  goToChange: (direction: "next" | "previous") => void;
}

interface DiffViewerProps {
  diff: StructuredDiff;
  layout: "unified" | "split";
  collapseUnchanged: boolean;
  wordWrap: boolean;
  onChangeCount?: (total: number, current: number) => void;
}

const EXTENSION_LANGUAGES: Record<string, string> = {
  tex: "my-latex",
  sty: "my-latex",
  cls: "my-latex",
  bib: "my-latex",
  dtx: "my-latex",
  ins: "my-latex",
  dtex: "my-latex",
  md: "markdown",
  json: "json",
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  css: "css",
  html: "html",
  xml: "xml",
  rs: "rust",
  py: "python",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  sh: "shell",
};

function detectDiffLanguage(filePath: string): string {
  const dotIndex = filePath.lastIndexOf(".");
  if (dotIndex === -1 || dotIndex === filePath.length - 1) return "plaintext";
  const ext = filePath.slice(dotIndex + 1).toLowerCase();
  return EXTENSION_LANGUAGES[ext] ?? "plaintext";
}

export const DiffViewer = React.memo(
  forwardRef<DiffViewerHandle, DiffViewerProps>(
    ({ diff, layout, collapseUnchanged, wordWrap, onChangeCount }, ref) => {
      const { t } = useTranslation();
      const editorTheme = useSettingsStore(
        (state) => state.settings.editor.theme,
      );
      const fontSize = useSettingsStore(
        (state) => state.settings.editor.fontSize,
      );

      const editorRef = useRef<editor.IStandaloneDiffEditor | null>(null);
      const listenerRef = useRef<IDisposable | null>(null);
      const totalRef = useRef(0);
      const currentRef = useRef(0);
      const onChangeCountRef = useRef(onChangeCount);
      onChangeCountRef.current = onChangeCount;

      const reportCounts = useCallback((total: number, current: number) => {
        totalRef.current = total;
        currentRef.current = current;
        onChangeCountRef.current?.(total, current);
      }, []);

      const syncDiffCount = useCallback(
        (instance: editor.IStandaloneDiffEditor) => {
          const total = instance.getLineChanges()?.length ?? 0;
          const nextCurrent =
            total === 0
              ? 0
              : currentRef.current >= 1 && currentRef.current <= total
                ? currentRef.current
                : 1;
          reportCounts(total, nextCurrent);
        },
        [reportCounts],
      );

      const handleMount = useCallback(
        (instance: editor.IStandaloneDiffEditor) => {
          editorRef.current = instance;
          listenerRef.current?.dispose();
          listenerRef.current = instance.onDidUpdateDiff(() => {
            syncDiffCount(instance);
          });
          syncDiffCount(instance);
        },
        [syncDiffCount],
      );

      useEffect(() => {
        return () => {
          listenerRef.current?.dispose();
          listenerRef.current = null;
          editorRef.current = null;
        };
      }, []);

      useImperativeHandle(
        ref,
        () => ({
          goToChange: (direction) => {
            const instance = editorRef.current;
            if (!instance) return;
            const total = instance.getLineChanges()?.length ?? 0;
            if (total === 0) {
              reportCounts(0, 0);
              return;
            }
            instance.goToDiff(direction);
            const next =
              direction === "next"
                ? currentRef.current >= total || currentRef.current < 1
                  ? 1
                  : currentRef.current + 1
                : currentRef.current <= 1
                  ? total
                  : currentRef.current - 1;
            reportCounts(total, next);
          },
        }),
        [reportCounts],
      );

      const language = useMemo(
        () => detectDiffLanguage(diff.file_path),
        [diff.file_path],
      );

      const options = useMemo<editor.IDiffEditorConstructionOptions>(
        () => ({
          readOnly: true,
          originalEditable: false,
          automaticLayout: true,
          renderSideBySide: layout === "split",
          useInlineViewWhenSpaceIsLimited: true,
          renderSideBySideInlineBreakpoint: 720,
          renderIndicators: true,
          ignoreTrimWhitespace: false,
          renderOverviewRuler: true,
          scrollBeyondLastLine: false,
          minimap: { enabled: false },
          glyphMargin: false,
          wordWrap: wordWrap ? "on" : "off",
          diffWordWrap: wordWrap ? "on" : "off",
          fontSize,
          hideUnchangedRegions: {
            enabled: collapseUnchanged,
            contextLineCount: 3,
            minimumLineCount: 5,
            revealLineCount: 20,
          },
        }),
        [layout, collapseUnchanged, wordWrap, fontSize],
      );

      return (
        <Box
          h="100%"
          w="100%"
          style={{ position: "relative", minHeight: 0, minWidth: 0 }}
          aria-label={t("git.diff.viewerAria", {
            defaultValue: "Git diff viewer",
          })}
        >
          <Suspense
            fallback={
              <Stack align="center" justify="center" h="100%" gap="xs">
                <Loader size="sm" />
                <Text size="xs" c="var(--app-text-muted)">
                  {t("git.diff.loading", { defaultValue: "Loading diff..." })}
                </Text>
              </Stack>
            }
          >
            <LazyDiffEditor
              height="100%"
              original={diff.old_content}
              modified={diff.new_content}
              language={language}
              theme={editorTheme}
              beforeMount={configureLatexMonaco}
              onMount={handleMount}
              options={options}
            />
          </Suspense>
        </Box>
      );
    },
  ),
);

DiffViewer.displayName = "DiffViewer";
