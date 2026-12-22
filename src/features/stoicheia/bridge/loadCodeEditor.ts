import { loadLocalMonaco } from "../../../services/monacoLoader";
import { createElement, type ComponentType } from "react";

let codeEditorPromise:
  | Promise<{
      default: ComponentType;
    }>
  | null = null;

export const loadStoicheiaCodeEditor = () => {
  codeEditorPromise ??= Promise.all([
    import("../components/Editor"),
    import("./HostedCodeEditor"),
    loadLocalMonaco(),
  ])
    .then(([original, module]) => ({
      default: () => createElement(module.HostedCodeEditor, { fallback: original.CodeEditor }),
    }))
    .catch((error) => {
      codeEditorPromise = null;
      throw error;
    });
  return codeEditorPromise;
};
