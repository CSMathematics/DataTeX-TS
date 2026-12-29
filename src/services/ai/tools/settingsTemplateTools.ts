import { templates } from "../../templateService";
import { useSettingsStore } from "../../../stores/settingsStore";
import type { AITool } from "../toolTypes";
import {
  failResult,
  okResult,
  requestApproval,
  truncateText,
} from "../toolUtils";

const SECTION_ACTIONS: Record<string, string> = {
  editor: "updateEditorSetting",
  editorBehavior: "updateEditorBehaviorSetting",
  pdfViewer: "updatePdfViewerSetting",
  compilation: "updateCompilationSetting",
  texEngine: "updateTexEngineSetting",
  database: "updateDatabaseSetting",
  accessibility: "updateAccessibilitySetting",
  general: "updateGeneralSetting",
};

export const settingsTemplateTools: AITool[] = [
  {
    name: "list_document_templates",
    description:
      "List built-in LaTeX document templates (id, name, description, category).",
    parameters: { type: "object", properties: {} },
    risk: "read",
    execute: async () => {
      const list = templates.map((template) => ({
        id: template.id,
        name: template.name.en,
        nameEl: template.name.el,
        description: template.description.en,
        descriptionEl: template.description.el,
        category: template.category,
        languages: ["el", "en"],
      }));
      return okResult(`${list.length} document template(s) available.`, list);
    },
  },
  {
    name: "get_document_template",
    description: "Get the full LaTeX source of a built-in document template by id.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Template id from list_document_templates" },
      },
      required: ["id"],
    },
    risk: "read",
    execute: async (args) => {
      const id = String(args?.id ?? "").trim().toLowerCase();
      const template = templates.find(
        (candidate) =>
          candidate.id.toLowerCase() === id ||
          candidate.name.el.toLowerCase() === id ||
          candidate.name.en.toLowerCase() === id,
      );
      if (!template) return failResult(`Template '${args?.id}' not found.`);
      return okResult(`Template '${template.name.en}' loaded.`, {
        id: template.id,
        name: template.name.en,
        nameEl: template.name.el,
        description: template.description.en,
        descriptionEl: template.description.el,
        category: template.category,
        language: "en",
        content: truncateText(template.content.en, 30000),
        contentEl: truncateText(template.content.el, 30000),
      });
    },
  },
  {
    name: "get_app_settings",
    description: "Read current application settings (editor, compilation, theme, accessibility, etc.).",
    parameters: { type: "object", properties: {} },
    risk: "read",
    execute: async () => {
      return okResult("Application settings loaded.", useSettingsStore.getState().settings);
    },
  },
  {
    name: "update_app_setting",
    description:
      "Update one application setting (editor/pdf/compilation/texEngine/database/accessibility/general section key, or colorMode/lightThemeId/darkThemeId/uiTheme). Requires user approval. Use get_app_settings to see keys and current values.",
    parameters: {
      type: "object",
      properties: {
        section: {
          type: "string",
          description:
            "editor, editorBehavior, pdfViewer, compilation, texEngine, database, accessibility, general, colorMode, lightThemeId, darkThemeId, or uiTheme (legacy)",
        },
        key: { type: "string", description: "Setting key (not needed for colorMode/lightThemeId/darkThemeId/uiTheme)" },
        value: {
          description: "New value (string, number, boolean, or JSON value)",
        },
      },
      required: ["section", "value"],
    },
    risk: "mutate",
    execute: async (args) => {
      const section = String(args?.section ?? "").trim();
      const state = useSettingsStore.getState();
      const settings = state.settings as Record<string, any>;
      
      // Handle color mode and theme ID settings
      if (section === "colorMode") {
        if (typeof args?.value !== "string" || !["system", "light", "dark"].includes(args.value)) {
          return failResult("colorMode must be 'system', 'light', or 'dark'.");
        }
        const approved = await requestApproval({
          tool: "update_app_setting",
          title: "Approve color mode change",
          summary: `Change color mode to '${args.value}'.`,
          details: [
            { label: "Previous", value: String(settings.colorMode ?? "system") },
            { label: "New", value: args.value },
          ],
        });
        if (!approved) return failResult("User rejected the setting change.", undefined, true);
        state.setColorMode(args.value as "system" | "light" | "dark");
        return okResult(`Updated colorMode to '${args.value}'.`, { section, value: args.value });
      }
      
      if (section === "lightThemeId") {
        if (typeof args?.value !== "string") {
          return failResult("lightThemeId value must be a string.");
        }
        const approved = await requestApproval({
          tool: "update_app_setting",
          title: "Approve light theme change",
          summary: `Change light theme to '${args.value}'.`,
          details: [
            { label: "Previous", value: String(settings.lightThemeId ?? "") },
            { label: "New", value: args.value },
          ],
        });
        if (!approved) return failResult("User rejected the setting change.", undefined, true);
        state.setLightThemeId(args.value);
        return okResult(`Updated lightThemeId to '${args.value}'.`, { section, value: args.value });
      }
      
      if (section === "darkThemeId") {
        if (typeof args?.value !== "string") {
          return failResult("darkThemeId value must be a string.");
        }
        const approved = await requestApproval({
          tool: "update_app_setting",
          title: "Approve dark theme change",
          summary: `Change dark theme to '${args.value}'.`,
          details: [
            { label: "Previous", value: String(settings.darkThemeId ?? "") },
            { label: "New", value: args.value },
          ],
        });
        if (!approved) return failResult("User rejected the setting change.", undefined, true);
        state.setDarkThemeId(args.value);
        return okResult(`Updated darkThemeId to '${args.value}'.`, { section, value: args.value });
      }

      // Legacy uiTheme support
      if (section === "uiTheme") {
        if (typeof args?.value !== "string") {
          return failResult("uiTheme value must be a string.");
        }
        const approved = await requestApproval({
          tool: "update_app_setting",
          title: "Approve UI theme change",
          summary: `Change UI theme to '${args.value}'.`,
          details: [
            { label: "Previous", value: String(settings.uiTheme ?? "") },
            { label: "New", value: args.value },
          ],
        });
        if (!approved) return failResult("User rejected the setting change.", undefined, true);
        state.setUiTheme(args.value);
        return okResult(`Updated uiTheme to '${args.value}'.`, { section, value: args.value });
      }
      
      const actionName = SECTION_ACTIONS[section];
      if (!actionName) return failResult(`Unknown settings section '${section}'.`);
      const key = String(args?.key ?? "").trim();
      if (!key) return failResult("Missing setting key.");
      const sectionSettings = settings[section];
      if (!sectionSettings || typeof sectionSettings !== "object" || !(key in sectionSettings)) {
        return failResult(
          `Unknown setting key '${key}' in section '${section}'.`,
        );
      }
      const previous = sectionSettings[key];
      if (
        typeof args?.value === "object" &&
        args.value !== null &&
        !Array.isArray(args.value)
      ) {
        return failResult("Setting value must be a primitive or array.");
      }
      if (typeof previous === "number" && typeof args?.value !== "number") {
        return failResult(`Setting '${section}.${key}' expects a number.`);
      }
      if (typeof previous === "boolean" && typeof args?.value !== "boolean") {
        return failResult(`Setting '${section}.${key}' expects a boolean.`);
      }
      const approved = await requestApproval({
        tool: "update_app_setting",
        title: "Approve setting change",
        summary: `Update ${section}.${key}.`,
        details: [
          { label: "Section", value: section },
          { label: "Key", value: key },
          { label: "Previous", value: JSON.stringify(previous) },
          { label: "New", value: JSON.stringify(args?.value) },
        ],
      });
      if (!approved) return failResult("User rejected the setting change.", undefined, true);
      (state as any)[actionName](key, args.value);
      return okResult(`Updated ${section}.${key}.`, {
        section,
        key,
        value: args.value,
      });
    },
  },
];
