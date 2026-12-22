import React from "react";
import { Box, Text } from "@mantine/core";
import type { CompiledTheme } from "../../themes/theme-compiler";

interface ThemePreviewProps {
  theme: CompiledTheme;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
  selected?: boolean;
  onClick?: () => void;
}

/** Small preview card showing theme accent and surface colors */
export const ThemePreview: React.FC<ThemePreviewProps> = ({
  theme,
  size = "md",
  selected = false,
  onClick,
}) => {
  const sizes = {
    sm: { width: 80, height: 50, radius: "xs", fontSize: "xs" },
    md: { width: 140, height: 80, radius: "sm", fontSize: "sm" },
    lg: { width: 200, height: 110, radius: "md", fontSize: "md" },
  };
  const s = sizes[size];

  // Create a mini app chrome preview using the theme's CSS variables
  const previewStyle: React.CSSProperties = {
    width: s.width,
    height: s.height,
    borderRadius: `var(--mantine-radius-${s.radius})`,
    backgroundColor: `var(--app-bg)`,
    border: selected ? `2px solid var(--app-accent-color)` : `1px solid var(--app-border)`,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    cursor: onClick ? "pointer" : "default",
    transition: "border-color 150ms ease, box-shadow 150ms ease",
    boxShadow: selected ? "0 0 0 2px var(--app-accent-color-dimmed)" : "none",
  };

  return (
    <Box
      onClick={onClick}
      style={{ ...theme.cssVariables, ...previewStyle } as React.CSSProperties}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {/* Header bar */}
      <Box
        style={{
          height: "24%",
          backgroundColor: `var(--app-header-bg)`,
          borderBottom: `1px solid var(--app-border)`,
          display: "flex",
          alignItems: "center",
          padding: "0 8px",
        }}
      >
        <Box
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            backgroundColor: `var(--app-accent-color)`,
            marginRight: 4,
            flexShrink: 0,
          }}
        />
        <Box
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            backgroundColor: `var(--app-border-strong)`,
            flexShrink: 0,
          }}
        />
      </Box>

      {/* Sidebar + main area */}
      <Box style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        {/* Sidebar */}
        <Box
          style={{
            width: "22%",
            backgroundColor: `var(--app-sidebar-bg)`,
            borderRight: `1px solid var(--app-border)`,
          }}
        />

        {/* Main content */}
        <Box style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          {/* Editor area */}
          <Box
            style={{
              flex: 1,
              backgroundColor: `var(--app-bg)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Box
              style={{
                width: "60%",
                height: "40%",
                backgroundColor: `var(--app-surface)`,
                border: `1px solid var(--app-border)`,
                borderRadius: "var(--mantine-radius-xs)",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <Box
                style={{
                  height: "24%",
                  backgroundColor: `var(--app-surface-raised)`,
                  borderBottom: `1px solid var(--app-border)`,
                  borderTopLeftRadius: "var(--mantine-radius-xs)",
                  borderTopRightRadius: "var(--mantine-radius-xs)",
                  display: "flex",
                  alignItems: "center",
                  padding: "0 6px",
                }}
              >
                <Box
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    backgroundColor: `var(--app-accent-color)`,
                    marginRight: 3,
                  }}
                />
              </Box>
              <Box style={{ flex: 1, padding: 4 }}>
                <Box
                  style={{
                    height: 4,
                    backgroundColor: `var(--app-text-muted)`,
                    borderRadius: 2,
                    marginBottom: 3,
                    width: "70%",
                    opacity: 0.6,
                  }}
                />
                <Box
                  style={{
                    height: 4,
                    backgroundColor: `var(--app-accent-color)`,
                    borderRadius: 2,
                    width: "45%",
                    opacity: 0.8,
                  }}
                />
              </Box>
            </Box>
          </Box>

          {/* Status bar */}
          <Box
            style={{
              height: "18%",
              backgroundColor: `var(--app-status-bar-bg)`,
              display: "flex",
              alignItems: "center",
              padding: "0 8px",
              color: `var(--app-status-bar-text)`,
              fontSize: 8,
            }}
          >
            <Text c="var(--app-status-bar-text)" size="xs" fw={500}>
              {theme.id}
            </Text>
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

/** Color mode preview showing split light/dark for System mode */
export const ColorModePreview: React.FC<{
  lightTheme: CompiledTheme;
  darkTheme: CompiledTheme;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  onClick?: () => void;
}> = ({ lightTheme, darkTheme, size = "md", selected = false, onClick }) => {
  const sizes = {
    sm: { width: 80, height: 50, radius: "xs" },
    md: { width: 140, height: 80, radius: "sm" },
    lg: { width: 200, height: 110, radius: "md" },
  };
  const s = sizes[size];

  return (
    <Box
      onClick={onClick}
      style={{
        width: s.width,
        height: s.height,
        borderRadius: `var(--mantine-radius-${s.radius})`,
        border: selected ? `2px solid var(--app-accent-color)` : `1px solid var(--app-border)`,
        overflow: "hidden",
        display: "flex",
        cursor: onClick ? "pointer" : "default",
        transition: "border-color 150ms ease",
        boxShadow: selected ? "0 0 0 2px var(--app-accent-color-dimmed)" : "none",
      }}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {/* Light half */}
      <Box style={{ flex: 1, backgroundColor: lightTheme.cssVariables["--app-bg"] }}>
        <Box
          style={{
            height: "24%",
            backgroundColor: lightTheme.cssVariables["--app-header-bg"],
            borderBottom: `1px solid ${lightTheme.cssVariables["--app-border"]}`,
          }}
        />
        <Box style={{ flex: 1, display: "flex" }}>
          <Box
            style={{
              width: "22%",
              backgroundColor: lightTheme.cssVariables["--app-sidebar-bg"],
              borderRight: `1px solid ${lightTheme.cssVariables["--app-border"]}`,
            }}
          />
          <Box style={{ flex: 1, padding: 4, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Box
              style={{
                width: "60%",
                height: "50%",
                backgroundColor: lightTheme.cssVariables["--app-surface"],
                border: `1px solid ${lightTheme.cssVariables["--app-border"]}`,
                borderRadius: "var(--mantine-radius-xs)",
              }}
            />
          </Box>
        </Box>
        <Box
          style={{
            height: "18%",
            backgroundColor: lightTheme.cssVariables["--app-status-bar-bg"],
          }}
        />
      </Box>

      {/* Divider */}
      <Box style={{ width: 1, backgroundColor: "var(--app-border)" }} />

      {/* Dark half */}
      <Box style={{ flex: 1, backgroundColor: darkTheme.cssVariables["--app-bg"] }}>
        <Box
          style={{
            height: "24%",
            backgroundColor: darkTheme.cssVariables["--app-header-bg"],
            borderBottom: `1px solid ${darkTheme.cssVariables["--app-border"]}`,
          }}
        />
        <Box style={{ flex: 1, display: "flex" }}>
          <Box
            style={{
              width: "22%",
              backgroundColor: darkTheme.cssVariables["--app-sidebar-bg"],
              borderRight: `1px solid ${darkTheme.cssVariables["--app-border"]}`,
            }}
          />
          <Box style={{ flex: 1, padding: 4, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Box
              style={{
                width: "60%",
                height: "50%",
                backgroundColor: darkTheme.cssVariables["--app-surface"],
                border: `1px solid ${darkTheme.cssVariables["--app-border"]}`,
                borderRadius: "var(--mantine-radius-xs)",
              }}
            />
          </Box>
        </Box>
        <Box
          style={{
            height: "18%",
            backgroundColor: darkTheme.cssVariables["--app-status-bar-bg"],
          }}
        />
      </Box>
    </Box>
  );
};
