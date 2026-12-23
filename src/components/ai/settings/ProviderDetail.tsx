import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Autocomplete,
  Button,
  Group,
  Modal,
  PasswordInput,
  Text,
  TextInput,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconCheck,
  IconCircleCheck,
  IconCircleX,
  IconKey,
  IconPlugConnected,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import {
  getProviderDefinition,
  getProviderDisplayName,
  isLocalBaseUrl,
  isValidBaseUrl,
  normalizeBaseUrl,
  ProviderConfigState,
  providerRequiresKey,
  providerSupportsKey,
} from "../../../services/aiProviders";
import {
  deleteProviderKey,
  listProviderModelDetails,
  ProviderTestResult,
  saveProviderKey,
  testProviderConnection,
  toErrorMessage,
} from "../../../services/providerService";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { ProviderIcon } from "./ProviderIcon";
import styles from "./AISettingsPanel.module.css";

interface ProviderDetailProps {
  providerId: string;
}

interface FieldErrors {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  customName?: string;
}

type StatusTone = "success" | "error" | "warning" | "info";

interface StatusMessage {
  tone: StatusTone;
  text: string;
}

export const ProviderDetail: React.FC<ProviderDetailProps> = ({
  providerId,
}) => {
  const { t } = useTranslation();
  const definition = getProviderDefinition(providerId);

  const {
    provider,
    providerConfigs,
    keyStatus,
    keychainAvailable,
    legacySecrets,
    setProvider,
    updateProviderConfig,
    setProviderModels,
  } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      keyStatus: state.keyStatus,
      keychainAvailable: state.keychainAvailable,
      legacySecrets: state.legacySecrets,
      setProvider: state.setProvider,
      updateProviderConfig: state.updateProviderConfig,
      setProviderModels: state.setProviderModels,
    })),
  );

  const config = providerConfigs[providerId];
  const hasLegacyKey =
    (providerId === "openai" && Boolean(legacySecrets?.openaiKey)) ||
    (providerId === "gemini" && Boolean(legacySecrets?.geminiKey));
  const hasStoredKey = Boolean(keyStatus[providerId]) || hasLegacyKey;

  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(
    config?.model ?? definition?.defaultModel ?? "",
  );
  const [baseUrl, setBaseUrl] = useState(
    config?.baseUrl ?? definition?.defaultBaseUrl ?? "",
  );
  const [customName, setCustomName] = useState(config?.customName ?? "");
  const [embeddingModel, setEmbeddingModel] = useState(
    config?.embeddingModel ?? definition?.defaultEmbeddingModel ?? "",
  );
  const [availableModels, setAvailableModels] = useState<string[]>(
    definition?.suggestedModels ?? [],
  );
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsFetched, setModelsFetched] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const autoFetchAttemptedRef = useRef(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(
    null,
  );
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(
    null,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  useEffect(() => {
    if (!definition || autoFetchAttemptedRef.current) return;
    const canAutoFetch =
      hasStoredKey ||
      providerId === "ollama" ||
      definition.authType === "url" ||
      ((definition.id === "custom" || definition.keyOptional) &&
        isValidBaseUrl(baseUrl));
    if (!canAutoFetch) return;
    autoFetchAttemptedRef.current = true;
    void handleFetchModels();
    // Only re-run when credentials become known (keychain initialization).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStoredKey, providerId]);

  if (!definition) {
    return (
      <div className={styles.emptyState}>
        {t("ai.settings.providerBrowser.noResults")}
      </div>
    );
  }

  const isActive = provider === providerId;
  const isMock = definition.protocol === "mock";
  const showsKey = providerSupportsKey(definition);
  const keyRequired = providerRequiresKey(definition);
  const displayName = getProviderDisplayName(definition, t, {
    ...(config ?? { model: "" }),
    customName,
  });

  const validate = (mode: "save" | "test"): FieldErrors => {
    const next: FieldErrors = {};
    const typedKey = apiKey.trim();
    if (keyRequired && !hasStoredKey && !typedKey) {
      next.apiKey = t("ai.settings.providerDetail.errors.keyRequired");
    }
    if (
      typedKey &&
      providerId === "openrouter" &&
      !typedKey.startsWith("sk-or-")
    ) {
      next.apiKey = t(
        "ai.settings.providerDetail.errors.openrouterKeyFormat",
      );
    }
    if (definition.editableName && !customName.trim()) {
      next.customName = t("ai.settings.providerDetail.errors.nameRequired");
    }
    if (definition.editableUrl) {
      if (!baseUrl.trim()) {
        next.baseUrl = t("ai.settings.providerDetail.errors.urlRequired");
      } else if (!isValidBaseUrl(baseUrl)) {
        next.baseUrl = t("ai.settings.providerDetail.errors.urlInvalid");
      }
    }
    if (mode === "save" && !model.trim()) {
      next.model = t("ai.settings.providerDetail.errors.modelRequired");
    }
    return next;
  };

  async function handleFetchModels(
    overrideKey?: string,
    preserveStatus = false,
  ) {
    setLoadingModels(true);
    if (!preserveStatus) setStatusMessage(null);
    try {
      const detailedModels = await listProviderModelDetails(providerId, {
        apiKey: overrideKey?.trim() || apiKey.trim() || undefined,
        model: model.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        customName: customName.trim() || undefined,
      });
      const models = detailedModels.map((entry) => entry.id);
      setProviderModels(providerId, detailedModels);
      const current = model.trim();
      const merged = Array.from(
        new Set([...(current ? [current] : []), ...models]),
      );
      setAvailableModels(merged);
      setFetchedModels(models);
      setModelsFetched(true);
      if (!current && models.length > 0) {
        setModel(models[0]);
      }
      if (!preserveStatus) {
        setStatusMessage({
          tone: "success",
          text: t("ai.settings.providerDetail.modelsLoaded", {
            count: models.length,
          }),
        });
      }
    } catch (error) {
      setStatusMessage(
        preserveStatus
          ? {
              tone: "warning",
              text: t("ai.settings.providerDetail.savedModelsFetchFailed", {
                message: toErrorMessage(error),
              }),
            }
          : {
              tone: "error",
              text: t("ai.settings.providerDetail.fetchError", {
                message: toErrorMessage(error),
              }),
            },
      );
    } finally {
      setLoadingModels(false);
    }
  }

  const persistModelSelection = (nextModel: string) => {
    const trimmed = nextModel.trim();
    if (!trimmed) return;
    if (!(isActive || hasStoredKey || Boolean(config))) return;
    if (definition.editableName && !customName.trim()) return;
    updateProviderConfig(providerId, {
      model: trimmed,
      ...(definition.editableUrl && isValidBaseUrl(baseUrl)
        ? { baseUrl: normalizeBaseUrl(baseUrl) }
        : {}),
      ...(definition.editableName
        ? { customName: customName.trim() }
        : {}),
    });
    setStatusMessage({
      tone: "success",
      text: t("ai.settings.providerDetail.modelSaved"),
    });
  };

  const handleTestConnection = async () => {
    const nextErrors = validate("test");
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setTesting(true);
    setTestResult(null);
    setStatusMessage(null);
    const result = await testProviderConnection(providerId, {
      apiKey: apiKey.trim() || undefined,
      model: model.trim() || undefined,
      baseUrl: baseUrl.trim() || undefined,
      customName: customName.trim() || undefined,
    });
    setTestResult(result);
    setTesting(false);
  };

  const handleSave = async () => {
    const nextErrors = validate("save");
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setStatusMessage(null);
    try {
      const typedKey = apiKey.trim();
      let keyResult: { persisted: boolean } | null = null;
      if (showsKey && typedKey) {
        keyResult = await saveProviderKey(providerId, typedKey);
      }

      const patch: Partial<ProviderConfigState> = {
        model: model.trim(),
        ...(definition.editableUrl
          ? { baseUrl: normalizeBaseUrl(baseUrl) }
          : {}),
        ...(definition.editableName
          ? { customName: customName.trim() }
          : {}),
      };
      if (definition.capabilities.embeddings) {
        const trimmedEmbedding = embeddingModel.trim();
        if (trimmedEmbedding || config?.embeddingModel) {
          patch.embeddingModel = trimmedEmbedding;
        }
      }
      updateProviderConfig(providerId, patch);
      setProvider(providerId);

      if (keyResult && !keyResult.persisted) {
        setStatusMessage({
          tone: "warning",
          text: t("ai.settings.providerDetail.sessionOnly"),
        });
      } else {
        setStatusMessage({
          tone: "success",
          text: t("ai.settings.providerDetail.saved"),
        });
      }
      setApiKey("");
      autoFetchAttemptedRef.current = true;
      void handleFetchModels(typedKey || undefined, true);
    } catch (error) {
      setStatusMessage({
        tone: "error",
        text: toErrorMessage(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async () => {
    await deleteProviderKey(providerId);
    setApiKey("");
    setDisconnectOpen(false);
    setTestResult(null);
    setStatusMessage({
      tone: "success",
      text: t("ai.settings.providerDetail.disconnected"),
    });
  };

  const handleActivateMock = () => {
    setProvider("mock");
    setStatusMessage({
      tone: "success",
      text: t("ai.settings.providerDetail.mockEnabled"),
    });
  };

  const insecureUrl =
    definition.editableUrl &&
    isValidBaseUrl(baseUrl) &&
    !isLocalBaseUrl(baseUrl) &&
    !baseUrl.trim().toLowerCase().startsWith("https://");

  const statusClass =
    statusMessage?.tone === "success"
      ? styles.statusSuccess
      : statusMessage?.tone === "error"
        ? styles.statusError
        : statusMessage?.tone === "warning"
          ? styles.statusWarning
          : "";

  return (
    <>
      <div className={styles.detailHero}>
        <span className={styles.detailIcon}>
          <ProviderIcon providerId={definition.id} size={19} />
        </span>
        <div className={styles.detailText}>
          <span className={styles.detailName}>{displayName}</span>
          <span className={styles.detailDesc}>
            {t(definition.descriptionKey)}
          </span>
        </div>
      </div>

      <div className={styles.badgeRow}>
        {isActive && (
          <span className={`${styles.badge} ${styles.badgeAccent}`}>
            <IconCheck size={10} aria-hidden="true" />
            {t("ai.settings.providerDetail.status.active")}
          </span>
        )}
        {showsKey && (
          <span className={styles.badge}>
            {hasStoredKey
              ? t("ai.settings.providerDetail.status.keyStored")
              : t("ai.settings.providerDetail.status.noKey")}
          </span>
        )}
        {definition.capabilities.chat && (
          <span className={styles.badge}>
            {t("ai.settings.providerDetail.capabilities.chat")}
          </span>
        )}
        {definition.capabilities.tools && (
          <span className={styles.badge}>
            {t("ai.settings.providerDetail.capabilities.tools")}
          </span>
        )}
        {definition.capabilities.embeddings && (
          <span className={styles.badge}>
            {t("ai.settings.providerDetail.capabilities.embeddings")}
          </span>
        )}
      </div>

      {isMock ? (
        <>
          <div className={styles.notice}>
            <IconAlertTriangle
              size={14}
              className={styles.noticeIcon}
              aria-hidden="true"
            />
            <span>{t("ai.settings.mockHint")}</span>
          </div>
          <Button
            size="xs"
            variant={isActive ? "light" : "filled"}
            leftSection={<IconPlugConnected size={14} />}
            onClick={handleActivateMock}
            disabled={isActive}
          >
            {isActive
              ? t("ai.settings.providerDetail.mockActive")
              : t("ai.settings.providerDetail.activateMock")}
          </Button>
        </>
      ) : (
        <>
          <div className={styles.card}>
            {definition.editableName && (
              <TextInput
                size="xs"
                label={t("ai.settings.providerDetail.providerName")}
                placeholder={t("ai.settings.providerDetail.providerNamePlaceholder")}
                value={customName}
                error={errors.customName}
                onChange={(event) => {
                  setCustomName(event.currentTarget.value);
                  setErrors((prev) => ({ ...prev, customName: undefined }));
                }}
              />
            )}

            {showsKey && (
              <div className={styles.fieldGroup}>
                <PasswordInput
                  size="xs"
                  autoComplete="new-password"
                  label={t("ai.settings.providerDetail.keyLabel")}
                  placeholder={
                    hasStoredKey
                      ? t("ai.settings.providerDetail.keyStoredPlaceholder")
                      : "sk-..."
                  }
                  leftSection={<IconKey size={14} aria-hidden="true" />}
                  value={apiKey}
                  error={errors.apiKey}
                  onChange={(event) => {
                    setApiKey(event.currentTarget.value);
                    setErrors((prev) => ({ ...prev, apiKey: undefined }));
                  }}
                />
                <span className={styles.fieldHint}>
                  {hasStoredKey
                    ? t("ai.settings.providerDetail.keyStoredHint")
                    : definition.keyOptional
                      ? t("ai.settings.providerDetail.keyOptionalHint")
                      : t("ai.settings.providerDetail.keyMissingHint")}
                </span>
                {hasStoredKey && keychainAvailable === false && (
                  <div className={`${styles.statusLine} ${styles.statusWarning}`}>
                    <IconAlertTriangle
                      size={13}
                      className={styles.statusIcon}
                      aria-hidden="true"
                    />
                    <span>{t("ai.settings.providerDetail.sessionOnly")}</span>
                  </div>
                )}
              </div>
            )}

            {definition.editableUrl && (
              <div className={styles.fieldGroup}>
                <TextInput
                  size="xs"
                  label={t("ai.settings.providerDetail.baseUrl")}
                  placeholder={definition.defaultBaseUrl || "https://example.com/v1"}
                  leftSection={<IconPlugConnected size={14} aria-hidden="true" />}
                  value={baseUrl}
                  error={errors.baseUrl}
                  onChange={(event) => {
                    setBaseUrl(event.currentTarget.value);
                    setErrors((prev) => ({ ...prev, baseUrl: undefined }));
                  }}
                />
                {insecureUrl && (
                  <div className={`${styles.statusLine} ${styles.statusWarning}`}>
                    <IconAlertTriangle
                      size={13}
                      className={styles.statusIcon}
                      aria-hidden="true"
                    />
                    <span>{t("ai.settings.providerDetail.insecureUrl")}</span>
                  </div>
                )}
              </div>
            )}

            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor={`model-${providerId}`}>
                {t("ai.settings.providerDetail.modelLabel")}
              </label>
              <div className={styles.fieldRow}>
                <Autocomplete
                  id={`model-${providerId}`}
                  size="xs"
                  placeholder={t("ai.settings.providerDetail.modelPlaceholder")}
                  data={availableModels}
                  value={model}
                  error={errors.model}
                  maxDropdownHeight={220}
                  onChange={(value) => {
                    setModel(value);
                    setErrors((prev) => ({ ...prev, model: undefined }));
                  }}
                  onOptionSubmit={(value) => {
                    setModel(value);
                    setErrors((prev) => ({ ...prev, model: undefined }));
                    persistModelSelection(value);
                  }}
                  onBlur={() => {
                    if (model.trim() && model.trim() !== config?.model) {
                      persistModelSelection(model);
                    }
                  }}
                />
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconRefresh size={13} />}
                  loading={loadingModels}
                  onClick={() => void handleFetchModels()}
                  aria-label={t("ai.settings.providerDetail.fetchModels")}
                >
                  {t("ai.settings.providerDetail.fetch")}
                </Button>
              </div>
              <span className={styles.fieldHint}>
                {modelsFetched
                  ? t("ai.settings.providerDetail.modelsLoaded", {
                      count: fetchedModels.length,
                    })
                  : t("ai.settings.providerDetail.modelsHint")}
              </span>
              {modelsFetched &&
                model.trim() &&
                fetchedModels.length > 0 &&
                !fetchedModels.includes(model.trim()) && (
                  <span className={styles.statusLine + " " + styles.statusWarning}>
                    <IconAlertTriangle
                      size={13}
                      className={styles.statusIcon}
                      aria-hidden="true"
                    />
                    <span>{t("ai.settings.providerDetail.modelNotInList")}</span>
                  </span>
                )}
            </div>

            {definition.capabilities.embeddings && (
              <div className={styles.fieldGroup}>
                <label
                  className={styles.fieldLabel}
                  htmlFor={`embedding-model-${providerId}`}
                >
                  {t("ai.settings.providerDetail.embeddingModelLabel")}
                </label>
                <TextInput
                  id={`embedding-model-${providerId}`}
                  size="xs"
                  placeholder={
                    definition.defaultEmbeddingModel ||
                    t("ai.settings.providerDetail.embeddingModelPlaceholder")
                  }
                  value={embeddingModel}
                  onChange={(event) =>
                    setEmbeddingModel(event.currentTarget.value)
                  }
                />
                <span className={styles.fieldHint}>
                  {t("ai.settings.providerDetail.embeddingModelHint")}
                </span>
              </div>
            )}
          </div>

          {statusMessage && (
            <div
              className={`${styles.statusLine} ${statusClass}`}
              role="status"
              aria-live="polite"
            >
              {statusMessage.tone === "success" ? (
                <IconCircleCheck
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
              ) : statusMessage.tone === "warning" ? (
                <IconAlertTriangle
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
              ) : (
                <IconAlertTriangle
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {testResult && (
            <div
              className={`${styles.statusLine} ${
                testResult.ok ? styles.statusSuccess : styles.statusError
              }`}
              role="status"
              aria-live="polite"
            >
              {testResult.ok ? (
                <IconCircleCheck
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
              ) : (
                <IconCircleX
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
              )}
              <span>
                {testResult.ok
                  ? testResult.model_count != null
                    ? t("ai.settings.providerDetail.connectionSuccess", {
                        count: testResult.model_count,
                        latency: testResult.latency_ms,
                      })
                    : t("ai.settings.providerDetail.connectionSuccessNoModels", {
                        latency: testResult.latency_ms,
                      })
                  : t("ai.settings.providerDetail.connectionFailed", {
                      message: testResult.message,
                    })}
              </span>
            </div>
          )}

          <Group gap="xs" grow>
            <Button
              size="xs"
              variant="light"
              loading={testing}
              onClick={() => void handleTestConnection()}
            >
              {testing
                ? t("ai.settings.providerDetail.testing")
                : t("ai.settings.providerDetail.testConnection")}
            </Button>
            <Button
              size="xs"
              variant="filled"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("ai.settings.providerDetail.save")}
            </Button>
          </Group>

          {hasStoredKey && showsKey && (
            <Button
              size="xs"
              variant="subtle"
              color="var(--app-danger)"
              leftSection={<IconTrash size={13} />}
              onClick={() => setDisconnectOpen(true)}
            >
              {t("ai.settings.providerDetail.disconnect")}
            </Button>
          )}
        </>
      )}

      <Modal
        opened={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        title={t("ai.settings.providerDetail.disconnectConfirmTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.settings.providerDetail.disconnectConfirmMessage")}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            variant="default"
            onClick={() => setDisconnectOpen(false)}
          >
            {t("ai.cancel")}
          </Button>
          <Button
            size="xs"
            color="var(--app-danger)"
            onClick={() => void handleDisconnect()}
          >
            {t("ai.settings.providerDetail.disconnect")}
          </Button>
        </Group>
      </Modal>
    </>
  );
};
