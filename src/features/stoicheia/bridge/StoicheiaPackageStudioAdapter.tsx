import {
  type ReactNode,
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import App from "../App";
import type { AppLanguage } from "../i18n";
import {
  useEditorStore,
  type LatexCompiler,
  type LatexEnginePaths,
} from "../store";
import type { AppTheme } from "../theme";
import "../styles/stoicheia.embedded.css";
import "./stoicheia-adapter.css";
import {
  bindHostDocumentSession,
  createHostDocumentApplyLifecycle,
  createHostDocumentApplyPayload,
  createHostSvgExportLifecycle,
  createHostSvgExportPayload,
  hostDocumentIdentity,
  suspendHostDocument,
  type StoicheiaApplyPayload,
  type StoicheiaApplyLifecycle,
  type StoicheiaHostDocument,
  type StoicheiaSvgExportLifecycle,
  type StoicheiaSvgExportPayload,
} from "./documentBridge";
import { StoicheiaErrorBoundary } from "./StoicheiaErrorBoundary";
import { registerScopedPortalTarget } from "./scopedPortal";
import { installScopedPortalFocusManagement } from "./scopedPortalFocus";
import { registerAppCommands } from "../../../services/appCommandRegistry";
import type { SemanticTokens } from "../../../themes/theme-types";
import { stoicheiaHostPalette } from "./hostPalette";
import { StoicheiaPaletteContext } from "./paletteContext";

export interface StoicheiaPackageStudioAdapterProps {
  theme: AppTheme;
  palette?: SemanticTokens;
  language: AppLanguage;
  latexCompiler: LatexCompiler;
  latexEnginePaths: LatexEnginePaths;
  dvisvgmPath?: string;
  hostDocument?: StoicheiaHostDocument | null;
  onBack: () => void;
  onPreviewChange?: (
    payload: Readonly<StoicheiaApplyPayload>,
    lifecycle: Readonly<StoicheiaApplyLifecycle>,
  ) => void;
  onRequestSave?: (
    payload: Readonly<StoicheiaApplyPayload>,
    lifecycle: Readonly<StoicheiaApplyLifecycle>,
  ) => void;
  onRequestSaveAs?: (
    payload: Readonly<StoicheiaApplyPayload>,
    lifecycle: Readonly<StoicheiaApplyLifecycle>,
  ) => void;
  onRequestExportSvg?: (
    payload: Readonly<StoicheiaSvgExportPayload>,
    lifecycle: Readonly<StoicheiaSvgExportLifecycle>,
  ) => void;
  onRequestApply?: (
    payload: Readonly<StoicheiaApplyPayload>,
    lifecycle: Readonly<StoicheiaApplyLifecycle>,
  ) => void;
  onRegisterHostSaveRequest?: (
    requestSave: (() => void) | null,
  ) => void;
  onRegisterHostSaveAsRequest?: (
    requestSaveAs: (() => void) | null,
  ) => void;
  onOpenHostSettings?: () => void;
}

function HostDocumentSessionBoundary({
  document,
  children,
}: {
  document: StoicheiaHostDocument | null;
  children: ReactNode;
}) {
  const identity = hostDocumentIdentity(document);
  const [readyIdentity, setReadyIdentity] = useState<string | null>(null);

  useLayoutEffect(() => {
    bindHostDocumentSession(document);
    setReadyIdentity(identity);
    return () => suspendHostDocument(document);
  }, [document?.path, document?.source, identity]);

  if (readyIdentity !== identity) {
    return (
      <div
        data-stoicheia-session-loading
        className="theme-app flex h-full w-full items-center justify-center"
        aria-busy="true"
      />
    );
  }

  return children;
}

export function StoicheiaPackageStudioAdapter(
  props: StoicheiaPackageStudioAdapterProps,
) {
  const portalHostRef = useRef<HTMLDivElement | null>(null);
  const hasActiveHostDocument =
    hostDocumentIdentity(props.hostDocument ?? null) !==
    "__datatex_no_active_document__";
  const targetKind = props.hostDocument?.target?.kind ?? "fullDocument";
  const onPreviewChange = props.onPreviewChange;
  useEffect(() => {
    if (!onPreviewChange || !props.hostDocument) return;
    const publish = (source: string) => {
      const payload = createHostDocumentApplyPayload(source);
      if (payload && payload.sessionId === props.hostDocument?.sessionId) {
        onPreviewChange(payload, createHostDocumentApplyLifecycle(payload));
      }
    };
    publish(useEditorStore.getState().source);
    return useEditorStore.subscribe((state, previous) => {
      if (state.source !== previous.source) publish(state.source);
    });
  }, [onPreviewChange, props.hostDocument?.sessionId]);
  const applyActionLabel =
    targetKind === "newDrawing"
      ? "Insert into document"
      : targetKind === "tikzpicture"
        ? "Update drawing"
        : "Apply document changes";

  const requestHostDocumentAction = (
    callback:
      | StoicheiaPackageStudioAdapterProps["onRequestApply"]
      | StoicheiaPackageStudioAdapterProps["onRequestSave"]
      | StoicheiaPackageStudioAdapterProps["onRequestSaveAs"],
    nextSource: string,
  ) => {
    const payload = createHostDocumentApplyPayload(nextSource);
    if (!payload) return;
    callback?.(
      payload,
      createHostDocumentApplyLifecycle(payload),
    );
  };
  const requestHostApply = (nextSource: string) =>
    requestHostDocumentAction(props.onRequestApply, nextSource);
  const requestHostSave = (nextSource: string) =>
    requestHostDocumentAction(props.onRequestSave, nextSource);
  const requestHostSaveAs = (nextSource: string) =>
    requestHostDocumentAction(props.onRequestSaveAs, nextSource);
  const requestHostExportSvg = (
    svgSource: string,
    suggestedFileName: string,
  ) => {
    const payload = createHostSvgExportPayload(
      svgSource,
      suggestedFileName,
    );
    if (!payload) return;
    props.onRequestExportSvg?.(
      payload,
      createHostSvgExportLifecycle(payload),
    );
  };

  useEffect(() => {
    if (!props.onRegisterHostSaveRequest) return;
    if (!props.onRequestSave || !hasActiveHostDocument) {
      props.onRegisterHostSaveRequest(null);
      return;
    }
    const requestSave = () =>
      requestHostSave(useEditorStore.getState().source);
    props.onRegisterHostSaveRequest(requestSave);
    return () => props.onRegisterHostSaveRequest?.(null);
  }, [
    hasActiveHostDocument,
    props.onRegisterHostSaveRequest,
    props.onRequestSave,
  ]);

  useEffect(() => {
    if (!props.onRegisterHostSaveAsRequest) return;
    if (!props.onRequestSaveAs || !hasActiveHostDocument) {
      props.onRegisterHostSaveAsRequest(null);
      return;
    }
    const requestSaveAs = () =>
      requestHostSaveAs(useEditorStore.getState().source);
    props.onRegisterHostSaveAsRequest(requestSaveAs);
    return () => props.onRegisterHostSaveAsRequest?.(null);
  }, [
    hasActiveHostDocument,
    props.onRegisterHostSaveAsRequest,
    props.onRequestSaveAs,
  ]);

  useLayoutEffect(() => {
    const host = document.createElement("div");
    host.className = "stoicheia-scope stoicheia-portal-root theme-app";
    host.dataset.theme = props.theme;
    host.lang = props.language;
    host.dir = props.language === "ar" ? "rtl" : "ltr";
    Object.assign(host.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2000",
      pointerEvents: "none",
      background: "transparent",
    });
    document.body.appendChild(host);
    portalHostRef.current = host;

    const unregister = registerScopedPortalTarget(host);
    const removeFocusManagement = installScopedPortalFocusManagement(host);
    return () => {
      removeFocusManagement();
      unregister();
      portalHostRef.current = null;
      host.remove();
    };
  }, []);

  useLayoutEffect(() => {
    const host = portalHostRef.current;
    if (!host) return;
    host.dataset.theme = props.theme;
    host.lang = props.language;
    host.dir = props.language === "ar" ? "rtl" : "ltr";
    const palette = props.palette ? stoicheiaHostPalette(props.palette) : {};
    for (const [name, value] of Object.entries(palette)) host.style.setProperty(name, value);
    return () => {
      for (const name of Object.keys(palette)) host.style.removeProperty(name);
    };
  }, [props.language, props.theme, props.palette]);

  useEffect(() => {
    const snapshot = () => {
      const state = useEditorStore.getState();
      return {
        activeTool: state.activeTool,
        zoomLevel: state.zoomLevel,
        snapToGrid: state.snapToGrid,
        previewMode: state.previewMode,
        theme: state.theme,
        language: state.settings.language,
        showGrid: state.showGrid,
        showAxes: state.showAxes,
        showMeasurements: state.showMeasurements,
        showHandles: state.showHandles,
        showEditorMinimap: state.showEditorMinimap,
        selectedNode: state.selectedNode,
        selectedPoints: state.selectedPoints,
        parsedNodeCount: state.parsedNodes.length,
        sourceLength: state.source.length,
        sourcePreview: state.source.slice(0, 2000),
        isCompiling: state.isCompiling,
        hasError: Boolean(state.errorLog),
        canUndo: state.sourceHistory.length > 0,
        canRedo: state.sourceRedoStack.length > 0,
        targetKind,
        hasActiveHostDocument,
      };
    };

    const unregister = registerAppCommands({
      "stoicheia:get-state": () => snapshot(),
      "stoicheia:get-source": () => {
        const source = useEditorStore.getState().source;
        return {
          source,
          sourceLength: source.length,
          documentFilename: useEditorStore.getState().documentFilename,
        };
      },
      "stoicheia:set-tool": (args: { tool?: string }) => {
        const tool = String(args?.tool ?? "").trim();
        if (!/^[a-z0-9_]+$/.test(tool)) {
          throw new Error("Invalid Stoicheia tool name.");
        }
        useEditorStore.getState().setActiveTool(tool as any);
        return snapshot();
      },
      "stoicheia:set-zoom": (args: { zoom?: number }) => {
        const zoom = Number(args?.zoom);
        if (!Number.isFinite(zoom) || zoom < 0.1 || zoom > 5) {
          throw new Error("zoom must be a number between 0.1 and 5.");
        }
        useEditorStore.getState().setZoomLevel(zoom);
        return snapshot();
      },
      "stoicheia:set-snap-to-grid": (args: { enabled?: boolean }) => {
        if (typeof args?.enabled !== "boolean") {
          throw new Error("enabled boolean is required.");
        }
        useEditorStore.getState().setSnapToGrid(args.enabled);
        return snapshot();
      },
      "stoicheia:set-preview-mode": (args: { mode?: string }) => {
        if (args?.mode !== "instant" && args?.mode !== "latex") {
          throw new Error("preview mode must be 'instant' or 'latex'.");
        }
        useEditorStore.getState().setPreviewMode(args.mode);
        return snapshot();
      },
      "stoicheia:set-setting": (args: { key?: string; value?: unknown }) => {
        const key = String(args?.key ?? "").trim();
        const value = args?.value;
        const state = useEditorStore.getState();
        const settings = state.settings as unknown as Record<string, unknown>;
        const directBooleanActions: Record<string, string> = {
          showGrid: "setShowGrid",
          showAxes: "setShowAxes",
          showMeasurements: "setShowMeasurements",
          showHandles: "setShowHandles",
          snapToGrid: "setSnapToGrid",
        };
        if (key === "previewMode") {
          if (value !== "instant" && value !== "latex") {
            throw new Error("previewMode must be 'instant' or 'latex'.");
          }
          state.setPreviewMode(value);
          return snapshot();
        }
        if (key === "theme") {
          if (value !== "light" && value !== "dark") {
            throw new Error("theme must be 'light' or 'dark'.");
          }
          state.setTheme(value);
          return snapshot();
        }
        if (key === "language") {
          if (typeof value !== "string") {
            throw new Error("language must be a string.");
          }
          state.updateSettings({ language: value as any });
          return snapshot();
        }
        if (directBooleanActions[key]) {
          if (typeof value !== "boolean") {
            throw new Error(`${key} expects a boolean.`);
          }
          (state as any)[directBooleanActions[key]](value);
          return snapshot();
        }
        if (!(key in settings)) {
          throw new Error(`Unknown Stoicheia setting '${key}'.`);
        }
        const previous = settings[key];
        if (typeof previous === "number") {
          const numeric = Number(value);
          if (!Number.isFinite(numeric)) {
            throw new Error(`${key} expects a number.`);
          }
          state.updateSettings({ [key]: numeric } as any);
        } else if (typeof previous === "boolean") {
          if (typeof value !== "boolean") {
            throw new Error(`${key} expects a boolean.`);
          }
          state.updateSettings({ [key]: value } as any);
        } else {
          state.updateSettings({ [key]: value } as any);
        }
        return snapshot();
      },
      "stoicheia:fit-view": () => {
        useEditorStore.getState().requestFitView();
        return snapshot();
      },
      "stoicheia:undo": () => {
        useEditorStore.getState().undoSource();
        return snapshot();
      },
      "stoicheia:redo": () => {
        useEditorStore.getState().redoSource();
        return snapshot();
      },
      "stoicheia:insert-command": (args: { command?: string }) => {
        const command = String(args?.command ?? "").trim();
        if (!command) throw new Error("command is required.");
        useEditorStore.getState().insertTikzCommand(command);
        return snapshot();
      },
      "stoicheia:set-source": (args: { source?: string }) => {
        if (typeof args?.source !== "string") {
          throw new Error("source string is required.");
        }
        useEditorStore.getState().setSource(args.source);
        return snapshot();
      },
      "stoicheia:apply": (args: { source?: string }) => {
        if (!props.onRequestApply || !hasActiveHostDocument) {
          throw new Error("Apply is not available for this Stoicheia session.");
        }
        const source =
          typeof args?.source === "string"
            ? args.source
            : useEditorStore.getState().source;
        requestHostApply(source);
        return { requested: true, sourceLength: source.length };
      },
      "stoicheia:save": () => {
        if (!props.onRequestSave || !hasActiveHostDocument) {
          throw new Error("Save is not available for this Stoicheia session.");
        }
        requestHostSave(useEditorStore.getState().source);
        return { requested: true };
      },
      "stoicheia:save-as": () => {
        if (!props.onRequestSaveAs || !hasActiveHostDocument) {
          throw new Error("Save As is not available for this Stoicheia session.");
        }
        requestHostSaveAs(useEditorStore.getState().source);
        return { requested: true };
      },
      "stoicheia:export-svg": () => {
        const state = useEditorStore.getState();
        if (!props.onRequestExportSvg || !hasActiveHostDocument) {
          throw new Error("SVG export is not available for this Stoicheia session.");
        }
        if (!state.svgOutput) {
          throw new Error("No SVG output is available yet.");
        }
        requestHostExportSvg(state.svgOutput, state.settings.exportSvgFilename);
        return { requested: true };
      },
    });
    return unregister;
  }, [
    hasActiveHostDocument,
    props.onRequestApply,
    props.onRequestSave,
    props.onRequestSaveAs,
    props.onRequestExportSvg,
    targetKind,
  ]);

  return (
    <div
      className="stoicheia-scope stoicheia-embed-root theme-app"
      data-theme={props.theme}
      lang={props.language}
      dir={props.language === "ar" ? "rtl" : "ltr"}
      style={{
        ...(props.palette ? stoicheiaHostPalette(props.palette) as CSSProperties : {}),
        display: "flex",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
      }}
    >
      <HostDocumentSessionBoundary document={props.hostDocument ?? null}>
        <StoicheiaErrorBoundary onBack={props.onBack}>
          <StoicheiaPaletteContext.Provider value={props.palette}>
          <App
            mode="embedded"
            theme={props.theme}
            language={props.language}
            latexCompiler={props.latexCompiler}
            latexEnginePaths={props.latexEnginePaths}
            dvisvgmPath={props.dvisvgmPath ?? ""}
            onBack={props.onBack}
            onRequestSave={
              props.onRequestSave && hasActiveHostDocument
                ? requestHostSave
                : undefined
            }
            onRequestSaveAs={
              props.onRequestSaveAs && hasActiveHostDocument
                ? requestHostSaveAs
                : undefined
            }
            onRequestExportSvg={
              props.onRequestExportSvg && hasActiveHostDocument
                ? requestHostExportSvg
                : undefined
            }
            onRequestApply={
              props.onRequestApply && hasActiveHostDocument
                ? requestHostApply
                : undefined
            }
            applyActionLabel={applyActionLabel}
            copySourceMode={
              targetKind === "fullDocument" ? "document" : "tikzpicture"
            }
            onOpenHostSettings={props.onOpenHostSettings}
          />
          </StoicheiaPaletteContext.Provider>
        </StoicheiaErrorBoundary>
      </HostDocumentSessionBoundary>
    </div>
  );
}

export default StoicheiaPackageStudioAdapter;
