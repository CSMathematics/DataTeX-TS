import React, { useState, useLayoutEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Group, ActionIcon, Tooltip, Menu, Text, Box } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import styles from "./EditorToolbar.module.css";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBold,
  faItalic,
  faUnderline,
  faStrikethrough,
  faFont,
  faPen,
  faCode,
  faQuoteRight,
  faEllipsisH,
  faListUl,
  faListOl,
  faSubscript,
  faSuperscript,
  faLink,
  faUnlink,
  faAlignLeft,
  faAlignCenter,
  faAlignRight,
  faAlignJustify,
  faEllipsisV,
  faArrowsLeftRight,
  faArrowsUpDown,
  faChevronDown,
} from "@fortawesome/free-solid-svg-icons";

interface EditorToolbarProps {
  editor: any; // Monaco editor instance
}

export const EditorToolbar = React.memo<EditorToolbarProps>(({ editor }) => {
  const { t } = useTranslation();

  // --- Helper Functions ---
  const insertText = (text: string) => {
    const selection = editor.getSelection();
    if (!selection) return;
    const op = { range: selection, text: text, forceMoveMarkers: true };
    editor.executeEdits("toolbar", [op]);
    editor.focus();
  };

  const wrapSelection = (prefix: string, suffix: string) => {
    const selection = editor.getSelection();
    if (!selection) return;

    const model = editor.getModel();
    const text = model.getValueInRange(selection);

    const newText = `${prefix}${text}${suffix}`;
    const op = { range: selection, text: newText, forceMoveMarkers: true };

    editor.executeEdits("toolbar", [op]);

    // If text was empty, move cursor between the prefix and the suffix.
    // A prefix with newlines moves the cursor to a new line.
    if (text.length === 0) {
      const position = editor.getPosition();
      if (position) {
        const prefixLines = prefix.split("\n");
        const lineOffset = prefixLines.length - 1;
        const newPos =
          lineOffset === 0
            ? {
                lineNumber: position.lineNumber,
                column: position.column - suffix.length,
              }
            : {
                lineNumber: position.lineNumber + lineOffset,
                column: prefixLines[prefixLines.length - 1].length + 1,
              };
        editor.setPosition(newPos);
      }
    }
    editor.focus();
  };

  const wrapEnvironment = (envName: string) => {
    wrapSelection(`\\begin{${envName}}\n`, `\n\\end{${envName}}`);
  };

  // --- Structure Menu Component ---
  const StructureMenu = ({ label, cmd }: { label: string; cmd: string }) => {
    const optionsLabel = t("editorToolbar.structureOptions", { label });

    return (
      <Menu shadow="sm" width={180} trigger="click" openDelay={100} closeDelay={200}>
        <Menu.Target>
          <Tooltip label={optionsLabel}>
            <ActionIcon
              variant="subtle"
              size="sm"
              color="var(--app-text-muted)"
              w={24}
              h={24}
              aria-label={optionsLabel}
              aria-haspopup="menu"
            >
              <Group gap={4}>
                <Text size="xs" fw={700}>
                  {label}
                </Text>
                <FontAwesomeIcon
                  icon={faChevronDown}
                  style={{ fontSize: 8, opacity: 0.5 }}
                  aria-hidden="true"
                />
              </Group>
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown
          bg="var(--mantine-color-default)"
          style={{ border: "1px solid var(--mantine-color-default-border)" }}
        >
          <Menu.Item
            onClick={() => wrapSelection(`\\${cmd}{`, "}")}
            role="menuitem"
          >
            <Text size="sm">
              <Text span fw={700}>
                \{cmd}
              </Text>{" "}
              ({t("editorToolbar.numbered")})
            </Text>
          </Menu.Item>
          <Menu.Item
            onClick={() => wrapSelection(`\\${cmd}*{`, "}")}
            role="menuitem"
          >
            <Text size="sm">
              <Text span fw={700}>
                \{cmd}*
              </Text>{" "}
              ({t("editorToolbar.unnumbered")})
            </Text>
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    );
  };

  // --- Toolbar Groups Configuration ---
  const toolbarGroups = useMemo(
    () => [
      {
        id: "formatting",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.bold")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\textbf{", "}")}
                aria-label={t("editorToolbar.bold")}
              >
                <FontAwesomeIcon icon={faBold} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.italic")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\textit{", "}")}
                aria-label={t("editorToolbar.italic")}
              >
                <FontAwesomeIcon icon={faItalic} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.underline")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\underline{", "}")}
                aria-label={t("editorToolbar.underline")}
              >
                <FontAwesomeIcon icon={faUnderline} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.strikethrough")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\st{", "}")}
                aria-label={t("editorToolbar.strikethrough")}
              >
                <FontAwesomeIcon icon={faStrikethrough} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.text")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\text{", "}")}
                aria-label={t("editorToolbar.text")}
              >
                <FontAwesomeIcon icon={faFont} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.highlight")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\hl{", "}")}
                aria-label={t("editorToolbar.highlight")}
              >
                <FontAwesomeIcon icon={faPen} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.code")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\texttt{", "}")}
                aria-label={t("editorToolbar.code")}
              >
                <FontAwesomeIcon icon={faCode} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "headings",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <StructureMenu label="H1" cmd="chapter" />
            <StructureMenu label="H2" cmd="section" />
            <StructureMenu label="H3" cmd="subsection" />
            <StructureMenu label="H4" cmd="subsubsection" />
            <StructureMenu label="H5" cmd="paragraph" />
          </Group>
        ),
      },
      {
        id: "align",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.alignLeft")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapEnvironment("flushleft")}
                aria-label={t("editorToolbar.alignLeft")}
              >
                <FontAwesomeIcon icon={faAlignLeft} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.alignCenter")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapEnvironment("center")}
                aria-label={t("editorToolbar.alignCenter")}
              >
                <FontAwesomeIcon icon={faAlignCenter} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.alignRight")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapEnvironment("flushright")}
                aria-label={t("editorToolbar.alignRight")}
              >
                <FontAwesomeIcon icon={faAlignRight} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.justify")}>
              <Box component="span" style={{ display: "inline-flex" }}>
                <ActionIcon
                  variant="subtle"
                  size="sm"
                  color="var(--app-text-muted)"
                  disabled
                  aria-disabled="true"
                  aria-label={t("editorToolbar.justify")}
                >
                  <FontAwesomeIcon icon={faAlignJustify} aria-hidden="true" />
                </ActionIcon>
              </Box>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "lists",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.quote")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapEnvironment("quote")}
                aria-label={t("editorToolbar.quote")}
              >
                <FontAwesomeIcon icon={faQuoteRight} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.ellipsis")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => insertText("\\dots")}
                aria-label={t("editorToolbar.ellipsis")}
              >
                <FontAwesomeIcon icon={faEllipsisH} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.bulletList")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() =>
                  insertText("\\begin{itemize}\n  \\item \n\\end{itemize}")
                }
                aria-label={t("editorToolbar.bulletList")}
              >
                <FontAwesomeIcon icon={faListUl} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.numberedList")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() =>
                  insertText("\\begin{enumerate}\n  \\item \n\\end{enumerate}")
                }
                aria-label={t("editorToolbar.numberedList")}
              >
                <FontAwesomeIcon icon={faListOl} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "math",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.inlineMath")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("$", "$")}
                aria-label={t("editorToolbar.inlineMath")}
              >
                <Text size="xs" fs="italic" aria-hidden="true">
                  x
                </Text>
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.displayMath")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\[", "\\]")}
                aria-label={t("editorToolbar.displayMath")}
              >
                <Text size="xs" fw={700} aria-hidden="true">
                  Σ
                </Text>
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.subscript")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("_{", "}")}
                aria-label={t("editorToolbar.subscript")}
              >
                <FontAwesomeIcon icon={faSubscript} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.superscript")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("^{", "}")}
                aria-label={t("editorToolbar.superscript")}
              >
                <FontAwesomeIcon icon={faSuperscript} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "spacing",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.horizontalSpace")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => insertText("\\hspace{length}")}
                aria-label={t("editorToolbar.horizontalSpace")}
              >
                <FontAwesomeIcon icon={faArrowsLeftRight} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.verticalSpace")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => insertText("\\vspace{length}")}
                aria-label={t("editorToolbar.verticalSpace")}
              >
                <FontAwesomeIcon icon={faArrowsUpDown} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "links",
        render: () => (
          <Group
            className={styles.group}
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.link")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="var(--app-text-muted)"
                onClick={() => wrapSelection("\\href{url}{", "}")}
                aria-label={t("editorToolbar.link")}
              >
                <FontAwesomeIcon icon={faLink} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.unlink")}>
              <Box component="span" style={{ display: "inline-flex" }}>
                <ActionIcon
                  variant="subtle"
                  size="sm"
                  color="var(--app-text-muted)"
                  disabled
                  aria-disabled="true"
                  aria-label={t("editorToolbar.unlink")}
                >
                  <FontAwesomeIcon icon={faUnlink} aria-hidden="true" />
                </ActionIcon>
              </Box>
            </Tooltip>
          </Group>
        ),
      },
    ],
    [editor, t],
  );

  // --- Responsive Logic ---
  const { ref: containerRef, width: containerWidth } = useElementSize();
  const [groupWidths, setGroupWidths] = useState<number[]>([]);

  // NEW STATE: Track if we have finished measuring
  const [measurementsDone, setMeasurementsDone] = useState(false);

  const ghostRefs = useRef<(HTMLDivElement | null)[]>([]);
  const previousToolbarGroups = useRef(toolbarGroups);

  // Re-measure when group definitions change (for example, after a locale change).
  useLayoutEffect(() => {
    if (previousToolbarGroups.current !== toolbarGroups) {
      previousToolbarGroups.current = toolbarGroups;
      setMeasurementsDone(false);
      setGroupWidths([]);
    }
  }, [toolbarGroups]);

  // Measure ghost elements
  useLayoutEffect(() => {
    // If we haven't measured yet, and we have refs
    if (!measurementsDone && ghostRefs.current.length > 0) {
      const widths = ghostRefs.current.map(
        (el) => el?.getBoundingClientRect().width || 0,
      );
      // Ensure we actually got ALL measurements (elements were rendered)
      if (
        widths.length === toolbarGroups.length &&
        widths.every((w) => w > 0)
      ) {
        setGroupWidths(widths);
        setMeasurementsDone(true);
      }
    }
  }, [toolbarGroups, measurementsDone]);

  // FALLBACK: Force measurement after a timeout if it never completes
  useLayoutEffect(() => {
    const timer = setTimeout(() => {
      if (!measurementsDone && ghostRefs.current.length > 0) {
        const widths = ghostRefs.current.map(
          (el) => el?.getBoundingClientRect().width || 0,
        );
        if (
          widths.length === toolbarGroups.length &&
          widths.every((w) => w > 0)
        ) {
          setGroupWidths(widths);
          setMeasurementsDone(true);
        }
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [measurementsDone]);

  // Calculate Visible Count
  // Keep the toolbar collapsed until its groups have measurable widths.
  // This prevents the full toolbar from overflowing during the first render.
  let visibleCount = 0;

  if (measurementsDone && groupWidths.length > 0) {
    if (containerWidth <= 0) {
      // If container width is 0 (hidden), we can't calculate.
      // Keep visibleCount = 0.
    } else {
      // Calculate how many fit
      const moreBtnWidth = 24;
      const gap = 8;
      const availableWidth = containerWidth - 8;
      let currentWidth = 0;

      for (let i = 0; i < groupWidths.length; i++) {
        const w = groupWidths[i];
        const isLastItem = i === groupWidths.length - 1;
        const gapSpace = i > 0 ? gap : 0;

        const widthWithItem = currentWidth + gapSpace + w;
        const requiredSpace = isLastItem
          ? widthWithItem
          : widthWithItem + gap + moreBtnWidth;

        if (requiredSpace <= availableWidth) {
          visibleCount++;
          currentWidth += gapSpace + w;
        } else {
          break;
        }
      }

      // SAFEGUARD: If nothing fits, but we have space, show at least the "Three Dots" menu.
      // visibleCount = 0 means "Show 0 groups", so all go to hidden. "More" button appears (if hidden > 0).
      // This is correct behavior for very narrow screens.
    }
  }

  // FORCE RE-MEASURE ON RESIZE (Debounced)
  React.useEffect(() => {
    if (containerWidth > 0) {
      // Trigger a state update to force re-calc if needed, though render does it.
      // This is just to log or verify.
    }
  }, [containerWidth]);

  // Slicing logic
  const visibleGroups = toolbarGroups.slice(0, visibleCount);
  const hiddenGroups = measurementsDone
    ? toolbarGroups.slice(visibleCount)
    : toolbarGroups;

  if (!editor) return null;

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={t("editorToolbar.toolbarLabel")}
      style={{ width: "100%", minWidth: 0, overflow: "hidden" }}
    >
      <Group
        p={4}
        bg="var(--mantine-color-body)"
        gap={8}
        wrap="nowrap"
        style={{ borderBottom: "none", paddingBottom: "8px" }}
      >
        {visibleGroups.map((group) => (
          <React.Fragment key={group.id}>{group.render()}</React.Fragment>
        ))}

        {hiddenGroups.length > 0 && (
          <Menu
            shadow="md"
            width={240}
            position="bottom-end"
            trigger="click"
            openDelay={100}
            closeDelay={200}
          >
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                size="sm"
                className={styles.moreAction}
                aria-label={t("editorToolbar.moreOptions")}
                aria-haspopup="menu"
              >
                <FontAwesomeIcon icon={faEllipsisV} aria-hidden="true" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown
              bg="var(--mantine-color-default)"
              style={{
                border: "1px solid var(--mantine-color-default-border)",
              }}
            >
              {hiddenGroups.map((group) => (
                <Box
                  key={group.id}
                  p={8}
                  style={{
                    borderBottom:
                      "1px solid var(--mantine-color-default-border)",
                  }}
                >
                  {group.render()}
                </Box>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}

        {/* Ghost Toolbar for Measurement - ONLY RENDER IF NOT MEASURED YET */}
        {!measurementsDone && (
          <div
            style={{
              position: "absolute",
              top: -9999,
              left: 0,
              visibility: "hidden",
              pointerEvents: "none",
              display: "flex",
              flexWrap: "nowrap",
              gap: 8,
              padding: 4,
            }}
            aria-hidden="true"
          >
            {toolbarGroups.map((group, i) => (
              <div
                key={group.id}
                ref={(el) => {
                  ghostRefs.current[i] = el;
                }}
              >
                {group.render()}
              </div>
            ))}
          </div>
        )}
      </Group>
    </div>
  );
});
