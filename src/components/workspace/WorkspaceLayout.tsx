import { useRef, type ReactNode, type RefCallback } from "react";
import { ActionIcon, Menu } from "@mantine/core";
import {
  IconArrowsMaximize, IconArrowsMinimize, IconChevronDown, IconGripVertical, IconX,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useResizeDrag } from "../../hooks/useResizeDrag";
import { ResizerHandle } from "../ui/ResizerHandle";
import { visibleTree, type LayoutNode, type PaneId } from "./layoutPresets";
import type { LayoutController } from "./useWorkspaceLayout";
import styles from "./WorkspaceLayout.module.css";

type Slots = Partial<Record<PaneId, RefCallback<HTMLDivElement>>>;
type Split = Exclude<LayoutNode, string>;

function SplitView({ node, first, second, onResize }: {
  node: Split;
  first: ReactNode;
  second: ReactNode;
  onResize: (ratio: number) => void;
}) {
  const { t } = useTranslation();
  const row = node.axis === "x";
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef({ origin: 0, size: 0, ratio: 0 });
  const limit = (ratio: number, size: number) => {
    const min = Math.max(0.1, Math.min(0.45, (row ? 160 : 90) / size));
    return Math.max(min, Math.min(1 - min, ratio));
  };
  const { startResizing } = useResizeDrag({
    cursor: row ? "col-resize" : "row-resize",
    onStart(event) {
      const bounds = container.current!.getBoundingClientRect();
      const handle = event.currentTarget.getBoundingClientRect();
      const size = row ? bounds.width - handle.width : bounds.height - handle.height;
      if (size <= 0) return false;
      drag.current = {
        origin: row ? bounds.left + handle.width / 2 : bounds.top + handle.height / 2,
        size, ratio: node.ratio,
      };
    },
    onMove(event) {
      const { origin, size } = drag.current;
      const coordinate = row ? event.clientX : event.clientY;
      const ratio = limit((coordinate - origin) / size, size);
      drag.current.ratio = ratio;
      container.current?.style.setProperty("--first", `${ratio}fr`);
      container.current?.style.setProperty("--second", `${1 - ratio}fr`);
    },
    onEnd(event) {
      if (event?.type === "pointerup") onResize(drag.current.ratio);
      else {
        container.current?.style.setProperty("--first", `${node.ratio}fr`);
        container.current?.style.setProperty("--second", `${1 - node.ratio}fr`);
      }
    },
  });
  return (
    <div
      ref={container}
      className={styles.split}
      data-axis={node.axis}
      style={{ "--first": `${node.ratio}fr`, "--second": `${1 - node.ratio}fr` } as React.CSSProperties}
    >
      {first}
      <ResizerHandle
        orientation={row ? "vertical" : "horizontal"}
        label={t("workspace.resize")}
        value={Math.round(node.ratio * 100)}
        min={10}
        max={90}
        getKeyboardRange={() => ({ value: node.ratio * 100, min: 10, max: 90 })}
        onPointerDown={startResizing}
        onKeyboardResize={(key, shift, handle) => {
          const parent = container.current!;
          const size = row ? parent.clientWidth - handle.offsetWidth : parent.clientHeight - handle.offsetHeight;
          const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
          const next = key === "Home" ? 0 : key === "End" ? 1 : node.ratio + sign * (shift ? 0.1 : 0.02);
          const ratio = limit(next, size || Infinity);
          onResize(ratio);
          return ratio * 100;
        }}
      />
      {second}
    </div>
  );
}

function Pane({ id, layout, slot, actions }: {
  id: PaneId;
  layout: LayoutController;
  slot?: RefCallback<HTMLDivElement>;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  const highlighted = useRef<HTMLElement | null>(null);
  const name = (pane: PaneId) => t(`workspace.${layout.mode === "solution" ? "pair" : "single"}.${pane}`);
  const single = layout.visible.length === 1;
  const canMaximize = !single || layout.maximized === id;
  const maximize = () => { if (canMaximize) layout.maximize(id); };
  const maximizeLabel = t(layout.maximized ? "workspace.restore" : "workspace.maximize");

  function highlight(target: HTMLElement | null) {
    if (highlighted.current === target) return;
    highlighted.current?.removeAttribute("data-drop-target");
    target?.setAttribute("data-drop-target", "");
    highlighted.current = target;
  }
  const { startResizing: startMove } = useResizeDrag({
    cursor: "grabbing",
    onStart: () => !single,
    onMove(event) {
      const target = document.elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-workspace-pane]");
      highlight(target && target !== ref.current &&
        target.closest("[data-workspace]") === ref.current?.closest("[data-workspace]") ? target : null);
    },
    onEnd(event) {
      const other = highlighted.current?.dataset.workspacePane as PaneId | undefined;
      highlight(null);
      if (other && event?.type === "pointerup") layout.swap(id, other);
    },
  });

  return (
    <section ref={ref} data-workspace-pane={id} className={styles.pane} aria-label={name(id)}>
      <div className={styles.header} onDoubleClick={(event) => {
        if (!(event.target as Element).closest("button")) maximize();
      }}>
        {!single && (
          <span className={styles.grip} title={t("workspace.drag")} onPointerDown={startMove}>
            <IconGripVertical size={15} />
          </span>
        )}
        <Menu shadow="md" position="bottom-start" withinPortal>
          <Menu.Target>
            <button type="button" className={styles.title} aria-label={`${t("workspace.swap")}: ${name(id)}`}>
              <span>{name(id)}</span><IconChevronDown size={12} />
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>{t("workspace.swap")}</Menu.Label>
            {layout.available.filter((pane) => pane !== id).map((pane) => (
              <Menu.Item key={pane} onClick={() => layout.swap(id, pane)}>{name(pane)}</Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <div className={styles.space} onPointerDown={startMove} />
        {actions}
        {canMaximize && (
          <ActionIcon size={24} variant="subtle" color="var(--app-text-muted)" title={maximizeLabel}
            aria-label={maximizeLabel} onClick={maximize}>
            {layout.maximized ? <IconArrowsMinimize size={15} /> : <IconArrowsMaximize size={15} />}
          </ActionIcon>
        )}
        {!single && (
          <ActionIcon size={24} variant="subtle" color="var(--app-text-muted)" title={t("workspace.hide")}
            aria-label={t("workspace.hide")} onClick={() => layout.toggle(id)}>
            <IconX size={15} />
          </ActionIcon>
        )}
      </div>
      <div className={styles.slot} ref={slot} />
    </section>
  );
}

/** Render destinations only. Editor and PDF lifetimes belong to their owners. */
export function WorkspaceLayout({ layout, slots, actions }: {
  layout: LayoutController;
  slots: Slots;
  actions?: Partial<Record<PaneId, ReactNode>>;
}) {
  const { current, maximized } = layout;
  if (!current) return null;
  const { hidden } = current;
  function render(node: LayoutNode, path: string): ReactNode {
    if (typeof node === "string") {
      return <Pane id={node} layout={layout} slot={slots[node]} actions={actions?.[node]} />;
    }
    if (!visibleTree(node.first, hidden)) return render(node.second, path + "1");
    if (!visibleTree(node.second, hidden)) return render(node.first, path + "0");
    return (
      <SplitView
        node={node}
        first={render(node.first, path + "0")}
        second={render(node.second, path + "1")}
        onResize={(ratio) => layout.resize(path, ratio)}
      />
    );
  }
  return (
    <div data-workspace={layout.mode} className={styles.workspace}>
      {render(maximized ?? current.root, "")}
    </div>
  );
}
