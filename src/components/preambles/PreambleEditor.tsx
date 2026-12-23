import { Alert, Box, Button, Center, Loader, Stack, Text } from "@mantine/core";
import Editor from "@monaco-editor/react";
import { useTranslation } from "react-i18next";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { useSettingsStore } from "../../stores/settingsStore";
import { useLayoutEffect, useRef, useState } from "react";
import type { editor as Monaco } from "monaco-editor";

const views = new Map<string, Monaco.ICodeEditorViewState>();

export function PreambleEditor({ entryId, name, content, readOnly, loading, readError, onRetry, onChange }: {
  entryId?: string;
  name: string;
  content: string;
  readOnly: boolean;
  loading: boolean;
  readError?: string;
  onRetry: () => void;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useSettingsStore((state) => state.settings.editor.theme);
  const fontSize = useSettingsStore((state) => state.settings.editor.fontSize);
  const [position, setPosition] = useState("1:1");
  const instance = useRef<Monaco.IStandaloneCodeEditor | null>(null);
  useLayoutEffect(() => () => {
    const state = instance.current?.saveViewState();
    instance.current = null;
    if (!entryId || !state) return;
    views.delete(entryId);
    views.set(entryId, state);
    if (views.size > 30) views.delete(views.keys().next().value!);
  }, [entryId, loading, readError]);

  if (loading) {
    return (
      <Center style={{ flex: 1 }}>
        <Stack align="center" gap="xs" role="status">
          <Loader size="sm" />
          <Text size="sm">{t("preambles.loadingContent", { defaultValue: "Loading preamble…" })}</Text>
        </Stack>
      </Center>
    );
  }
  if (readError) {
    return (
      <Box p="md" style={{ flex: 1, overflow: "auto" }}>
        <Stack align="flex-start" gap="sm">
          <Alert color="var(--app-danger)" role="alert" title={t("preambles.readError", { defaultValue: "Could not read the preamble" })}>
            {readError}
          </Alert>
          <Button variant="light" onClick={onRetry}>{t("preambles.retry", { defaultValue: "Retry" })}</Button>
        </Stack>
      </Box>
    );
  }
  return (
    <Box style={{ flex: 1, minHeight: 0, position: "relative" }}>
      <Editor
        height="100%"
        defaultLanguage="my-latex"
        beforeMount={configureLatexMonaco}
        onMount={editor => {
          instance.current = editor;
          editor.onDidChangeCursorPosition(({ position }) => setPosition(`${position.lineNumber}:${position.column}`));
          if (!entryId) return;
          const previous = views.get(entryId);
          if (previous) editor.restoreViewState(previous);
          const cursor = editor.getPosition();
          if (cursor) setPosition(`${cursor.lineNumber}:${cursor.column}`);
        }}
        value={content}
        theme={theme}
        onChange={(value) => onChange(value ?? "")}
        options={{
          ariaLabel: t("preambles.editorLabel", { defaultValue: "LaTeX source of {{name}}", name }),
          readOnly,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          fontSize,
          automaticLayout: true,
        }}
      />
      <Text size="xs" ff="monospace" bg="var(--app-panel-bg)" px={6}
        style={{ position: "absolute", bottom: 12, right: 18, pointerEvents: "none" }}>{position}</Text>
    </Box>
  );
}
