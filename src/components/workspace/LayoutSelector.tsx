import { useState, type ReactNode } from "react";
import { ActionIcon, Button, Checkbox, Popover, TextInput } from "@mantine/core";
import { IconCheck, IconLayoutDashboard, IconRotate, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { presets, visibleTree, type Layout, type LayoutNode } from "./layoutPresets";
import type { LayoutController } from "./useWorkspaceLayout";
import styles from "./WorkspaceLayout.module.css";

export function LayoutThumbnail({ layout }: { layout: Layout }) {
  function draw(node: LayoutNode, x: number, y: number, w: number, h: number): ReactNode {
    if (typeof node === "string") {
      const pdf = node === "pdf" || node === "solutionPdf";
      return <rect x={x + 1} y={y + 1} width={w - 2} height={h - 2} rx="1.5"
        fill="currentColor" fillOpacity={pdf ? 0.13 : 0.55} stroke="currentColor" />;
    }
    const dx = node.axis === "x" ? w * node.ratio : 0;
    const dy = node.axis === "y" ? h * node.ratio : 0;
    return <>
      {draw(node.first, x, y, dx || w, dy || h)}
      {draw(node.second, x + dx, y + dy, w - dx, h - dy)}
    </>;
  }
  const tree = visibleTree(layout.root, layout.hidden);
  return <svg width="32" height="22" viewBox="0 0 40 28" aria-hidden="true">
    {tree && draw(tree, 0, 0, 40, 28)}
  </svg>;
}

export function LayoutSelector({ layout }: { layout: LayoutController }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const { mode, current, saved, maximized } = layout;
  const selected = (candidate: Layout | null) =>
    !maximized && JSON.stringify(candidate) === JSON.stringify(current);
  const apply = (candidate: Layout | null) => {
    layout.apply(candidate);
    setOpened(false);
  };
  const label = t("workspace.layout");
  return (
    <Popover position="bottom-end" width={320} shadow="md" withinPortal
      opened={opened} onChange={setOpened} trapFocus returnFocus>
      <Popover.Target>
        <ActionIcon size={28} variant={current ? "light" : "subtle"}
          aria-label={label} title={label} onClick={() => setOpened(!opened)}>
          <IconLayoutDashboard size={18} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className={styles.dropdown} p="sm" aria-label={label}>
        <div className={styles.row}>
          <strong>{label}</strong>
          <Button size="compact-xs" variant="subtle" leftSection={<IconRotate size={14} />}
            onClick={() => apply(mode === "editor" ? null : presets.solution.code)}>
            {t("workspace.reset")}
          </Button>
        </div>
        <div className={styles.choices}>
          {Object.entries(layout.choices).map(([id, preset]) => (
            <button type="button" className={styles.choice} key={id}
              aria-pressed={selected(preset)} onClick={() => apply(preset)}>
              <LayoutThumbnail layout={preset} />
              {t(`workspace.presets.${id}`)}
            </button>
          ))}
        </div>
        {current && (
          <div className={styles.visibility}>
            {layout.available.map((id) => (
              <Checkbox key={id} size="xs" checked={layout.visible.includes(id)}
                disabled={!maximized && layout.visible.length === 1 && layout.visible.includes(id)}
                label={t(`workspace.${mode === "solution" ? "pair" : "single"}.${id}`)}
                onChange={() => layout.toggle(id)} />
            ))}
          </div>
        )}
        {saved.map((entry) => (
          <div className={styles.row} key={entry.name}>
            <button type="button" className={styles.choice} aria-pressed={selected(entry.layout)}
              onClick={() => apply(entry.layout)}>
              <LayoutThumbnail layout={entry.layout} /><span>{entry.name}</span>
            </button>
            <ActionIcon size={26} variant="subtle" color="var(--app-text-muted)"
              aria-label={`${t("workspace.delete")}: ${entry.name}`} onClick={() => layout.remove(entry.name)}>
              <IconTrash size={15} />
            </ActionIcon>
          </div>
        ))}
        {current && !maximized && (
          <form className={styles.row} onSubmit={(event) => {
            event.preventDefault();
            layout.save(name);
            setName("");
          }}>
            <TextInput size="xs" value={name} onChange={(event) => setName(event.currentTarget.value)}
              maxLength={60} placeholder={t("workspace.name")} aria-label={t("workspace.name")} />
            <Button size="xs" type="submit" variant="light" leftSection={<IconCheck size={14} />}
              disabled={!name.trim()}>
              {t(saved.some((item) => item.name === name.trim()) ? "workspace.update" : "workspace.save")}
            </Button>
          </form>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}
