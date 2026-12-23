import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import { save } from "@tauri-apps/plugin-dialog";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import { useTabsStore } from "../../stores/useTabsStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import {
  templates,
  templateLanguageFromUi,
  type TemplateLanguage,
} from "../../services/templateService";
import { documentBody } from "../../services/latexBodies";
import { basketBody } from "../../services/basketEditor";
import { currentDefaultEngine } from "../../data/preambles";

interface NewDocumentFromBasketModalProps {
  opened: boolean;
  onClose: () => void;
  onCreated: (path: string) => void;
}

const directoryOf = (path: string) => path.replace(/[/\\][^/\\]*$/, "");

const separatorOf = (path: string) => (path.includes("\\") ? "\\" : "/");

/** Everything before \begin{document} is the preamble of the template. */
const templatePreamble = (templateId: string, language: TemplateLanguage): string => {
  const template = templates.find((entry) => entry.id === templateId);
  if (!template) return "";
  return template.content[language].split("\\begin{document}")[0].trim();
};

export const NewDocumentFromBasketModal = ({
  opened,
  onClose,
  onCreated,
}: NewDocumentFromBasketModalProps) => {
  const { t, i18n } = useTranslation();
  const templateLanguage = templateLanguageFromUi(i18n.language);
  const items = useInsertBasketStore((state) => state.items);
  const consume = useInsertBasketStore((state) => state.consume);
  const dirty = useTabsStore(state => state.tabs.some(tab => tab.isDirty && items.some(item => item.path === tab.id)));
  const createResource = useDatabaseStore((state) => state.createResource);
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );

  const [fileName, setFileName] = useState("new-document.tex");
  const [mode, setMode] = useState<"inline" | "input">("inline");
  const [preambleId, setPreambleId] = useState("auto");
  const [chosenCollection, setChosenCollection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setError(null);
    setChosenCollection(null);
    setBusy(false);
  }, [opened]);

  const preambleOptions = useMemo(
    () => [
      { value: "auto", label: t("database.basket.newDoc.preambleAuto") },
      ...templates.map((template) => ({
        value: template.id,
        label: template.name[templateLanguage],
      })),
    ],
    [t, templateLanguage],
  );

  const directories = new Set(items.map(item => directoryOf(item.path)));
  const targetDirectory = directories.size === 1 ? directoryOf(items[0].path) : "";
  const origins = new Set(items.map(item => item.collection).filter(Boolean));
  const collection = chosenCollection && loadedCollections.includes(chosenCollection) ? chosenCollection :
    loadedCollections.length === 1 ? loadedCollections[0] :
    origins.size === 1 && items[0]?.collection && loadedCollections.includes(items[0].collection) ? items[0].collection : "";

  const buildContent = async (targetPath: string): Promise<string> => {
    const preamble =
      preambleId === "auto"
        ? await invoke<string>("fragment_preamble_cmd", {
            engine: currentDefaultEngine(),
          })
        : templatePreamble(preambleId, templateLanguage);

    const parts: string[] = [];
    for (const item of items) {
      const source = await readTextFile(item.path);
      if (mode === "input") {
        try {
          parts.push(await invoke<string>("basket_input_cmd", { source, path: item.path, target: targetPath }));
        } catch (cause) {
          throw t(cause === "inputDocument" ? "database.basket.newDoc.inputDocument" :
            "database.basket.newDoc.inputPath", { path: item.path });
        }
        continue;
      }
      const body = await basketBody(item, source, documentBody(source), targetPath);
      parts.push(`% Inserted from: ${(item.title || item.path).replace(/[\r\n]/g, " ")}\n${body}`);
    }

    return `${preamble.trim()}\n\n\\begin{document}\n\n${parts.join(
      "\n\n",
    )}\n\n\\end{document}\n`;
  };

  const handleCreate = async () => {
    if (items.length === 0) return;
    setError(null);

    const name = fileName.trim().endsWith(".tex")
      ? fileName.trim()
      : `${fileName.trim() || "new-document"}.tex`;
    const defaultPath = targetDirectory
      ? `${targetDirectory}${separatorOf(targetDirectory)}${name}`
      : name;

    setBusy(true);
    try {
      const selectedPath = await save({
        defaultPath,
        filters: [{ name: "TeX Document", extensions: ["tex"] }],
      });
      if (!selectedPath) return;
      if (items.some(item => item.path === selectedPath)) {
        setError(t("database.basket.overwriteSource"));
        return;
      }
      const content = await buildContent(selectedPath);
      if (items !== useInsertBasketStore.getState().items) throw Error(t("database.basket.targetChanged"));
      await createResource(selectedPath, collection, content, undefined, true);
      const failure = useDatabaseStore.getState().error;
      if (failure) throw Error(failure);
      // The store reports database errors in its own state, so confirm that
      // the file exists before we open it.
      await stat(selectedPath);
      consume(items);
      onCreated(selectedPath);
      onClose();
    } catch (err) {
      const message = String(err);
      setError(message === "RESOURCE_EXISTS" ? t("database.basket.overwriteSource") :
        message.startsWith("draft_") ? t(`draftOutput.errors.${message}`, { defaultValue: message }) : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => { if (!busy) onClose(); }}
      title={t("database.basket.newDoc.title")}
      centered
      size="md"
    >
      <Stack gap="sm">
        {dirty && <Alert color="var(--app-warning)">{t("database.basket.unsaved")}</Alert>}
        <Text size="xs" c="dimmed">
          {t("database.basket.newDoc.note", { count: items.length })}
        </Text>

        <TextInput
          label={t("database.basket.newDoc.name")}
          value={fileName}
          onChange={(event) => setFileName(event.currentTarget.value)}
          placeholder="new-document.tex"
        />

        {loadedCollections.length > 1 && <Select label={t("database.basket.newDoc.collection")}
          data={loadedCollections} value={collection || null} disabled={busy}
          allowDeselect={false} onChange={setChosenCollection}/>}
        <Select
          label={t("database.basket.newDoc.mode")}
          data={[
            {
              value: "inline",
              label: t("database.basket.newDoc.modeInline"),
            },
            { value: "input", label: t("database.basket.newDoc.modeInput") },
          ]}
          value={mode}
          onChange={(value) =>
            setMode(value === "input" ? "input" : "inline")
          }
          allowDeselect={false}
        />

        <Select
          label={t("database.basket.newDoc.preamble")}
          data={preambleOptions}
          value={preambleId}
          onChange={(value) => setPreambleId(value || "auto")}
          allowDeselect={false}
        />

        {error && (
          <Alert color="var(--app-danger)" title={t("database.basket.newDoc.failed")}>
            <Text size="xs" style={{ userSelect: "text" }}>
              {error}
            </Text>
          </Alert>
        )}

        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" color="var(--app-text-muted)" disabled={busy} onClick={onClose}>
            {t("database.basket.newDoc.cancel")}
          </Button>
          <Button
            onClick={handleCreate}
            loading={busy}
            disabled={items.length === 0 || !collection}
          >
            {t("database.basket.newDoc.create")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
