import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Group, Modal, Text } from "@mantine/core";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconLock,
  IconShieldLock,
  IconTrash,
} from "@tabler/icons-react";
import {
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
} from "../../../services/aiProviders";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import styles from "./AISettingsPanel.module.css";

export const PrivacySettings: React.FC = () => {
  const { t } = useTranslation();
  const {
    keychainAvailable,
    keyStatus,
    providerConfigs,
    legacySecrets,
    conversationCount,
    deleteAllConversations,
  } = useAIStore(
    useShallow((state) => ({
      keychainAvailable: state.keychainAvailable,
      keyStatus: state.keyStatus,
      providerConfigs: state.providerConfigs,
      legacySecrets: state.legacySecrets,
      conversationCount: state.conversations.length,
      deleteAllConversations: state.deleteAllConversations,
    })),
  );
  const [clearOpen, setClearOpen] = useState(false);

  const connectedProviders = PROVIDER_DEFINITIONS.filter(
    (definition) =>
      definition.id !== "mock" && Boolean(keyStatus[definition.id]),
  );

  const legacyCount =
    (legacySecrets?.openaiKey ? 1 : 0) + (legacySecrets?.geminiKey ? 1 : 0);

  const keychainTone =
    keychainAvailable === true
      ? styles.statusSuccess
      : keychainAvailable === false
        ? styles.statusWarning
        : "";

  const keychainMessage =
    keychainAvailable === true
      ? t("ai.settings.privacy.keychainAvailable")
      : keychainAvailable === false
        ? t("ai.settings.privacy.keychainUnavailable")
        : t("ai.settings.privacy.keychainUnknown");

  return (
    <>
      <div className={`${styles.statusLine} ${keychainTone}`}>
        {keychainAvailable === true ? (
          <IconCircleCheck
            size={14}
            className={styles.statusIcon}
            aria-hidden="true"
          />
        ) : (
          <IconAlertTriangle
            size={14}
            className={styles.statusIcon}
            aria-hidden="true"
          />
        )}
        <span>{keychainMessage}</span>
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <span className={styles.menuIcon}>
            <IconShieldLock size={15} aria-hidden="true" />
          </span>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.privacy.keysTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.privacy.storageHint")}
            </p>
          </div>
        </div>

        {connectedProviders.length === 0 ? (
          <div className={styles.emptyAgents}>
            {t("ai.settings.privacy.noConnectedProviders")}
          </div>
        ) : (
          connectedProviders.map((definition) => (
            <div key={definition.id} className={styles.privacyRow}>
              <span className={styles.privacyLabel}>
                {getProviderDisplayName(
                  definition,
                  t,
                  providerConfigs[definition.id],
                )}
              </span>
              <span className={`${styles.badge} ${styles.badgeAccent}`}>
                <IconLock size={10} aria-hidden="true" />
                {keychainAvailable === false
                  ? t("ai.settings.privacy.sessionOnly")
                  : t("ai.settings.privacy.keySaved")}
              </span>
            </div>
          ))
        )}

        {legacyCount > 0 && (
          <div className={`${styles.statusLine} ${styles.statusWarning}`}>
            <IconAlertTriangle
              size={13}
              className={styles.statusIcon}
              aria-hidden="true"
            />
            <span>
              {t("ai.settings.privacy.legacyPending", { count: legacyCount })}
            </span>
          </div>
        )}
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <span className={styles.menuIcon}>
            <IconTrash size={15} aria-hidden="true" />
          </span>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.privacy.dataTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.privacy.conversationCount", {
                count: conversationCount,
              })}
            </p>
          </div>
        </div>
        <Button
          size="xs"
          variant="light"
          color="var(--app-danger)"
          leftSection={<IconTrash size={13} />}
          disabled={conversationCount === 0}
          onClick={() => setClearOpen(true)}
        >
          {t("ai.settings.privacy.clearConversations")}
        </Button>
      </div>

      <div className={styles.disclaimerBox}>
        <IconLock
          size={14}
          className={styles.noticeIcon}
          aria-hidden="true"
        />
        <span>{t("ai.settings.disclaimer")}</span>
      </div>

      <Modal
        opened={clearOpen}
        onClose={() => setClearOpen(false)}
        title={t("ai.settings.privacy.clearTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.settings.privacy.clearMessage")}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            variant="default"
            onClick={() => setClearOpen(false)}
          >
            {t("ai.cancel")}
          </Button>
          <Button
            size="xs"
            color="var(--app-danger)"
            onClick={() => {
              deleteAllConversations();
              setClearOpen(false);
            }}
          >
            {t("ai.settings.privacy.clearAction")}
          </Button>
        </Group>
      </Modal>
    </>
  );
};
