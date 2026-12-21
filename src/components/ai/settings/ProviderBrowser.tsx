import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, TextInput } from "@mantine/core";
import {
  IconCheck,
  IconChevronRight,
  IconPlus,
  IconSearch,
} from "@tabler/icons-react";
import {
  getProviderBaseUrl,
  getProviderDefinition,
  getProviderDisplayName,
  matchesProviderSearch,
  PROVIDER_CATEGORIES,
  PROVIDER_DEFINITIONS,
  ProviderCategory,
  ProviderDefinition,
  providerRequiresKey,
} from "../../../services/aiProviders";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { ProviderIcon } from "./ProviderIcon";
import styles from "./AISettingsPanel.module.css";

interface ProviderBrowserProps {
  onSelectProvider: (providerId: string) => void;
}

export const ProviderBrowser: React.FC<ProviderBrowserProps> = ({
  onSelectProvider,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const { provider, providerConfigs, keyStatus } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      keyStatus: state.keyStatus,
    })),
  );

  const activeDefinition = getProviderDefinition(provider);
  const activeConfig = providerConfigs[provider];
  const activeName = activeDefinition
    ? getProviderDisplayName(activeDefinition, t, activeConfig)
    : provider;

  const activeSubtitle = activeDefinition
    ? activeDefinition.protocol === "mock"
      ? t("ai.settings.providerInfo.mock")
      : `${activeConfig?.model || activeDefinition.defaultModel || t("ai.settings.notConfigured")}${
          activeDefinition.editableUrl
            ? ` · ${getProviderBaseUrl(activeDefinition, activeConfig)}`
            : ""
        }`
    : t("ai.settings.notConfigured");

  const popularProviders = PROVIDER_DEFINITIONS.filter(
    (definition) =>
      definition.popular && matchesProviderSearch(definition, query),
  );

  const groupedProviders = useMemo(() => {
    const categories: ProviderCategory[] = PROVIDER_CATEGORIES.filter(
      (category) => category !== "custom" && category !== "developer",
    );
    return categories
      .map((category) => ({
        category,
        providers: PROVIDER_DEFINITIONS.filter(
          (definition) =>
            definition.category === category &&
            matchesProviderSearch(definition, query),
        ),
      }))
      .filter((group) => group.providers.length > 0);
  }, [query]);

  const hasResults = popularProviders.length > 0 || groupedProviders.length > 0;

  const isConfigured = (definition: ProviderDefinition): boolean => {
    if (definition.id === "mock") return false;
    if (definition.id === "custom") {
      return Boolean(providerConfigs.custom?.baseUrl?.trim());
    }
    if (!providerRequiresKey(definition)) {
      return Boolean(providerConfigs[definition.id]);
    }
    return Boolean(keyStatus[definition.id]);
  };

  const renderCard = (definition: ProviderDefinition) => {
    const config = providerConfigs[definition.id];
    const isActive = provider === definition.id;
    const hasKey = isConfigured(definition);
    const isCustom = definition.id === "custom";
    const name = getProviderDisplayName(definition, t, config);
    return (
      <button
        key={definition.id}
        type="button"
        className={`${styles.providerCard} ${
          isActive ? styles.providerCardActive : ""
        } ${isCustom ? styles.providerCardCustom : ""}`}
        onClick={() => onSelectProvider(definition.id)}
        aria-label={name}
      >
        <span className={styles.providerCardTop}>
          <span className={styles.providerCardIcon}>
            {isCustom ? (
              <IconPlus size={15} aria-hidden="true" />
            ) : (
              <ProviderIcon providerId={definition.id} size={15} />
            )}
          </span>
          {isActive ? (
            <span
              className={`${styles.providerCardBadge} ${styles.providerCardBadgeActive}`}
            >
              <IconCheck size={10} aria-hidden="true" />
              {t("ai.settings.providerDetail.status.active")}
            </span>
          ) : hasKey ? (
            <span className={styles.providerCardBadge}>
              {t("ai.settings.providerDetail.status.configured")}
            </span>
          ) : null}
        </span>
        <span className={styles.providerCardName}>{name}</span>
        <span className={styles.providerCardDesc}>
          {t(definition.descriptionKey)}
        </span>
      </button>
    );
  };

  const renderRow = (definition: ProviderDefinition) => {
    const config = providerConfigs[definition.id];
    const isActive = provider === definition.id;
    const hasKey = isConfigured(definition);
    const name = getProviderDisplayName(definition, t, config);
    const description = t(definition.descriptionKey);
    return (
      <button
        key={definition.id}
        type="button"
        className={`${styles.providerRow} ${
          isActive ? styles.providerRowActive : ""
        }`}
        onClick={() => onSelectProvider(definition.id)}
        aria-label={`${name}: ${description}`}
      >
        <span className={styles.providerRowIcon}>
          <ProviderIcon providerId={definition.id} size={13} />
        </span>
        <span className={styles.providerRowText}>
          <span className={styles.providerRowName}>
            {getProviderDisplayName(definition, t, config)}
          </span>
          <span className={styles.providerRowDesc}>
            {definition.id === "ollama"
              ? getProviderBaseUrl(definition, config)
              : t(definition.descriptionKey)}
          </span>
        </span>
        <span
          className={`${styles.providerRowStatus} ${
            isActive ? styles.providerRowStatusActive : ""
          }`}
        >
          {isActive ? (
            <IconCheck size={13} aria-label={t("ai.settings.providerDetail.status.active")} />
          ) : hasKey ? (
            <span className={styles.agentBadge}>
              {t("ai.settings.providerDetail.status.configured")}
            </span>
          ) : (
            <IconChevronRight size={13} aria-hidden="true" />
          )}
        </span>
      </button>
    );
  };

  return (
    <>
      <TextInput
        className={styles.searchField}
        size="xs"
        radius="md"
        leftSection={<IconSearch size={14} aria-hidden="true" />}
        placeholder={t("ai.settings.providerBrowser.searchPlaceholder")}
        aria-label={t("ai.settings.providerBrowser.searchPlaceholder")}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />

      {activeDefinition && (
        <button
          type="button"
          className={styles.providerHero}
          onClick={() => onSelectProvider(activeDefinition.id)}
        >
          <span className={styles.heroIcon}>
            <ProviderIcon providerId={activeDefinition.id} size={17} />
          </span>
          <span className={styles.providerHeroText}>
            <span className={styles.heroTitle}>{activeName}</span>
            <span className={styles.heroSubtitle}>{activeSubtitle}</span>
          </span>
          <Badge size="xs" variant="light" radius="sm">
            {t("ai.settings.activeProvider")}
          </Badge>
        </button>
      )}

      {!hasResults && (
        <div className={styles.emptyState}>
          {t("ai.settings.providerBrowser.noResults")}
        </div>
      )}

      {popularProviders.length > 0 && (
        <>
          <h3 className={styles.sectionLabel}>
            {t("ai.settings.providerBrowser.popular")}
          </h3>
          <div className={styles.popularGrid}>
            {popularProviders.map(renderCard)}
          </div>
        </>
      )}

      {groupedProviders.length > 0 && (
        <>
          <h3 className={styles.sectionLabel}>
            {t("ai.settings.providerBrowser.all")}
          </h3>
          {groupedProviders.map((group) => (
            <div key={group.category} className={styles.providerGroup}>
              <div className={styles.providerGroupTitle}>
                {t(`ai.settings.providerBrowser.groups.${group.category}`)}
              </div>
              {group.providers.map(renderRow)}
            </div>
          ))}
        </>
      )}
    </>
  );
};
