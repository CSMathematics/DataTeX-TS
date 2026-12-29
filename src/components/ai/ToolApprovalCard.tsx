import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, ScrollArea } from "@mantine/core";
import {
  IconCheck,
  IconShieldCheck,
  IconX,
} from "@tabler/icons-react";
import {
  useAIApprovalStore,
  type PendingToolApproval,
  type ResolvedToolApproval,
} from "../../stores/aiApprovalStore";
import { buildLineDiff } from "../../services/ai/toolUtils";
import styles from "./ChatPanel.module.css";

interface ToolApprovalCardProps {
  approval: PendingToolApproval;
}

const TOOL_BADGE_COLOR = (tool: string): string => {
  if (tool === "invoke_app_command" || tool === "invoke_app_action") {
    return "orange";
  }
  if (tool === "delete_resource" || tool === "delete_collection") {
    return "red";
  }
  return "blue";
};

export const ToolApprovalCard: React.FC<ToolApprovalCardProps> = ({
  approval,
}) => {
  const { t } = useTranslation();
  const approve = useAIApprovalStore((state) => state.approve);
  const reject = useAIApprovalStore((state) => state.reject);

  const diffText = useMemo(() => {
    if (!approval.diff) return null;
    return buildLineDiff(approval.diff.before, approval.diff.after);
  }, [approval.diff]);

  return (
    <div
      className={styles.approvalCard}
      role="group"
      aria-label={t("ai.approval.title", {
        defaultValue: "Approve AI action",
      })}
      data-approval-id={approval.id}
      data-tool={approval.tool}
    >
      <div className={styles.approvalHeader}>
        <span className={styles.approvalIcon} aria-hidden="true">
          <IconShieldCheck size={14} />
        </span>
        <div className={styles.approvalHeading}>
          <div className={styles.approvalTitle}>
            {approval.title ||
              t("ai.approval.title", { defaultValue: "Approve AI action" })}
          </div>
          <div className={styles.approvalSummary}>{approval.summary}</div>
        </div>
        <Badge
          size="xs"
          variant="light"
          color={TOOL_BADGE_COLOR(approval.tool)}
        >
          {approval.tool}
        </Badge>
      </div>

      {approval.details && approval.details.length > 0 && (
        <div className={styles.approvalDetails}>
          {approval.details.map((detail, index) => (
            <div
              key={`${detail.label}-${index}`}
              className={styles.approvalDetail}
            >
              <span className={styles.approvalDetailLabel}>
                {detail.label}
              </span>
              <span className={styles.approvalDetailValue}>
                {detail.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {approval.diff && (
        <div className={styles.approvalDiffBlock}>
          <div className={styles.approvalDiffLabel}>
            {approval.diff.isNew
              ? t("ai.approval.newFile", {
                  path: approval.diff.path,
                  defaultValue: "New file: {{path}}",
                })
              : t("ai.approval.diff", {
                  path: approval.diff.path,
                  defaultValue: "Changes: {{path}}",
                })}
          </div>
          <ScrollArea
            h={260}
            type="auto"
            className={styles.approvalDiffScroll}
          >
            <pre className={styles.approvalDiff}>
              {diffText ?? approval.diff.after.slice(0, 6000)}
            </pre>
          </ScrollArea>
        </div>
      )}

      <div className={styles.approvalActions}>
        <Button
          size="xs"
          variant="default"
          onClick={() => reject(approval.id)}
        >
          {t("ai.approval.reject", { defaultValue: "Reject" })}
        </Button>
        <Button
          size="xs"
          color="var(--app-success)"
          onClick={() => approve(approval.id)}
        >
          {t("ai.approval.approve", { defaultValue: "Approve" })}
        </Button>
      </div>
    </div>
  );
};

interface ToolApprovalResolvedRowProps {
  approval: ResolvedToolApproval;
}

export const ToolApprovalResolvedRow: React.FC<
  ToolApprovalResolvedRowProps
> = ({ approval }) => {
  const { t } = useTranslation();
  const approved = approval.status === "approved";
  return (
    <div
      className={styles.approvalResolved}
      data-status={approval.status}
      data-tool={approval.tool}
    >
      <span className={styles.approvalResolvedIcon} aria-hidden="true">
        {approved ? <IconCheck size={12} /> : <IconX size={12} />}
      </span>
      <span className={styles.approvalResolvedText}>
        {t(
          approved
            ? "ai.approval.approvedAction"
            : "ai.approval.rejectedAction",
          {
            title: approval.title,
            defaultValue: approved
              ? "Approved: {{title}}"
              : "Rejected: {{title}}",
          },
        )}
      </span>
      <span className={styles.approvalResolvedTool}>{approval.tool}</span>
    </div>
  );
};
