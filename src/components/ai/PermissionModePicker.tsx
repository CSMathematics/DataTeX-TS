import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover } from "@mantine/core";
import {
  IconCheck,
  IconChevronDown,
  IconListCheck,
  IconPencil,
  IconShieldCheck,
  IconShieldOff,
} from "@tabler/icons-react";
import {
  normalizePermissionMode,
  PERMISSION_MODES,
  type PermissionMode,
} from "../../services/ai/permissionPolicy";
import styles from "./ChatPanel.module.css";

const MODE_ICONS: Record<
  PermissionMode,
  React.ComponentType<{ size?: number; "aria-hidden"?: boolean | "true" }>
> = {
  plan: IconListCheck,
  ask: IconShieldCheck,
  "auto-edit": IconPencil,
  full: IconShieldOff,
};

const MODE_LABEL_KEYS: Record<PermissionMode, string> = {
  plan: "ai.permission.modes.plan.label",
  ask: "ai.permission.modes.ask.label",
  "auto-edit": "ai.permission.modes.auto-edit.label",
  full: "ai.permission.modes.full.label",
};

const MODE_DESCRIPTION_KEYS: Record<PermissionMode, string> = {
  plan: "ai.permission.modes.plan.description",
  ask: "ai.permission.modes.ask.description",
  "auto-edit": "ai.permission.modes.auto-edit.description",
  full: "ai.permission.modes.full.description",
};

const MODE_CHIP_CLASS: Record<PermissionMode, string> = {
  plan: styles.permissionChipPlan || "",
  ask: "",
  "auto-edit": styles.permissionChipAutoEdit || "",
  full: styles.permissionChipFull || "",
};

interface PermissionModePickerProps {
  mode: PermissionMode;
  onChange: (mode: PermissionMode) => void;
  disabled?: boolean;
}

export const PermissionModePicker: React.FC<PermissionModePickerProps> = ({
  mode,
  onChange,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const current = normalizePermissionMode(mode);
  const CurrentIcon = MODE_ICONS[current];
  const currentLabel = t(MODE_LABEL_KEYS[current]);

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="top-start"
      offset={8}
      shadow="md"
      radius="md"
      withinPortal
      trapFocus={false}
    >
      <Popover.Target>
        <button
          type="button"
          className={`${styles.contextButton} ${styles.permissionChip} ${
            MODE_CHIP_CLASS[current]
          }`}
          aria-label={`${t("ai.permission.label")}: ${currentLabel}`}
          aria-haspopup="listbox"
          aria-expanded={opened}
          disabled={disabled}
          onClick={() => setOpened((value) => !value)}
        >
          <CurrentIcon size={12} aria-hidden="true" />
          <span className={styles.permissionChipLabel}>{currentLabel}</span>
          <IconChevronDown size={11} aria-hidden="true" />
        </button>
      </Popover.Target>

      <Popover.Dropdown
        className={styles.permissionDropdown}
        p={4}
        w={286}
        maw="calc(100vw - 24px)"
      >
        <div
          className={styles.permissionMenu}
          role="listbox"
          aria-label={t("ai.permission.label")}
        >
          {PERMISSION_MODES.map((id) => {
            const Icon = MODE_ICONS[id];
            const selected = id === current;
            const label = t(MODE_LABEL_KEYS[id]);
            const description = t(MODE_DESCRIPTION_KEYS[id]);
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={selected}
                data-mode={id}
                className={`${styles.permissionOption} ${
                  selected ? styles.permissionOptionSelected : ""
                } ${id === "full" ? styles.permissionOptionDanger : ""}`}
                onClick={() => {
                  onChange(id);
                  setOpened(false);
                }}
              >
                <span className={styles.permissionOptionIcon} aria-hidden="true">
                  <Icon size={14} />
                </span>
                <span className={styles.permissionOptionText}>
                  <span className={styles.permissionOptionLabel}>{label}</span>
                  <span className={styles.permissionOptionDescription}>
                    {description}
                  </span>
                </span>
                {selected && (
                  <IconCheck
                    size={14}
                    className={styles.permissionOptionCheck}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
};
