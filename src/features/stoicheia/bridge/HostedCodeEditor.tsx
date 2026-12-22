import Editor, { type Monaco } from "@monaco-editor/react";
import { useContext, useEffect, useRef, type ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "../../../stores/settingsStore";
import { STOICHEIA_LANGUAGE_ID, registerStoicheiaLanguage } from "../editor/stoicheiaLanguage";
import { defineStoicheiaHostTheme, STOICHEIA_HOST_THEME_ID } from "../editor/hostEditorTheme";
import { useEditorStore } from "../store";
import { StoicheiaPaletteContext } from "./paletteContext";
import type { SemanticTokens } from "../../../themes/theme-types";

function PaletteEditor({ palette }: { palette: SemanticTokens }) {
  const monacoRef = useRef<Monaco | null>(null);
  const { source, setSource, theme, showEditorMinimap, editorFontSize, editorWordWrap, editorLineNumbers } =
    useEditorStore(useShallow(state => ({
      source: state.source,
      setSource: state.setSource,
      theme: state.theme,
      showEditorMinimap: state.showEditorMinimap,
      editorFontSize: state.settings.editorFontSize,
      editorWordWrap: state.settings.editorWordWrap,
      editorLineNumbers: state.settings.editorLineNumbers,
    })));

  useEffect(() => {
    if (!monacoRef.current) return;
    defineStoicheiaHostTheme(monacoRef.current, palette, theme);
    monacoRef.current.editor.setTheme(STOICHEIA_HOST_THEME_ID);
  }, [palette, theme]);

  useEffect(() => () => {
    monacoRef.current?.editor.setTheme(useSettingsStore.getState().settings.editor.theme);
  }, []);

  return (
    <div className="theme-editor w-full h-full">
      <Editor
        height="100%"
        beforeMount={(monaco) => {
          monacoRef.current = monaco;
          registerStoicheiaLanguage(monaco);
          defineStoicheiaHostTheme(monaco, palette, theme);
        }}
        defaultLanguage={STOICHEIA_LANGUAGE_ID}
        theme={STOICHEIA_HOST_THEME_ID}
        value={source}
        onChange={(value) => setSource(value || "")}
        options={{
          minimap: { enabled: showEditorMinimap },
          fontSize: editorFontSize,
          lineHeight: Math.round(editorFontSize * 1.62),
          fontLigatures: true,
          wordWrap: editorWordWrap ? "on" : "off",
          lineNumbers: editorLineNumbers ? "on" : "off",
          smoothScrolling: true,
          cursorBlinking: "smooth",
          cursorSmoothCaretAnimation: "on",
          padding: { top: 14, bottom: 14 },
          renderLineHighlight: "line",
          scrollBeyondLastLine: false,
          overviewRulerBorder: false,
          folding: true,
          tabSize: 2,
          automaticLayout: true,
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
        }}
      />
    </div>
  );
}

export function HostedCodeEditor({ fallback: CodeEditor }: { fallback: ComponentType }) {
  const palette = useContext(StoicheiaPaletteContext);
  return palette ? <PaletteEditor palette={palette} /> : <CodeEditor />;
}
