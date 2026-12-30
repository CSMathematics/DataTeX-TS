import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Loader } from "@mantine/core";
import {
  IconCommand,
  IconFolder,
  IconRefresh,
  IconSparkles,
} from "@tabler/icons-react";
import { useShallow } from "zustand/react/shallow";
import { BUILT_IN_COMMANDS } from "../../../services/ai/builtInCommands";
import { useAIAssetsStore } from "../../../stores/aiAssetsStore";
import styles from "./AISettingsPanel.module.css";

export const SkillsCommandsSettings: React.FC = () => {
  const { t } = useTranslation();
  const {
    skills,
    commands,
    warnings,
    globalRoot,
    projectRoots,
    loading,
    error,
    refresh,
  } = useAIAssetsStore(
    useShallow((state) => ({
      skills: state.skills,
      commands: state.commands,
      warnings: state.warnings,
      globalRoot: state.globalRoot,
      projectRoots: state.projectRoots,
      loading: state.loading,
      error: state.error,
      refresh: state.refresh,
    })),
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const scopeLabel = (source: "project" | "global") =>
    source === "project"
      ? t("ai.settings.assets.sourceProject")
      : t("ai.settings.assets.sourceUser");
  const [showDuplicates, setShowDuplicates] = useState(false);
  const duplicateWarnings = warnings.filter(
    (warning) => warning.reason === "duplicate",
  );
  const otherWarnings = warnings.filter(
    (warning) => warning.reason !== "duplicate",
  );
  const warningLabel = (reason: string) =>
    reason === "empty"
      ? t("ai.settings.assets.warningEmpty")
      : t("ai.settings.assets.warningMissingName");
  const commandCount = BUILT_IN_COMMANDS.length + commands.length;

  return (
    <>
      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.assets.title")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.assets.hint")}
            </p>
          </div>
          <Button
            size="xs"
            variant="light"
            leftSection={
              loading ? (
                <Loader size={12} aria-hidden="true" />
              ) : (
                <IconRefresh size={13} />
              )
            }
            onClick={() => void refresh()}
            disabled={loading}
          >
            {t("ai.settings.assets.refresh")}
          </Button>
        </div>

        {error && (
          <div className={styles.notice}>
            <span>{t("ai.settings.assets.loadError", { message: error })}</span>
          </div>
        )}

        <div className={styles.assetLocations}>
          <div className={styles.assetLocationRow}>
            <IconFolder size={13} aria-hidden="true" />
            <div className={styles.assetLocationText}>
              <span className={styles.assetLocationTitle}>
                {t("ai.settings.assets.projectLocationTitle")}
              </span>
              <span className={styles.assetLocationPath}>
                {projectRoots.length > 0
                  ? projectRoots.join(" · ")
                  : t("ai.settings.assets.noProject")}
              </span>
              <span className={styles.assetLocationHint}>
                {t("ai.settings.assets.projectLocationHint")}
              </span>
            </div>
          </div>
          <div className={styles.assetLocationRow}>
            <IconFolder size={13} aria-hidden="true" />
            <div className={styles.assetLocationText}>
              <span className={styles.assetLocationTitle}>
                {t("ai.settings.assets.userLocationTitle")}
              </span>
              <span className={styles.assetLocationPath}>
                {globalRoot || t("ai.settings.assets.unknownPath")}
              </span>
              <span className={styles.assetLocationHint}>
                {t("ai.settings.assets.userLocationHint")}
              </span>
            </div>
          </div>
        </div>
      </section>

      {warnings.length > 0 && (
        <section className={styles.card}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeaderText}>
              <h2 className={styles.sectionTitle}>
                {t("ai.settings.assets.warnings")}
              </h2>
            </div>
            <span className={styles.countBadge}>{warnings.length}</span>
          </div>
          <div className={styles.agentList}>
            {otherWarnings.map((warning) => (
              <div
                key={`${warning.path}:${warning.reason}`}
                className={styles.agentRow}
              >
                <div className={styles.agentText}>
                  <span className={styles.agentDesc}>
                    {warningLabel(warning.reason)}
                  </span>
                  <span className={styles.assetPath}>{warning.path}</span>
                </div>
              </div>
            ))}
            {duplicateWarnings.length > 0 && (
              <div className={styles.agentRow}>
                <div className={styles.agentText}>
                  <span className={styles.agentDesc}>
                    {t("ai.settings.assets.duplicateSummary", {
                      count: duplicateWarnings.length,
                    })}
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => setShowDuplicates((value) => !value)}
                >
                  {t(
                    showDuplicates
                      ? "ai.settings.assets.duplicateHide"
                      : "ai.settings.assets.duplicateShow",
                  )}
                </Button>
              </div>
            )}
            {showDuplicates &&
              duplicateWarnings.map((warning) => (
                <div
                  key={`${warning.path}:${warning.reason}`}
                  className={styles.agentRow}
                >
                  <div className={styles.agentText}>
                    <span className={styles.assetPath}>{warning.path}</span>
                    {warning.duplicateOf && (
                      <span className={styles.assetPath}>
                        {t("ai.settings.assets.duplicateKept", {
                          path: warning.duplicateOf,
                        })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <div className={styles.sectionTitleRow}>
              <h2 className={styles.sectionTitle}>
                {t("ai.settings.assets.commands")}
              </h2>
              <span className={styles.countBadge}>{commandCount}</span>
            </div>
          </div>
        </div>
        <div className={styles.agentList}>
          {commands.length === 0 && (
            <div className={styles.emptyAgents}>
              {t("ai.settings.assets.noCustomCommands")}
            </div>
          )}
          {commands.map((command) => (
            <div key={command.id} className={styles.agentRow}>
              <div className={styles.agentText}>
                <span className={styles.agentNameRow}>
                  <span className={styles.assetName}>
                    <IconCommand size={12} aria-hidden="true" />/{command.id}
                  </span>
                  <span className={styles.agentBadge}>
                    {scopeLabel(command.source)}
                  </span>
                </span>
                {command.description && (
                  <span className={styles.agentDesc}>{command.description}</span>
                )}
                <span className={styles.assetPath}>{command.path}</span>
              </div>
            </div>
          ))}
          {BUILT_IN_COMMANDS.map((command) => (
            <div key={command.id} className={styles.agentRow}>
              <div className={styles.agentText}>
                <span className={styles.agentNameRow}>
                  <span className={styles.assetName}>
                    <IconCommand size={12} aria-hidden="true" />/{command.name}
                  </span>
                  <span className={styles.agentBadge}>
                    {t("ai.composer.suggestions.builtinBadge")}
                  </span>
                </span>
                <span className={styles.agentDesc}>
                  {t(command.descriptionKey)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <div className={styles.sectionTitleRow}>
              <h2 className={styles.sectionTitle}>
                {t("ai.settings.assets.skills")}
              </h2>
              <span className={styles.countBadge}>{skills.length}</span>
            </div>
          </div>
        </div>
        <div className={styles.agentList}>
          {skills.length === 0 && (
            <div className={styles.emptyAgents}>
              {t("ai.settings.assets.noSkills")}
            </div>
          )}
          {skills.map((skill) => (
            <div key={skill.id} className={styles.agentRow}>
              <div className={styles.agentText}>
                <span className={styles.agentNameRow}>
                  <span className={styles.assetName}>
                    <IconSparkles size={12} aria-hidden="true" />
                    {skill.name}
                  </span>
                  <span className={styles.agentBadge}>
                    {scopeLabel(skill.source)}
                  </span>
                </span>
                {skill.description && (
                  <span className={styles.agentDesc}>{skill.description}</span>
                )}
                <span className={styles.assetPath}>{skill.path}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};
