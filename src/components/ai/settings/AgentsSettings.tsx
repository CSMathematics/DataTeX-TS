import React from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Button, Group, Tooltip } from "@mantine/core";
import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { Agent } from "../../../services/agentService";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import styles from "./AISettingsPanel.module.css";

interface AgentsSettingsProps {
  onEditAgent: (agent: Agent) => void;
  onCreateAgent: () => void;
}

export const AgentsSettings: React.FC<AgentsSettingsProps> = ({
  onEditAgent,
  onCreateAgent,
}) => {
  const { t } = useTranslation();
  const { builtInAgents, agents, deleteAgent } = useAIStore(
    useShallow((state) => ({
      builtInAgents: state.builtInAgents,
      agents: state.agents,
      deleteAgent: state.deleteAgent,
    })),
  );

  return (
    <>
      <section className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <div className={styles.sectionTitleRow}>
              <h2 className={styles.sectionTitle}>
                {t("ai.settings.builtInAgents")}
              </h2>
              <span className={styles.countBadge}>{builtInAgents.length}</span>
            </div>
          </div>
        </div>
        <div className={styles.agentList}>
          {builtInAgents.map((agent) => (
            <div key={agent.id} className={styles.agentRow}>
              <div className={styles.agentText}>
                <span className={styles.agentNameRow}>
                  <span className={styles.agentName}>{agent.name}</span>
                  <span className={styles.agentBadge}>
                    {t("ai.settings.builtInBadge")}
                  </span>
                </span>
                <span className={styles.agentDesc}>{agent.description}</span>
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
                {t("ai.settings.customAgents")}
              </h2>
              <span className={styles.countBadge}>{agents.length}</span>
            </div>
          </div>
        </div>
        <div className={styles.agentList}>
          {agents.length === 0 && (
            <div className={styles.emptyAgents}>
              {t("ai.settings.noCustomAgents")}
            </div>
          )}
          {agents.map((agent) => (
            <div key={agent.id} className={styles.agentRow}>
              <div className={styles.agentText}>
                <span className={styles.agentNameRow}>
                  <span className={styles.agentName}>{agent.name}</span>
                  <span className={styles.agentBadge}>
                    {t("ai.settings.customBadge")}
                  </span>
                </span>
                <span className={styles.agentDesc}>{agent.description}</span>
              </div>
              <Group gap={2} wrap="nowrap">
                <Tooltip label={t("ai.settings.editAgent")}>
                  <ActionIcon
                    variant="subtle"
                    size="sm"
                    className={styles.iconButton}
                    aria-label={t("ai.settings.editAgent")}
                    onClick={() => onEditAgent(agent)}
                  >
                    <IconPencil size={14} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={t("ai.settings.deleteAgent")}>
                  <ActionIcon
                    variant="subtle"
                    color="var(--app-danger)"
                    size="sm"
                    aria-label={t("ai.settings.deleteAgent")}
                    onClick={() => deleteAgent(agent.id)}
                  >
                    <IconTrash size={14} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </div>
          ))}
        </div>
        <Button
          variant="light"
          size="xs"
          fullWidth
          leftSection={<IconPlus size={14} />}
          onClick={onCreateAgent}
        >
          {t("ai.settings.createNewAgent")}
        </Button>
      </section>
    </>
  );
};
