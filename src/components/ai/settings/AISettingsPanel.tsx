import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Button, TextInput } from "@mantine/core";
import {
  IconAdjustments,
  IconArrowLeft,
  IconChevronRight,
  IconCode,
  IconCommand,
  IconDatabase,
  IconGauge,
  IconPlugConnected,
  IconSearch,
  IconShieldLock,
  IconUsers,
} from "@tabler/icons-react";
import {
  getProviderDefinition,
  getProviderDisplayName,
  matchesProviderSearch,
  PROVIDER_DEFINITIONS,
  providerRequiresKey,
} from "../../../services/aiProviders";
import { Agent } from "../../../services/agentService";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { ProviderIcon } from "./ProviderIcon";
import { ProviderBrowser } from "./ProviderBrowser";
import { ProviderDetail } from "./ProviderDetail";
import { AgentsSettings } from "./AgentsSettings";
import { SkillsCommandsSettings } from "./SkillsCommandsSettings";
import { KnowledgeSettings } from "./KnowledgeSettings";
import { PrivacySettings } from "./PrivacySettings";
import { DeveloperSettings } from "./DeveloperSettings";
import { ModelBehaviorSettings } from "./ModelBehaviorSettings";
import { UsageStatsSettings } from "./UsageStatsSettings";
import styles from "./AISettingsPanel.module.css";

type CategoryId =
  | "providers"
  | "model"
  | "usage"
  | "agents"
  | "skills"
  | "knowledge"
  | "privacy"
  | "developers";

type SettingsView =
  | { type: "home" }
  | { type: "category"; category: CategoryId }
  | { type: "provider"; providerId: string };

interface AISettingsPanelProps {
  onCloseSettings: () => void;
  onEditAgent: (agent: Agent) => void;
  onCreateAgent: () => void;
  initialCategory?: "providers" | "usage";
}

interface CategoryMeta {
  id: CategoryId;
  labelKey: string;
  descriptionKey: string;
  keywords: string;
  icon: React.ReactNode;
}

export const AISettingsPanel: React.FC<AISettingsPanelProps> = ({
  onCloseSettings,
  onEditAgent,
  onCreateAgent,
  initialCategory,
}) => {
  const { t } = useTranslation();
  const [history, setHistory] = useState<SettingsView[]>(() =>
    initialCategory
      ? [{ type: "category", category: initialCategory }]
      : [{ type: "home" }],
  );
  const [query, setQuery] = useState("");
  const { provider, providerConfigs, keyStatus, legacySecrets } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      keyStatus: state.keyStatus,
      legacySecrets: state.legacySecrets,
    })),
  );

  const currentView = history[history.length - 1];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const viewKey =
    currentView.type === "category"
      ? `category:${currentView.category}`
      : currentView.type === "provider"
        ? `provider:${currentView.providerId}`
        : "home";

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [viewKey]);

  const categories = useMemo<CategoryMeta[]>(
    () => [
      {
        id: "providers",
        labelKey: "ai.settings.categories.providers",
        descriptionKey: "ai.settings.categories.providersDesc",
        keywords: "providers provider api key models πάροχοι πάροχος κλειδί μοντέλα",
        icon: <IconPlugConnected size={15} aria-hidden="true" />,
      },
      {
        id: "model",
        labelKey: "ai.settings.categories.model",
        descriptionKey: "ai.settings.categories.modelDesc",
        keywords: "model effort thinking reasoning context tokens μοντέλο effort thinking context",
        icon: <IconAdjustments size={15} aria-hidden="true" />,
      },
      {
        id: "usage",
        labelKey: "ai.settings.categories.usage",
        descriptionKey: "ai.settings.categories.usageDesc",
        keywords: "usage stats tokens cost balance quota χρήση στατιστικά κόστος υπόλοιπο tokens",
        icon: <IconGauge size={15} aria-hidden="true" />,
      },
      {
        id: "agents",
        labelKey: "ai.settings.categories.agents",
        descriptionKey: "ai.settings.categories.agentsDesc",
        keywords: "agents assistant personas βοηθοί agents",
        icon: <IconUsers size={15} aria-hidden="true" />,
      },
      {
        id: "skills",
        labelKey: "ai.settings.categories.skills",
        descriptionKey: "ai.settings.categories.skillsDesc",
        keywords: "skills commands slash skills εντολές commands .agents",
        icon: <IconCommand size={15} aria-hidden="true" />,
      },
      {
        id: "knowledge",
        labelKey: "ai.settings.categories.knowledge",
        descriptionKey: "ai.settings.categories.knowledgeDesc",
        keywords: "knowledge base embeddings indexing βάση γνώσης ευρετηρίαση",
        icon: <IconDatabase size={15} aria-hidden="true" />,
      },
      {
        id: "privacy",
        labelKey: "ai.settings.categories.privacy",
        descriptionKey: "ai.settings.categories.privacyDesc",
        keywords: "privacy data keys security απόρρητο δεδομένα ασφάλεια κλειδιά",
        icon: <IconShieldLock size={15} aria-hidden="true" />,
      },
      {
        id: "developers",
        labelKey: "ai.settings.categories.developers",
        descriptionKey: "ai.settings.categories.developersDesc",
        keywords: "developers debug mock προγραμματιστές",
        icon: <IconCode size={15} aria-hidden="true" />,
      },
    ],
    [],
  );

  const activeDefinition = getProviderDefinition(provider);
  const activeConfig = providerConfigs[provider];
  const activeName = activeDefinition
    ? getProviderDisplayName(activeDefinition, t, activeConfig)
    : provider;
  const activeModel =
    activeDefinition?.protocol === "mock"
      ? t("ai.settings.mockModeLabel")
      : activeConfig?.model?.trim() ||
        activeDefinition?.defaultModel?.trim() ||
        t("ai.settings.notConfigured");
  const hasLegacyKey =
    (provider === "openai" && Boolean(legacySecrets?.openaiKey)) ||
    (provider === "gemini" && Boolean(legacySecrets?.geminiKey));
  const activeHasKey = Boolean(keyStatus[provider]) || hasLegacyKey;
  const activeReady =
    provider === "mock" ||
    Boolean(activeDefinition && !providerRequiresKey(activeDefinition)) ||
    activeHasKey;

  const pushView = (view: SettingsView) => {
    setHistory((prev) => [...prev, view]);
    setQuery("");
  };

  const handleBack = () => {
    if (history.length <= 1) {
      onCloseSettings();
      return;
    }
    setHistory((prev) => prev.slice(0, -1));
  };

  const normalizedQuery = query.trim().toLowerCase();
  const matchingCategories = categories.filter((category) => {
    if (!normalizedQuery) return true;
    const label = t(category.labelKey).toLowerCase();
    const description = t(category.descriptionKey).toLowerCase();
    return (
      label.includes(normalizedQuery) ||
      description.includes(normalizedQuery) ||
      category.keywords.toLowerCase().includes(normalizedQuery)
    );
  });
  const matchingProviders = normalizedQuery
    ? PROVIDER_DEFINITIONS.filter((definition) =>
        matchesProviderSearch(definition, normalizedQuery),
      )
    : [];

  const header = (() => {
    if (currentView.type === "home") {
      return {
        title: t("ai.settings.title"),
        subtitle: t("ai.settings.subtitle"),
      };
    }
    if (currentView.type === "provider") {
      const definition = getProviderDefinition(currentView.providerId);
      const config = providerConfigs[currentView.providerId];
      return {
        title: definition
          ? getProviderDisplayName(definition, t, config)
          : currentView.providerId,
        subtitle: t("ai.settings.providerDetail.headerSubtitle"),
      };
    }
    const category = categories.find((c) => c.id === currentView.category);
    return {
      title: category ? t(category.labelKey) : t("ai.settings.title"),
      subtitle: category ? t(category.descriptionKey) : "",
    };
  })();

  const renderHome = () => (
    <>
      <TextInput
        className={styles.searchField}
        size="xs"
        radius="md"
        leftSection={<IconSearch size={14} aria-hidden="true" />}
        placeholder={t("ai.settings.searchPlaceholder")}
        aria-label={t("ai.settings.searchPlaceholder")}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />

      {!normalizedQuery && activeDefinition && (
        <div className={styles.heroCard}>
          <div className={styles.heroTop}>
            <span className={styles.heroIcon}>
              <ProviderIcon providerId={provider} size={17} />
            </span>
            <div className={styles.heroText}>
              <span className={styles.heroTitle}>{activeName}</span>
              <span className={styles.heroSubtitle}>{activeModel}</span>
            </div>
            <span
              className={`${styles.badge} ${
                activeReady ? styles.badgeAccent : ""
              }`}
            >
              {activeReady
                ? t("ai.settings.providerDetail.status.ready")
                : t("ai.settings.providerDetail.status.noKey")}
            </span>
          </div>
          <div className={styles.heroFooter}>
            <span className={styles.fieldHint}>
              {t("ai.settings.activeProvider")}
            </span>
            <Button
              size="compact-xs"
              variant="light"
              onClick={() => pushView({ type: "category", category: "providers" })}
            >
              {t("ai.settings.changeProvider")}
            </Button>
          </div>
        </div>
      )}

      {matchingCategories.length > 0 && (
        <div className={styles.menuList}>
          {normalizedQuery && (
            <h3 className={styles.sectionLabel}>
              {t("ai.settings.searchSettings")}
            </h3>
          )}
          {matchingCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={styles.menuRow}
              onClick={() =>
                pushView({ type: "category", category: category.id })
              }
            >
              <span className={styles.menuIcon}>{category.icon}</span>
              <span className={styles.menuText}>
                <span className={styles.menuTitle}>{t(category.labelKey)}</span>
                <span className={styles.menuDesc}>
                  {t(category.descriptionKey)}
                </span>
              </span>
              <IconChevronRight
                size={15}
                className={styles.menuChevron}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      )}

      {matchingProviders.length > 0 && (
        <div className={styles.providerGroup}>
          <h3 className={styles.sectionLabel}>
            {t("ai.settings.searchProviders")}
          </h3>
          {matchingProviders.map((definition) => {
            const config = providerConfigs[definition.id];
            const name = getProviderDisplayName(definition, t, config);
            const description = t(definition.descriptionKey);
            return (
              <button
                key={definition.id}
                type="button"
                className={styles.providerRow}
                onClick={() =>
                  pushView({ type: "provider", providerId: definition.id })
                }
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
                    {t(definition.descriptionKey)}
                  </span>
                </span>
                <span className={styles.providerRowStatus}>
                  <IconChevronRight size={13} aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {normalizedQuery &&
        matchingCategories.length === 0 &&
        matchingProviders.length === 0 && (
          <div className={styles.emptyState}>
            {t("ai.settings.searchNoResults")}
          </div>
        )}
    </>
  );

  const renderContent = () => {
    if (currentView.type === "home") return renderHome();

    if (currentView.type === "provider") {
      return (
        <ProviderDetail
          key={currentView.providerId}
          providerId={currentView.providerId}
        />
      );
    }

    switch (currentView.category) {
      case "providers":
        return (
          <ProviderBrowser
            onSelectProvider={(providerId) =>
              pushView({ type: "provider", providerId })
            }
          />
        );
      case "model":
        return <ModelBehaviorSettings />;
      case "usage":
        return <UsageStatsSettings />;
      case "agents":
        return (
          <AgentsSettings
            onEditAgent={onEditAgent}
            onCreateAgent={onCreateAgent}
          />
        );
      case "skills":
        return <SkillsCommandsSettings />;
      case "knowledge":
        return <KnowledgeSettings />;
      case "privacy":
        return <PrivacySettings />;
      case "developers":
        return <DeveloperSettings />;
      default:
        return null;
    }
  };

  return (
    <div className={styles.settingsRoot}>
      <div className={styles.settingsHeader}>
        <ActionIcon
          variant="subtle"
          size="sm"
          className={styles.headerButton}
          onClick={handleBack}
          aria-label={t("ai.back")}
        >
          <IconArrowLeft size={16} />
        </ActionIcon>
        <div className={styles.settingsTitleWrap}>
          <span className={styles.settingsTitle}>{header.title}</span>
          <span className={styles.settingsSubtitle}>{header.subtitle}</span>
        </div>
      </div>
      <div ref={scrollRef} className={styles.settingsScroll}>{renderContent()}</div>
    </div>
  );
};
