import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
} from "@mantine/core";
import { useAIApprovalStore } from "../../stores/aiApprovalStore";
import { buildLineDiff } from "../../services/ai/toolUtils";
import styles from "./ChatPanel.module.css";

export const AIToolApprovalModal: React.FC = () => {
  const { t } = useTranslation();
  const pending = useAIApprovalStore((state) => state.pending);
  const approve = useAIApprovalStore((state) => state.approve);
  const reject = useAIApprovalStore((state) => state.reject);

  const diffText = useMemo(() => {
    if (!pending?.diff) return null;
    return buildLineDiff(pending.diff.before, pending.diff.after);
  }, [pending]);

  return (
    <Modal
      opened={pending !== null}
      onClose={reject}
      centered
      size="lg"
      title={
        pending?.title ??
        t("ai.approval.title", { defaultValue: "Approve AI action" })
      }
      withinPortal
    >
      {pending && (
        <Stack gap="sm">
          <Group gap="xs" justify="space-between" wrap="nowrap">
            <Text size="sm">{pending.summary}</Text>
            <Badge variant="light" color={
              pending.tool === "invoke_app_command" ? "orange" : "blue"
            }>
              {pending.tool}
            </Badge>
          </Group>

          {pending.details && pending.details.length > 0 && (
            <Stack gap={4}>
              {pending.details.map((detail, index) => (
                <div key={`${detail.label}-${index}`}>
                  <Text size="xs" fw={600} c="dimmed">
                    {detail.label}
                  </Text>
                  <Text
                    size="xs"
                    style={{
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "var(--mantine-font-family-monospace)",
                    }}
                  >
                    {detail.value}
                  </Text>
                </div>
              ))}
            </Stack>
          )}

          {pending.diff && (
            <div>
              <Text size="xs" fw={600} c="dimmed" mb={4}>
                {pending.diff.isNew
                  ? t("ai.approval.newFile", {
                      path: pending.diff.path,
                      defaultValue: "New file: {{path}}",
                    })
                  : t("ai.approval.diff", {
                      path: pending.diff.path,
                      defaultValue: "Changes: {{path}}",
                    })}
              </Text>
              <ScrollArea h={300} type="auto" className={styles.approvalDiffScroll}>
                <pre className={styles.approvalDiff}>
                  {diffText ??
                    pending.diff.after.slice(0, 6000)}
                </pre>
              </ScrollArea>
            </div>
          )}

          <Group justify="flex-end" gap="xs" mt="xs">
            <Button variant="default" onClick={reject}>
              {t("ai.approval.reject", { defaultValue: "Reject" })}
            </Button>
            <Button color="var(--app-success)" onClick={approve}>
              {t("ai.approval.approve", { defaultValue: "Approve" })}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
};
