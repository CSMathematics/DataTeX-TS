import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActionIcon,
  Button,
  Drawer,
  Group,
  Modal,
  Select,
  Text,
  Tooltip,
} from "@mantine/core";
import {
  IconHistory,
  IconPlus,
  IconSettings,
  IconSparkles,
  IconTrash,
} from "@tabler/icons-react";
import { ChatPanel } from "./ChatPanel";
import { AgentEditor } from "./AgentEditor";
import { ConversationList } from "./ConversationList";
import { AISettingsPanel } from "./settings/AISettingsPanel";
import { useAIStore } from "../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { Agent } from "../../services/agentService";
import { initializeProviderKeys } from "../../services/providerService";
import styles from "./AISidebar.module.css";

interface AISidebarProps {
  onInsertCode: (code: string) => void;
  onClose: () => void;
}

export const AISidebar: React.FC<AISidebarProps> = ({
  onInsertCode,
  // onClose,
}) => {
  const { t } = useTranslation();
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialCategory, setSettingsInitialCategory] = useState<
    "providers" | "usage" | undefined
  >(undefined);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const {
    agents,
    builtInAgents,
    activeAgentId,
    setActiveAgent,
    activeConversation,
    createConversation,
    clearMessages,
  } = useAIStore(
    useShallow((state) => ({
      agents: state.agents,
      builtInAgents: state.builtInAgents,
      activeAgentId: state.activeAgentId,
      setActiveAgent: state.setActiveAgent,
      activeConversation: state.conversations.find(
        (c) => c.id === state.activeConversationId,
      ),
      createConversation: state.createConversation,
      clearMessages: state.clearMessages,
    })),
  );

  const onInsertCodeRef = useRef(onInsertCode);
  onInsertCodeRef.current = onInsertCode;
  const handleInsertCode = useCallback((code: string) => {
    onInsertCodeRef.current(code);
  }, []);
  const handleOpenSettings = useCallback(
    (target?: "providers" | "usage") => {
      setSettingsInitialCategory(target);
      setShowSettings(true);
    },
    [],
  );

  useEffect(() => {
    void initializeProviderKeys();
  }, []);

  const agentSelectValue = activeAgentId
    ? activeAgentId === "latex_expert"
      ? "builtin_latex_expert"
      : activeAgentId
    : "standard";

  const agentOptions = useMemo(
    () => [
      { value: "standard", label: t("ai.standardAssistant") },
      ...builtInAgents.map((a) => ({
        value: a.id,
        label: `${t("ai.agentPrefix")} ${a.name}`,
      })),
      ...agents.map((a) => ({
        value: a.id,
        label: `${t("ai.agentPrefix")} ${a.name}`,
      })),
    ],
    [builtInAgents, agents, t],
  );

  return (
    <>
      <AgentEditor
        opened={editorOpen}
        onClose={() => setEditorOpen(false)}
        agentToEdit={editingAgent}
      />

      <Drawer
        opened={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={t("ai.conversations")}
        padding="md"
        size="xs"
        position="left"
        withCloseButton
        overlayProps={{ backgroundOpacity: 0.5, blur: 4 }}
      >
        <ConversationList onClose={() => setDrawerOpen(false)} />
      </Drawer>

      <Modal
        opened={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title={t("ai.clearConfirmTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.clearConfirmMessage")}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            variant="default"
            onClick={() => setClearConfirmOpen(false)}
          >
            {t("ai.cancel")}
          </Button>
          <Button
            size="xs"
            color="var(--app-danger)"
            onClick={() => {
              clearMessages();
              setClearConfirmOpen(false);
            }}
          >
            {t("ai.clearAction")}
          </Button>
        </Group>
      </Modal>

      <div className={styles.panel}>
        {showSettings ? (
          <AISettingsPanel
            initialCategory={settingsInitialCategory}
            onCloseSettings={() => {
              setShowSettings(false);
              setSettingsInitialCategory(undefined);
            }}
            onEditAgent={(agent) => {
              setEditingAgent(agent);
              setEditorOpen(true);
            }}
            onCreateAgent={() => {
              setEditingAgent(null);
              setEditorOpen(true);
            }}
          />
        ) : (
          <div className={styles.chatShell}>
            <header className={styles.header}>
              <div className={styles.headerTop}>
                <div className={styles.brand}>
                  <span className={styles.brandIcon} aria-hidden="true">
                    <IconSparkles size={14} />
                  </span>
                  <span className={styles.brandTitle}>
                    {t("ai.assistantTitle")}
                  </span>
                  <span className={styles.sessionTitle}>
                    · {activeConversation?.title || t("ai.newChat")}
                  </span>
                </div>
                <Tooltip label={t("ai.settings.title")}>
                  <ActionIcon
                    variant="subtle"
                    color="var(--app-text-muted)"
                    size="sm"
                    className={styles.headerIconButton}
                    onClick={() => setShowSettings(true)}
                    aria-label={t("ai.settings.title")}
                  >
                    <IconSettings size={16} />
                  </ActionIcon>
                </Tooltip>
              </div>

              <div className={styles.headerActions}>
                <Select
                  className={styles.agentSelect}
                  data={agentOptions}
                  value={agentSelectValue}
                  onChange={(val) =>
                    setActiveAgent(val === "standard" ? null : val)
                  }
                  allowDeselect={false}
                  size="xs"
                  aria-label={t("ai.agentLabel")}
                />
                <Group gap={2} wrap="nowrap">
                  <Tooltip label={t("ai.viewHistory")}>
                    <ActionIcon
                      variant="subtle"
                      color="var(--app-text-muted)"
                      size="sm"
                      className={styles.headerIconButton}
                      onClick={() => setDrawerOpen(true)}
                      aria-label={t("ai.viewHistory")}
                    >
                      <IconHistory size={16} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("ai.newChatTooltip")}>
                    <ActionIcon
                      variant="subtle"
                      color="var(--app-text-muted)"
                      size="sm"
                      className={styles.headerIconButton}
                      onClick={() => createConversation()}
                      aria-label={t("ai.newChatTooltip")}
                    >
                      <IconPlus size={16} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("ai.clearChatTooltip")}>
                    <ActionIcon
                      variant="subtle"
                      color="var(--app-text-muted)"
                      size="sm"
                      className={styles.headerIconButton}
                      onClick={() => setClearConfirmOpen(true)}
                      aria-label={t("ai.clearChatTooltip")}
                      disabled={
                        !activeConversation ||
                        activeConversation.messages.length === 0
                      }
                    >
                      <IconTrash size={15} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </div>
            </header>

            <div className={styles.content}>
              <ChatPanel
                onInsertCode={handleInsertCode}
                onOpenSettings={handleOpenSettings}
                onRequestClear={() => setClearConfirmOpen(true)}
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
};
