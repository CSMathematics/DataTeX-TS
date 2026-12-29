import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Group, Modal, Text } from "@mantine/core";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import {
  getProviderDefinition,
  getProviderDisplayName,
} from "../../../services/aiProviders";
import {
  dateKey,
  EMPTY_USAGE_AGGREGATE,
  formatTokenCount,
  formatUsd,
  splitUsageBucketKey,
  UsageAggregate,
  UsageInfo,
} from "../../../services/aiUsage";
import {
  getProviderQuota,
  ProviderQuota,
} from "../../../services/providerService";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { ProviderIcon } from "./ProviderIcon";
import styles from "./AISettingsPanel.module.css";

type StatsPeriod = "7d" | "30d" | "all";

interface ModelUsageRow {
  providerId: string;
  modelId: string;
  aggregate: UsageAggregate;
}

function sumAggregates(
  target: UsageAggregate,
  source: UsageAggregate,
): UsageAggregate {
  return {
    requests: target.requests + source.requests,
    promptTokens: target.promptTokens + source.promptTokens,
    completionTokens: target.completionTokens + source.completionTokens,
    reasoningTokens: target.reasoningTokens + source.reasoningTokens,
    cachedTokens: target.cachedTokens + source.cachedTokens,
    totalTokens: target.totalTokens + source.totalTokens,
    costUsd: target.costUsd + source.costUsd,
    totalLatencyMs: target.totalLatencyMs + source.totalLatencyMs,
  };
}

function formatQuotaAmount(amount: number, currency?: string | null): string {
  const code = (currency ?? "USD").toUpperCase();
  if (code === "USD") return formatUsd(amount);
  return `${amount.toFixed(2)} ${code}`;
}

export const UsageStatsSettings: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    provider,
    providerConfigs,
    usageDaily,
    conversations,
    clearUsageHistory,
  } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      usageDaily: state.usageDaily,
      conversations: state.conversations,
      clearUsageHistory: state.clearUsageHistory,
    })),
  );

  const [period, setPeriod] = useState<StatsPeriod>("30d");
  const [quota, setQuota] = useState<ProviderQuota | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaFetchedAt, setQuotaFetchedAt] = useState<number | null>(null);
  const [clearOpen, setClearOpen] = useState(false);

  const activeDefinition = getProviderDefinition(provider);
  const activeConfig = providerConfigs[provider];
  const activeProviderName = activeDefinition
    ? getProviderDisplayName(activeDefinition, t, activeConfig)
    : provider;

  const { rows, totals } = useMemo(() => {
    const days = period === "7d" ? 7 : period === "30d" ? 30 : 0;
    const cutoff = days
      ? dateKey(new Date(Date.now() - (days - 1) * 86_400_000))
      : "";
    const grouped = new Map<string, UsageAggregate>();

    for (const [key, aggregate] of Object.entries(usageDaily)) {
      const { date, providerId, modelId } = splitUsageBucketKey(key);
      if (cutoff && date < cutoff) continue;
      const rowKey = `${providerId}::${modelId}`;
      grouped.set(
        rowKey,
        sumAggregates(grouped.get(rowKey) ?? { ...EMPTY_USAGE_AGGREGATE }, aggregate),
      );
    }

    const nextRows: ModelUsageRow[] = Array.from(grouped.entries())
      .map(([rowKey, aggregate]) => {
        const [providerId, modelId] = rowKey.split("::");
        return {
          providerId: providerId ?? "",
          modelId: modelId ?? "",
          aggregate,
        };
      })
      .sort((a, b) => b.aggregate.totalTokens - a.aggregate.totalTokens);

    const nextTotals = nextRows.reduce(
      (acc, row) => sumAggregates(acc, row.aggregate),
      { ...EMPTY_USAGE_AGGREGATE },
    );
    return { rows: nextRows, totals: nextTotals };
  }, [usageDaily, period]);

  const latestRateLimits = useMemo(() => {
    let found: {
      usage: UsageInfo;
      providerId?: string;
      modelId?: string;
      createdAt: number;
    } | null = null;
    for (const conversation of conversations) {
      for (const message of conversation.messages) {
        const usage = message.usage;
        if (!usage) continue;
        const hasLimits =
          usage.rateLimitRemainingTokens !== undefined &&
          usage.rateLimitRemainingTokens !== null ||
          (usage.rateLimitRemainingRequests !== undefined &&
            usage.rateLimitRemainingRequests !== null) ||
          Boolean(usage.rateLimitReset);
        if (!hasLimits) continue;
        const createdAt = message.createdAt ?? 0;
        if (!found || createdAt >= found.createdAt) {
          found = {
            usage,
            providerId: message.providerId,
            modelId: message.modelId,
            createdAt,
          };
        }
      }
    }
    return found;
  }, [conversations]);

  const handleCheckQuota = async () => {
    setQuotaLoading(true);
    const result = await getProviderQuota(provider);
    setQuota(result);
    setQuotaFetchedAt(Date.now());
    setQuotaLoading(false);
  };

  const avgLatency =
    totals.requests > 0 ? totals.totalLatencyMs / totals.requests : 0;

  return (
    <div className={styles.formStack}>
      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.usage.statsTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.usage.statsHint")}
            </p>
          </div>
        </div>

        <div className={styles.pillGroup} role="group" aria-label={t("ai.settings.usage.period")}>
          {(["7d", "30d", "all"] as StatsPeriod[]).map((option) => (
            <button
              key={option}
              type="button"
              className={`${styles.pillButton} ${
                period === option ? styles.pillButtonActive : ""
              }`}
              onClick={() => setPeriod(option)}
              aria-pressed={period === option}
            >
              {t(`ai.settings.usage.periods.${option}`)}
            </button>
          ))}
        </div>

        <div className={styles.statsGrid}>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.requests")}
            </span>
            <span className={styles.statValue}>{totals.requests}</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.totalTokens")}
            </span>
            <span className={styles.statValue}>
              {formatTokenCount(totals.totalTokens)}
            </span>
            <span className={styles.statSub}>
              {formatTokenCount(totals.promptTokens)} in ·{" "}
              {formatTokenCount(totals.completionTokens)} out
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.estimatedCost")}
            </span>
            <span className={styles.statValue}>
              {totals.costUsd > 0 ? `~${formatUsd(totals.costUsd)}` : "—"}
            </span>
            <span className={styles.statSub}>
              {t("ai.settings.usage.costHint")}
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>
              {t("ai.settings.usage.avgLatency")}
            </span>
            <span className={styles.statValue}>
              {totals.requests > 0 ? `${(avgLatency / 1000).toFixed(1)}s` : "—"}
            </span>
            {(totals.reasoningTokens > 0 || totals.cachedTokens > 0) && (
              <span className={styles.statSub}>
                {totals.reasoningTokens > 0
                  ? `${formatTokenCount(totals.reasoningTokens)} thinking`
                  : ""}
                {totals.reasoningTokens > 0 && totals.cachedTokens > 0
                  ? " · "
                  : ""}
                {totals.cachedTokens > 0
                  ? `${formatTokenCount(totals.cachedTokens)} cached`
                  : ""}
              </span>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <div className={styles.emptyAgents}>
            {t("ai.settings.usage.emptyStats")}
          </div>
        ) : (
          <div className={styles.breakdownList}>
            {rows.map((row) => {
              const definition = getProviderDefinition(row.providerId);
              const providerLabel = definition
                ? getProviderDisplayName(definition, t)
                : row.providerId;
              return (
                <div
                  key={`${row.providerId}::${row.modelId}`}
                  className={styles.breakdownRow}
                >
                  <div className={styles.breakdownMain}>
                    <span className={styles.breakdownTitle}>
                      {row.modelId || providerLabel}
                    </span>
                    <span className={styles.breakdownMeta}>
                      {providerLabel} · {row.aggregate.requests} req ·{" "}
                      {formatTokenCount(row.aggregate.totalTokens)} tok
                    </span>
                  </div>
                  <span className={styles.breakdownValue}>
                    {row.aggregate.costUsd > 0
                      ? `~${formatUsd(row.aggregate.costUsd)}`
                      : "—"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <span className={styles.menuIcon}>
            <ProviderIcon providerId={provider} size={15} />
          </span>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.usage.accountTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {activeProviderName}
              {activeConfig?.model ? ` · ${activeConfig.model}` : ""}
            </p>
          </div>
        </div>

        <Button
          size="xs"
          variant="light"
          leftSection={<IconRefresh size={13} />}
          loading={quotaLoading}
          onClick={() => void handleCheckQuota()}
        >
          {t("ai.settings.usage.checkBalance")}
        </Button>

        {quota && (
          <>
            {quota.available && quota.balance !== undefined && quota.balance !== null ? (
              <div className={styles.statusLine}>
                <IconCircleCheck
                  size={14}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
                <div>
                  <div className={styles.quotaBalance}>
                    {formatQuotaAmount(quota.balance, quota.currency)}
                  </div>
                  <div className={styles.quotaMeta}>
                    {t("ai.settings.usage.balanceLabel")}
                    {quota.total !== undefined && quota.total !== null
                      ? ` · ${t("ai.settings.usage.totalLabel")}: ${formatQuotaAmount(
                          quota.total,
                          quota.currency,
                        )}`
                      : ""}
                    {quota.used !== undefined && quota.used !== null
                      ? ` · ${t("ai.settings.usage.usedLabel")}: ${formatQuotaAmount(
                          quota.used,
                          quota.currency,
                        )}`
                      : ""}
                  </div>
                </div>
              </div>
            ) : (
              <div className={`${styles.statusLine} ${styles.statusWarning}`}>
                <IconAlertTriangle
                  size={13}
                  className={styles.statusIcon}
                  aria-hidden="true"
                />
                <span>
                  {t("ai.settings.usage.balanceUnavailable")}
                  {quota.message ? ` (${quota.message})` : ""}
                </span>
              </div>
            )}
            {quotaFetchedAt && (
              <span className={styles.quotaMeta}>
                {t("ai.settings.usage.fetchedAt", {
                  time: new Date(quotaFetchedAt).toLocaleTimeString(
                    i18n.language || "en",
                    { hour: "2-digit", minute: "2-digit" },
                  ),
                })}
              </span>
            )}
          </>
        )}

        {latestRateLimits && (
          <div className={styles.statusLine}>
            <div>
              <div className={styles.fieldLabel}>
                {t("ai.settings.usage.rateLimitsTitle")}
              </div>
              <div className={styles.quotaMeta}>
                {t("ai.settings.usage.rateLimitsHint")}
                {latestRateLimits.modelId
                  ? ` · ${latestRateLimits.modelId}`
                  : ""}
              </div>
              <div className={styles.popoverRows}>
                {latestRateLimits.usage.rateLimitRemainingTokens !== undefined &&
                  latestRateLimits.usage.rateLimitRemainingTokens !== null && (
                    <div className={styles.popoverRow}>
                      <span className={styles.popoverLabel}>
                        {t("ai.settings.usage.remainingTokens")}
                      </span>
                      <span className={styles.popoverValue}>
                        {formatTokenCount(
                          latestRateLimits.usage.rateLimitRemainingTokens,
                        )}
                      </span>
                    </div>
                  )}
                {latestRateLimits.usage.rateLimitRemainingRequests !==
                  undefined &&
                  latestRateLimits.usage.rateLimitRemainingRequests !== null && (
                    <div className={styles.popoverRow}>
                      <span className={styles.popoverLabel}>
                        {t("ai.settings.usage.remainingRequests")}
                      </span>
                      <span className={styles.popoverValue}>
                        {latestRateLimits.usage.rateLimitRemainingRequests}
                      </span>
                    </div>
                  )}
                {latestRateLimits.usage.rateLimitReset && (
                  <div className={styles.popoverRow}>
                    <span className={styles.popoverLabel}>
                      {t("ai.settings.usage.resetIn")}
                    </span>
                    <span className={styles.popoverValue}>
                      {latestRateLimits.usage.rateLimitReset}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <span className={styles.quotaMeta}>
          {t("ai.settings.usage.balanceNote")}
        </span>
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.usage.dataTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.usage.dataHint")}
            </p>
          </div>
        </div>
        <Button
          size="xs"
          variant="light"
          color="var(--app-danger)"
          leftSection={<IconTrash size={13} />}
          disabled={Object.keys(usageDaily).length === 0}
          onClick={() => setClearOpen(true)}
        >
          {t("ai.settings.usage.clearStats")}
        </Button>
      </div>

      <Modal
        opened={clearOpen}
        onClose={() => setClearOpen(false)}
        title={t("ai.settings.usage.clearTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.settings.usage.clearMessage")}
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
              clearUsageHistory();
              setClearOpen(false);
            }}
          >
            {t("ai.settings.usage.clearAction")}
          </Button>
        </Group>
      </Modal>
    </div>
  );
};
