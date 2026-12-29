import React from "react";
import { Badge, Tooltip, UnstyledButton, useComputedColorScheme, useMantineTheme } from "@mantine/core";
import { tagTextColor, tagBackgroundColor, tagBorderColor, hexToRgb, relativeLuminance } from "../../utils/tagColor";

interface TagChipProps {
  name: string;
  color?: string | null;
  size?: "xs" | "sm" | "md";
  onClick?: (event: React.MouseEvent) => void;
  onRemove?: (event: React.MouseEvent) => void;
}

export const TagChip: React.FC<TagChipProps> = ({
  name,
  color,
  size = "xs",
  onClick,
  onRemove,
}) => {
  const hex = color || "#868e96";
  const colorScheme = useComputedColorScheme("dark");
  const theme = useMantineTheme();
  const isDark = colorScheme === "dark";
  const appBg = theme.other?.appBg;
  const appBgRgb = typeof appBg === "string" ? hexToRgb(appBg) : null;
  const backgroundLuminance = appBgRgb
    ? relativeLuminance(appBgRgb.r, appBgRgb.g, appBgRgb.b)
    : undefined;

  const textColor = tagTextColor(hex, isDark, backgroundLuminance);
  const bgColor = tagBackgroundColor(hex);
  const borderColor = tagBorderColor(hex);

  return (
    <Tooltip label={name} position="top" withArrow>
      <Badge
        size={size}
        variant="light"
        radius="sm"
        onClick={
          onClick
            ? (event) => {
                event.stopPropagation();
                onClick(event);
              }
            : undefined
        }
        style={{
          backgroundColor: bgColor,
          color: textColor,
          border: `1px solid ${borderColor}`,
          cursor: onClick ? "pointer" : undefined,
          textTransform: "none",
          maxWidth: 180,
          minWidth: 0,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        rightSection={
          onRemove ? (
            <UnstyledButton
              aria-label={`Remove ${name}`}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(event);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 18,
                height: 18,
                borderRadius: 4,
                color: textColor,
                fontWeight: 700,
                lineHeight: 1,
                fontSize: 12,
              }}
            >
              ×
            </UnstyledButton>
          ) : undefined
        }
      >
        {name}
      </Badge>
    </Tooltip>
  );
};