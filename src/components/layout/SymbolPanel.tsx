import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActionIcon,
  Box,
  Group,
  ScrollArea,
  SimpleGrid,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faXmark } from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import {
  LatexSymbol,
  SYMBOLS_DB,
  SymbolCategory,
} from "../wizards/preamble/SymbolDB";
import { isTablerSymbolIcon, SYMBOL_CATEGORIES } from "./SymbolCategories";

export interface SymbolPanelProps {
  activeCategory: SymbolCategory;
  onSelectCategory: (category: SymbolCategory) => void;
  onInsert: (code: string) => void;
  onClose: () => void;
  /** Panel width in px. It sits beside the editor, so the editor keeps its room. */
  width?: number;
}

const PREVIEW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  height: 32,
  borderRadius: 4,
  border: "1px solid transparent",
  color: "inherit",
  fontSize: "1.15rem",
  backgroundColor: "var(--mantine-color-default-hover)",
};

const getPreviewStyle = (symbol: LatexSymbol): React.CSSProperties => ({
  ...PREVIEW_STYLE,
  fontFamily: symbol.fontFamily || "inherit",
  // Font Awesome glyphs only render in the solid (900) weight.
  fontWeight:
    symbol.fontFamily === "Font Awesome 6 Free"
      ? 900
      : symbol.fontFamily
        ? 400
        : undefined,
});

export const SymbolPanel = React.memo<SymbolPanelProps>(
  ({ activeCategory, onSelectCategory, onInsert, onClose, width = 260 }) => {
    const { t } = useTranslation();
    const [query, setQuery] = useState("");
    const searchRef = useRef<HTMLInputElement>(null);

    const trimmedQuery = query.trim();
    // Users type either "\alpha" or "alpha"; match both.
    const normalizedQuery = trimmedQuery.replace(/^\\+/, "").toLowerCase();

    const symbols = useMemo(() => {
      const inCategory = SYMBOLS_DB[activeCategory] ?? [];
      if (!normalizedQuery) return inCategory;
      return inCategory.filter((symbol) => {
        const command = symbol.cmd.replace(/^\\+/, "").toLowerCase();
        return (
          command.includes(normalizedQuery) ||
          symbol.name?.toLowerCase().includes(normalizedQuery) ||
          symbol.char === trimmedQuery
        );
      });
    }, [activeCategory, normalizedQuery, trimmedQuery]);

    const handleInsert = useCallback(
      (code: string) => {
        onInsert(code);
        // Keep the caret in the search box so several symbols can be inserted
        // in a row without re-clicking.
        searchRef.current?.focus();
      },
      [onInsert],
    );

    return (
      <Box
        component="aside"
        aria-label={t("symbolPanel.title", { defaultValue: "Math symbols" })}
        style={{
          display: "flex",
          flexDirection: "column",
          width,
          minWidth: 0,
          height: "100%",
          flexShrink: 0,
          backgroundColor: "var(--mantine-color-body)",
          borderLeft: "1px solid var(--mantine-color-default-border)",
        }}
      >
        <Group
          h={36}
          px="sm"
          gap={4}
          justify="space-between"
          wrap="nowrap"
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
            flexShrink: 0,
          }}
        >
          <Text size="xs" fw={600} truncate>
            {t("symbolPanel.title", { defaultValue: "Math symbols" })}
          </Text>
          <Tooltip
            label={t("symbolPanel.close", { defaultValue: "Hide symbols" })}
          >
            <ActionIcon
              size="xs"
              variant="subtle"
              color="var(--app-text-muted)"
              onClick={onClose}
              aria-label={t("symbolPanel.close", {
                defaultValue: "Hide symbols",
              })}
            >
              <FontAwesomeIcon
                icon={faXmark}
                aria-hidden="true"
                style={{ width: 12, height: 12 }}
              />
            </ActionIcon>
          </Tooltip>
        </Group>

        <Box p="xs" pb={6} style={{ flexShrink: 0 }}>
          <TextInput
            ref={searchRef}
            size="xs"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={t("symbolPanel.searchPlaceholder", {
              defaultValue: "Find a symbol or command",
            })}
            aria-label={t("symbolPanel.searchLabel", {
              defaultValue: "Search symbols in the active category",
            })}
            leftSection={
              <FontAwesomeIcon
                icon={faMagnifyingGlass}
                aria-hidden="true"
                style={{ width: 12, height: 12 }}
              />
            }
            rightSection={
              query ? (
                <ActionIcon
                  size="xxs"
                  variant="subtle"
                  color="var(--app-text-muted)"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  aria-label={t("symbolPanel.clearSearch", {
                    defaultValue: "Clear search",
                  })}
                >
                  <FontAwesomeIcon
                    icon={faXmark}
                    aria-hidden="true"
                    style={{ width: 10, height: 10 }}
                  />
                </ActionIcon>
              ) : null
            }
          />
        </Box>

        {/* Categories as a wrapping grid of icon buttons: every category stays
            visible and reachable by keyboard at any panel width. */}
        <Box
          component="nav"
          aria-label={t("symbolPanel.categories", {
            defaultValue: "Symbol categories",
          })}
          px="xs"
          pb={6}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
            gap: 4,
            flexShrink: 0,
          }}
        >
          {SYMBOL_CATEGORIES.map((category) => {
            const label = t(`sidebar.symbolCategories.${category.labelKey}`, {
              defaultValue: category.label,
            });
            const active = category.id === activeCategory;
            return (
              <Tooltip
                key={category.id}
                label={label}
                withArrow
                openDelay={300}
              >
                <UnstyledButton
                  type="button"
                  className="symbol-category-button"
                  aria-label={label}
                  aria-pressed={active}
                  onClick={() => onSelectCategory(category.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    height: 32,
                    borderRadius: 4,
                    backgroundColor: active
                      ? "var(--app-accent-color-dimmed)"
                      : "transparent",
                    color: active
                      ? "var(--app-accent-color)"
                      : "var(--app-text-muted)",
                  }}
                >
                  {isTablerSymbolIcon(category.icon) ? (
                    <category.icon size={15} aria-hidden="true" />
                  ) : (
                    <FontAwesomeIcon
                      icon={category.icon}
                      aria-hidden="true"
                      style={{ width: 15, height: 15 }}
                    />
                  )}
                </UnstyledButton>
              </Tooltip>
            );
          })}
        </Box>

        <ScrollArea flex={1} type="auto" offsetScrollbars>
          <Box p="xs" pt={0}>
            <Text size="xs" c="dimmed" fw={600} mb={6} tt="uppercase">
              {normalizedQuery
                ? t("symbolPanel.results", {
                    count: symbols.length,
                    defaultValue: "{{count}} results",
                  })
                : activeCategory.replace("_", " ")}
            </Text>
            {symbols.length === 0 ? (
              <Text size="sm" c="dimmed" mt="md" ta="center">
                {normalizedQuery
                  ? t("symbolPanel.noResults", {
                      defaultValue: "No symbol matches your search.",
                    })
                  : t("sidebar.noSymbols", {
                      defaultValue: "No symbols in this category.",
                    })}
              </Text>
            ) : (
              <SimpleGrid cols={5} spacing={4} verticalSpacing={4}>
                {symbols.map((symbol, index) => (
                  <Tooltip
                    key={`${symbol.cmd}-${index}`}
                    label={symbol.cmd}
                    withArrow
                    openDelay={350}
                  >
                    <UnstyledButton
                      type="button"
                      className="symbol-panel-cell"
                      aria-label={symbol.cmd}
                      onClick={() => handleInsert(symbol.cmd)}
                      style={getPreviewStyle(symbol)}
                    >
                      {symbol.char}
                    </UnstyledButton>
                  </Tooltip>
                ))}
              </SimpleGrid>
            )}
          </Box>
        </ScrollArea>
      </Box>
    );
  },
);

SymbolPanel.displayName = "SymbolPanel";
