import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  applyTemplateFields,
  templates,
  templateCategories,
  templateLanguageFromUi,
  type Template,
  type TemplateCategory,
  type TemplateFieldValues,
  type TemplateLanguage,
} from "../../services/templateService";
import { loadLocalMonaco } from "../../services/monacoLoader";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { useSettingsStore } from "../../stores/settingsStore";
import { getTemplateIcon } from "./templateIcons";
import classes from "./TemplateLibraryModal.module.css";

const MonacoEditor = lazy(() =>
  loadLocalMonaco().then(({ reactMonaco }) => ({
    default: reactMonaco.default,
  })),
);

interface TemplateLibraryModalProps {
  opened: boolean;
  onClose: () => void;
  initialTemplateId?: string | null;
  onCreateTemplate: (
    template: Template,
    language: TemplateLanguage,
    values: TemplateFieldValues,
  ) => void;
}

type CategoryFilter = "all" | TemplateCategory;

const MODAL_BODY_STYLE: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  paddingTop: 0,
};

const MODAL_CONTENT_STYLE: CSSProperties = {
  width: "min(1440px, 94vw)",
  maxWidth: "none",
  height: "min(90vh, 900px)",
  display: "flex",
  flexDirection: "column",
};

const matchesSearch = (template: Template, query: string) => {
  if (!query) return true;
  const haystack = [
    template.id,
    template.name.el,
    template.name.en,
    template.description.el,
    template.description.en,
    ...template.tags,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
};

export const TemplateLibraryModal = ({
  opened,
  onClose,
  initialTemplateId,
  onCreateTemplate,
}: TemplateLibraryModalProps) => {
  const { t, i18n } = useTranslation();
  const editorTheme = useSettingsStore((state) => state.settings.editor.theme);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialTemplateId ?? templates[0]?.id ?? null,
  );
  const [previewLanguage, setPreviewLanguage] = useState<TemplateLanguage>(
    templateLanguageFromUi(i18n.language),
  );
  const [fieldValues, setFieldValues] = useState<TemplateFieldValues>({});
  const [detailView, setDetailView] = useState<"preview" | "code">("preview");
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());

  useEffect(() => {
    if (!opened) return;
    const initialExists =
      initialTemplateId && templates.some((template) => template.id === initialTemplateId);
    setSelectedId(
      initialExists ? initialTemplateId : (templates[0]?.id ?? null),
    );
    setPreviewLanguage(templateLanguageFromUi(i18n.language));
    setSearch("");
    setCategory("all");
    setDetailView("preview");
  }, [opened, initialTemplateId, i18n.language]);

  const filteredTemplates = useMemo(
    () =>
      templates.filter((template) => {
        if (category !== "all" && template.category !== category) return false;
        return matchesSearch(template, deferredSearch);
      }),
    [category, deferredSearch],
  );

  const selectedTemplate =
    filteredTemplates.find((template) => template.id === selectedId) ??
    filteredTemplates[0] ??
    null;

  const selectedPreview = selectedTemplate?.preview[previewLanguage];
  const selectedName = selectedTemplate?.name[previewLanguage] ?? "";
  const selectedDescription = selectedTemplate?.description[previewLanguage] ?? "";
  const generatedCode = useMemo(() => {
    if (!selectedTemplate) return "";
    return applyTemplateFields(
      selectedTemplate,
      previewLanguage,
      Object.fromEntries(
        selectedTemplate.fields.map((templateField) => [
          templateField.key,
          fieldValues[templateField.key] ??
            templateField.defaultValue[previewLanguage],
        ]),
      ),
    );
  }, [selectedTemplate, previewLanguage, fieldValues]);

  useEffect(() => {
    if (!opened || !selectedTemplate) {
      setFieldValues({});
      return;
    }
    setFieldValues(
      Object.fromEntries(
        selectedTemplate.fields.map((templateField) => [
          templateField.key,
          templateField.defaultValue[previewLanguage],
        ]),
      ),
    );
    // Reset the form only when the chosen template or preview language changes;
    // typing inside a field must not re-run this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, selectedTemplate?.id, previewLanguage]);

  const resetFilters = () => {
    setSearch("");
    setCategory("all");
  };

  const handleSavePdf = async () => {
    if (!selectedPreview || !selectedTemplate) return;
    const url = selectedPreview.pdfUrl;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeFile } = await import("@tauri-apps/plugin-fs");
      const { openPath } = await import("@tauri-apps/plugin-opener");
      const target = await save({
        defaultPath: `${selectedTemplate.id}-${previewLanguage}.pdf`,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!target) return;
      await writeFile(target, bytes);
      await openPath(target).catch(() => {});
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("templateLibrary.title")}
      size="auto"
      centered
      styles={{
        content: MODAL_CONTENT_STYLE,
        body: MODAL_BODY_STYLE,
      }}
    >
      <div className={classes.toolbar}>
        <TextInput
          className={classes.searchInput}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder={t("templateLibrary.searchPlaceholder")}
          aria-label={t("templateLibrary.searchPlaceholder")}
          size="sm"
        />
        <Group gap={8} wrap="nowrap">
          <Text size="xs" c="dimmed">
            {t("templateLibrary.previewLanguage")}
          </Text>
          <SegmentedControl
            size="xs"
            value={previewLanguage}
            onChange={(value) => setPreviewLanguage(value as TemplateLanguage)}
            data={[
              { value: "el", label: t("templateLibrary.languages.el") },
              { value: "en", label: t("templateLibrary.languages.en") },
            ]}
            aria-label={t("templateLibrary.previewLanguage")}
          />
        </Group>
      </div>

      <div className={classes.categoryRow} role="group" aria-label={t("templateLibrary.categoriesLabel")}>
        <button
          type="button"
          className={`${classes.categoryChip} ${category === "all" ? classes.categoryChipActive : ""}`}
          aria-pressed={category === "all"}
          onClick={() => setCategory("all")}
        >
          {t("templateLibrary.allCategories")}
        </button>
        {templateCategories.map((templateCategory) => (
          <button
            key={templateCategory}
            type="button"
            className={`${classes.categoryChip} ${category === templateCategory ? classes.categoryChipActive : ""}`}
            aria-pressed={category === templateCategory}
            onClick={() => setCategory(templateCategory)}
          >
            {t(`templateLibrary.categories.${templateCategory}`)}
          </button>
        ))}
      </div>

      <div className={classes.layout}>
        <div className={classes.listPane}>
          <ScrollArea className={classes.cardsScroll} type="auto" offsetScrollbars>
            {filteredTemplates.length === 0 ? (
              <div className={classes.emptyState}>
                <Text size="sm">{t("templateLibrary.noResults")}</Text>
                <Button variant="default" size="xs" onClick={resetFilters}>
                  {t("templateLibrary.clearFilters")}
                </Button>
              </div>
            ) : (
              <div className={classes.grid}>
                {filteredTemplates.map((template) => {
                  const isSelected = selectedTemplate?.id === template.id;
                  const preview = template.preview[previewLanguage];
                  const localizedName = template.name[previewLanguage];
                  return (
                    <button
                      key={template.id}
                      type="button"
                      className={`${classes.card} ${isSelected ? classes.cardSelected : ""}`}
                      aria-pressed={isSelected}
                      aria-label={t("templateLibrary.selectTemplate", {
                        name: localizedName,
                        lng: previewLanguage,
                      })}
                      onClick={() => setSelectedId(template.id)}
                    >
                      <span className={classes.thumbFrame}>
                        <img
                          className={classes.thumb}
                          src={preview.thumbnailUrl}
                          alt={t("templateLibrary.thumbnailAlt", {
                            name: localizedName,
                            lng: previewLanguage,
                          })}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                        />
                      </span>
                      <span className={classes.cardTitle}>
                        <FontAwesomeIcon
                          icon={getTemplateIcon(template.icon)}
                          aria-hidden="true"
                          style={{
                            width: 13,
                            height: 13,
                            flexShrink: 0,
                            color: isSelected
                              ? "var(--mantine-primary-color-filled)"
                              : "var(--mantine-color-dimmed)",
                          }}
                        />
                        <span className={classes.cardTitleText}>{localizedName}</span>
                      </span>
                      <span className={classes.cardDescription}>
                        {template.description[previewLanguage]}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        <div className={classes.detailPane}>
          {selectedTemplate && selectedPreview ? (
            <>
              <div className={classes.detailHeader}>
                <div className={classes.detailTitleWrap}>
                  <h3 className={classes.detailTitle}>{selectedName}</h3>
                  <p className={classes.detailDescription}>{selectedDescription}</p>
                </div>
              </div>

              <div className={classes.metaRow}>
                <Badge size="xs" variant="light" color="blue">
                  {t(`templateLibrary.categories.${selectedTemplate.category}`)}
                </Badge>
                <Badge size="xs" variant="outline">
                  {selectedTemplate.engine}
                </Badge>
                <Badge size="xs" variant="outline">
                  {t("templateLibrary.pageCount", { count: selectedPreview.pageCount })}
                </Badge>
                {selectedTemplate.tags.slice(0, 3).map((tag) => (
                  <Badge key={tag} size="xs" variant="default">
                    #{tag}
                  </Badge>
                ))}
              </div>
              <div className={classes.packageList}>
                {t("templateLibrary.packages", {
                  packages: selectedTemplate.packages.join(", "),
                })}
              </div>

              {selectedTemplate.fields.length > 0 && (
                <div className={classes.fieldsSection}>
                  <Text
                    size="xs"
                    fw={700}
                    c="dimmed"
                    tt="uppercase"
                    style={{ letterSpacing: 0.6, marginBottom: 6 }}
                  >
                    {t("templateLibrary.documentDetails")}
                  </Text>
                  <div className={classes.fieldsGrid}>
                    {selectedTemplate.fields.map((templateField) => {
                      const label = templateField.label[previewLanguage];
                      const value = fieldValues[templateField.key] ?? "";
                      const setValue = (nextValue: string) =>
                        setFieldValues((current) => ({
                          ...current,
                          [templateField.key]: nextValue,
                        }));
                      return templateField.multiline ? (
                        <Textarea
                          key={templateField.key}
                          className={classes.fieldFull}
                          size="xs"
                          label={label}
                          value={value}
                          onChange={(event) => setValue(event.currentTarget.value)}
                          placeholder={templateField.placeholder?.[previewLanguage]}
                          minRows={2}
                          maxRows={5}
                          autosize
                          styles={{ label: { fontSize: "0.72rem", marginBottom: 2 } }}
                        />
                      ) : (
                        <TextInput
                          key={templateField.key}
                          size="xs"
                          label={label}
                          value={value}
                          onChange={(event) => setValue(event.currentTarget.value)}
                          placeholder={templateField.placeholder?.[previewLanguage]}
                          styles={{ label: { fontSize: "0.72rem", marginBottom: 2 } }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={{ height: 10 }} />

              <div className={classes.viewModeRow}>
                <SegmentedControl
                  size="xs"
                  value={detailView}
                  onChange={(value) => setDetailView(value as "preview" | "code")}
                  data={[
                    { value: "preview", label: t("templateLibrary.previewTab") },
                    { value: "code", label: t("templateLibrary.codeTab") },
                  ]}
                  aria-label={t("templateLibrary.viewModeLabel")}
                />
              </div>

              {detailView === "code" ? (
                <div className={classes.codeEditorShell}>
                  <Suspense
                    fallback={
                      <Text size="sm" c="dimmed" className={classes.codeEditorFallback}>
                        {t("common.loading")}
                      </Text>
                    }
                  >
                    <MonacoEditor
                      height="100%"
                      path={`inmemory://datatex/template-preview/${selectedTemplate?.id ?? "template"}-${previewLanguage}.tex`}
                      defaultLanguage="my-latex"
                      language="my-latex"
                      beforeMount={configureLatexMonaco}
                      theme={editorTheme}
                      value={generatedCode}
                      options={{
                        readOnly: true,
                        minimap: { enabled: true },
                        lineNumbers: "on",
                        scrollBeyondLastLine: false,
                        wordWrap: "off",
                        fontSize: 12,
                        automaticLayout: true,
                        renderLineHighlight: "none",
                        overviewRulerLanes: 0,
                        hideCursorInOverviewRuler: true,
                        contextmenu: false,
                        folding: false,
                        glyphMargin: false,
                        links: false,
                        scrollbar: {
                          alwaysConsumeMouseWheel: false,
                        },
                      }}
                    />
                  </Suspense>
                </div>
              ) : (
                <ScrollArea className={classes.previewScroll} type="auto" offsetScrollbars>
                  {selectedPreview.pages.length > 0 ? (
                    <div className={classes.previewPages}>
                      {selectedPreview.pages.map((pageUrl, index) => (
                        <img
                          key={pageUrl}
                          className={classes.pageImage}
                          src={pageUrl}
                          alt={t("templateLibrary.pageAlt", {
                            name: selectedName,
                            page: index + 1,
                            lng: previewLanguage,
                          })}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                        />
                      ))}
                    </div>
                  ) : (
                    <Text size="sm" c="dimmed">
                      {t("templateLibrary.noPreview")}
                    </Text>
                  )}
                </ScrollArea>
              )}

              <div className={classes.detailFooter}>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => void handleSavePdf()}
                  disabled={!selectedPreview.pdfUrl}
                >
                  {t("templateLibrary.savePdf")}
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    onCreateTemplate(
                      selectedTemplate,
                      previewLanguage,
                      Object.fromEntries(
                        selectedTemplate.fields.map((templateField) => [
                          templateField.key,
                          fieldValues[templateField.key] ??
                            templateField.defaultValue[previewLanguage],
                        ]),
                      ),
                    )
                  }
                >
                  {t("templateLibrary.createDocument")}
                </Button>
              </div>
            </>
          ) : (
            <Stack align="center" justify="center" style={{ flex: 1 }}>
              <Text size="sm" c="dimmed">
                {t("templateLibrary.selectPrompt")}
              </Text>
            </Stack>
          )}
        </div>
      </div>
    </Modal>
  );
};
