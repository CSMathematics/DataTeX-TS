import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Button,
  ActionIcon,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { faFolder } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useTranslation } from "react-i18next";
import { open } from "@tauri-apps/plugin-dialog";
import { useDatabaseStore } from "../../stores/databaseStore";

export const NEW_DATABASE_LAST_LOCATION_KEY =
  "datatex:new-database:last-location";

const KNOWN_ERROR_CODES = new Set([
  "INVALID_NAME",
  "INVALID_FOLDER_NAME",
  "COLLECTION_NAME_EXISTS",
  "PARENT_NOT_FOUND",
  "FOLDER_EXISTS",
  "INVALID_PATH",
]);

const readLastLocation = (): string => {
  try {
    return window.localStorage.getItem(NEW_DATABASE_LAST_LOCATION_KEY) ?? "";
  } catch {
    return "";
  }
};

const writeLastLocation = (path: string) => {
  try {
    window.localStorage.setItem(NEW_DATABASE_LAST_LOCATION_KEY, path);
  } catch {
    // Storage failures only lose the convenience default.
  }
};

const joinPath = (parent: string, folder: string): string => {
  const trimmedParent = parent.replace(/[\\/]+$/, "");
  const separator = parent.includes("\\") ? "\\" : "/";
  return `${trimmedParent}${separator}${folder}`;
};

const validateFolderName = (value: string): "required" | "invalid" | null => {
  if (!value) return "required";
  if (value === "." || value === ".." || /[\\/]/.test(value)) return "invalid";
  return null;
};

interface NewDatabaseModalProps {
  opened: boolean;
  onClose: () => void;
  onCreated?: (name: string) => void | Promise<void>;
}

export const NewDatabaseModal = ({
  opened,
  onClose,
  onCreated,
}: NewDatabaseModalProps) => {
  const { t } = useTranslation();
  const collections = useDatabaseStore((state) => state.collections);
  const createDatabase = useDatabaseStore((state) => state.createDatabase);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentPath, setParentPath] = useState("");
  const [sameNameAsFolder, setSameNameAsFolder] = useState(true);
  const [customFolderName, setCustomFolderName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setName("");
    setDescription("");
    setParentPath(readLastLocation());
    setSameNameAsFolder(true);
    setCustomFolderName("");
    setSubmitted(false);
    setSubmitting(false);
    setError(null);
  }, [opened]);

  const trimmedName = name.trim();
  const trimmedParentPath = parentPath.trim();
  const effectiveFolderName = sameNameAsFolder
    ? trimmedName
    : customFolderName.trim();

  const duplicateName =
    trimmedName.length > 0 &&
    collections.some(
      (collection) =>
        collection.name.trim().toLocaleLowerCase() ===
        trimmedName.toLocaleLowerCase(),
    );

  const nameError = !trimmedName
    ? t("database.nameRequired")
    : /[\\/]/.test(trimmedName)
      ? t("database.nameNoSeparator")
      : duplicateName
        ? t("database.newDatabaseModal.errors.COLLECTION_NAME_EXISTS")
        : null;

  const folderValidation = validateFolderName(effectiveFolderName);
  const folderError =
    folderValidation === "required"
      ? t("database.newDatabaseModal.folderNameRequired")
      : folderValidation === "invalid"
        ? t("database.newDatabaseModal.folderNameInvalid")
        : null;

  const parentError = !trimmedParentPath
    ? t("database.newDatabaseModal.parentFolderRequired")
    : null;

  const previewPath =
    trimmedParentPath && effectiveFolderName && !folderError
      ? joinPath(trimmedParentPath, effectiveFolderName)
      : "";

  const describeError = (raw: string): string => {
    const code = raw.replace(/^Error:\s*/, "").trim();
    if (code.startsWith("CREATE_FOLDER_FAILED:")) {
      return t("database.newDatabaseModal.errors.CREATE_FOLDER_FAILED", {
        message: code.slice("CREATE_FOLDER_FAILED:".length).trim(),
      });
    }
    return KNOWN_ERROR_CODES.has(code)
      ? t(`database.newDatabaseModal.errors.${code}`)
      : raw;
  };

  const handlePickLocation = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("database.newDatabaseModal.selectParentFolder"),
      });
      if (typeof selected === "string" && selected) {
        setParentPath(selected);
        writeLastLocation(selected);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    setError(null);
    if (nameError || folderError || parentError) return;

    setSubmitting(true);
    try {
      await createDatabase({
        name: trimmedName,
        description: description.trim() || undefined,
        parentPath: trimmedParentPath,
        folderName: effectiveFolderName,
      });
      const failure = useDatabaseStore.getState().error;
      if (failure) {
        setError(failure);
        return;
      }
      writeLastLocation(trimmedParentPath);
      try {
        await onCreated?.(trimmedName);
      } catch (createdError) {
        console.error("Failed to open the new database:", createdError);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={t("database.newDatabaseModal.title", {
        defaultValue: "New Database",
      })}
      centered
      size="md"
      closeOnClickOutside={!submitting}
      closeOnEscape={!submitting}
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Stack gap="sm">
          <Text size="xs" c="dimmed">
            {t("database.newDatabaseModal.intro")}
          </Text>

          <TextInput
            label={t("database.collectionNameLabel")}
            placeholder={t("database.collectionNamePlaceholder")}
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setError(null);
            }}
            withAsterisk
            aria-required="true"
            error={submitted && nameError ? nameError : undefined}
            disabled={submitting}
            autoFocus
          />

          <Textarea
            label={t("database.newDatabaseModal.descriptionLabel")}
            placeholder={t("database.newDatabaseModal.descriptionPlaceholder")}
            value={description}
            onChange={(event) => {
              setDescription(event.currentTarget.value);
              setError(null);
            }}
            autosize
            minRows={2}
            disabled={submitting}
          />

          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              style={{ flex: 1 }}
              label={t("database.newDatabaseModal.parentFolderLabel")}
              placeholder={t("database.newDatabaseModal.parentFolderPlaceholder")}
              value={parentPath}
              readOnly
              withAsterisk
              aria-required="true"
              title={parentPath || undefined}
              error={submitted && parentError ? parentError : undefined}
              disabled={submitting}
            />
            <ActionIcon
              type="button"
              variant="default"
              size="lg"
              onClick={() => void handlePickLocation()}
              disabled={submitting}
              aria-label={t("database.newDatabaseModal.chooseFolder")}
              title={t("database.newDatabaseModal.chooseFolder")}
            >
              <FontAwesomeIcon
                icon={faFolder}
                aria-hidden="true"
                style={{ width: 15, height: 15 }}
              />
            </ActionIcon>
          </Group>

          <Switch
            label={t("database.newDatabaseModal.useSameNameAsFolder")}
            checked={sameNameAsFolder}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setSameNameAsFolder(checked);
              if (!checked && !customFolderName.trim()) {
                setCustomFolderName(trimmedName);
              }
              setError(null);
            }}
            disabled={submitting}
          />

          {!sameNameAsFolder && (
            <TextInput
              label={t("database.newDatabaseModal.folderNameLabel")}
              placeholder={trimmedName || undefined}
              value={customFolderName}
              onChange={(event) => {
                setCustomFolderName(event.currentTarget.value);
                setError(null);
              }}
              withAsterisk
              aria-required="true"
              error={submitted && folderError ? folderError : undefined}
              disabled={submitting}
            />
          )}

          <Text size="xs" c="dimmed" style={{ wordBreak: "break-all" }}>
            {previewPath
              ? t("database.newDatabaseModal.previewPath", {
                  path: previewPath,
                })
              : t("database.newDatabaseModal.previewPathIncomplete")}
          </Text>

          {error && (
            <Alert
              color="var(--app-danger)"
              variant="light"
              title={t("database.newDatabaseModal.failedTitle")}
              role="alert"
            >
              <Text size="xs" style={{ userSelect: "text" }}>
                {describeError(error)}
              </Text>
            </Alert>
          )}

          <Group justify="flex-end" gap="xs">
            <Button
              type="button"
              variant="default"
              onClick={onClose}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={submitting} disabled={submitting}>
              {submitting
                ? t("database.newDatabaseModal.creating")
                : t("database.newDatabaseModal.create")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
};
