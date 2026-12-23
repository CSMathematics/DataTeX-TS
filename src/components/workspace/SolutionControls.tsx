import { ActionIcon, Button, Tooltip } from "@mantine/core";
import { IconDoorExit, IconLock, IconLockOpen, IconPencilPlus, IconDeviceFloppy, IconPlayerPlay, IconPlayerStop } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import styles from "./WorkspaceLayout.module.css";

export function SolutionToggle({ active, onClick, shortcut }: { active: boolean; onClick: () => void; shortcut?: string }) {
  const { t } = useTranslation();
  const label = t(active ? "solution.exit" : "solution.enter");
  return (
    <Tooltip label={shortcut ? `${label} (${shortcut})` : label}>
      <Button size="compact-xs" variant={active ? "filled" : "light"} onClick={onClick}
        aria-label={label} aria-pressed={active} className={styles.mode}
        leftSection={active ? <IconDoorExit size={15} /> : <IconPencilPlus size={15} />}>
        {t(active ? "solution.leave" : "solution.mode")}
      </Button>
    </Tooltip>
  );
}

export function SourceLock({ locked, onClick }: { locked: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  const label = t(locked ? "solution.unlock" : "solution.lock");
  return (
    <Tooltip label={label}>
      <ActionIcon size={24} variant={locked ? "light" : "subtle"} color={locked ? "blue" : "gray"}
        aria-label={label} aria-pressed={locked} onClick={onClick}>
        {locked ? <IconLock size={15} /> : <IconLockOpen size={15} />}
      </ActionIcon>
    </Tooltip>
  );
}

export function DraftActions({ save, compile, stop, busy, finalized, missing }: {
  save?: () => void;
  compile: () => void;
  stop: () => void;
  busy: boolean;
  finalized?: boolean;
  missing?: boolean;
}) {
  const { t } = useTranslation();
  const action = t(busy ? "solution.stop" : "solution.compile");
  return (
    <>
      <span className={styles.draft} title={t(finalized ? "solution.reopen" : "solution.local")}>
        {t(missing ? "solution.missing" : finalized ? "solution.final" : "solution.draft")}
      </span>
      <Tooltip label={t("solution.save")}>
        <ActionIcon size={24} variant="subtle" color="var(--app-text-muted)" disabled={!save || finalized || missing}
          aria-label={t("solution.save")} onClick={save}>
          <IconDeviceFloppy size={15} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={action}>
        <ActionIcon size={24} variant="light" color={busy ? "red" : "blue"} disabled={(!save || missing) && !busy}
          aria-label={action} onClick={busy ? stop : compile}>
          {busy ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
        </ActionIcon>
      </Tooltip>
    </>
  );
}
