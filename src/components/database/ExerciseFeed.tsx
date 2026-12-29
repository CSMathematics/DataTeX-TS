import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { profileSummary } from "../metadata/ExerciseSummary";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { ExercisePreview, itemTitle, useNearViewport } from "./ExercisePreview";
import { solutionInfo } from "./solutionLinks";
import { HintReader } from "./HintReader";
import { MistakeEditor } from "../../features/creator/MistakeEditor";
import { rowMenu } from "../../features/creator/ExerciseMenu";
import styles from "./Basket.module.css";

type Props = {
  rows: Resource[];
  mode: "cards" | "reading";
  activeId: string | null;
  basketIds: Set<string>;
  toggle: (item: Resource) => void;
  open: (id: string) => void;
  select: (id: string) => void;
  actions?: (item: Resource, openHints?: () => void) => ReactNode;
};

function FeedItem({ item, mode, active, added, toggle, open, select, scope, actions }:
  Pick<Props, "mode" | "toggle" | "open" | "select" | "actions"> & { item: Resource; active: boolean; added: boolean; scope: string | null }) {
  const { t } = useTranslation();
  const { ref, near } = useNearViewport();
  const [expanded, setExpanded] = useState(false);
  const [mistakes, setMistakes] = useState(false);
  const hintButton = useRef<HTMLButtonElement>(null);
  const height = useRef<number | undefined>(undefined);
  const tex = /\.tex$/i.test(item.path);
  const solutions = solutionInfo(item).active;
  useLayoutEffect(() => {
    if (!near || !ref.current) return;
    const node = ref.current;
    const observer = new ResizeObserver(() => { height.current = node.offsetHeight; });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near, ref]);
  return <div ref={ref} data-active={active} tabIndex={0} role="article" aria-label={itemTitle(item)}
    className={styles.card} style={!near && height.current ? { height: height.current } : undefined}
    onClick={e => { if (!(e.target as Element).closest("button,summary")) select(item.id); }}
    onContextMenu={e => { if ((e.target as Element).closest("header")) rowMenu(e); }}
    onKeyDown={e => {
      if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
      rowMenu(e);
      if (e.key === " ") { e.preventDefault(); open(item.id); }
      if (e.key === "Enter" && tex && !e.repeat) { e.preventDefault(); toggle(item); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
        if (next instanceof HTMLElement) next.focus();
      }
    }}>
    <header>
      <Text fw={600} size="sm">{itemTitle(item)}</Text>
      <Text size="xs" c="dimmed">{[item.collection, item.metadata?.description,
        ...profileSummary(t, item.metadata)].filter(Boolean).join(" · ")}</Text>
      <Group gap={6} mt={6}>
        <Button size="compact-sm" variant="default" onClick={() => open(item.id)}>{t("database.basket.preview")}</Button>
        {tex ? <Button size="compact-sm" aria-pressed={added} variant={added ? "filled" : "light"}
          onClick={() => toggle(item)}>{t(added ? "database.basket.remove" : "database.basket.add")}</Button>
          : <Text size="xs">{t("database.basket.notTex")}</Text>}
        {mode === "reading" && tex && scope && <Button size="compact-sm" variant="default"
          onClick={() => setMistakes(true)}>{t("mistakes.title")}</Button>}
        {actions?.(item, mode === "reading" && scope ? () => {
          const button = hintButton.current;
          if (button?.getAttribute("aria-expanded") === "false") button.click();
          button?.focus();
          button?.scrollIntoView({ block: "center" });
        } : undefined)}
      </Group>
    </header>
    {tex && (near ? <ExercisePreview mode={mode} item={item}/> : !height.current && <div className={styles.placeholder}/>)}
    {mode === "reading" && tex && scope && <HintReader key={`${scope}:${item.id}:${item.path}`} scope={scope} resource={item}
      buttonRef={hintButton}/>}
    {mistakes && mode === "reading" && tex && scope && <MistakeEditor key={`${scope}:${item.id}:${item.path}`}
      scope={scope} resource={item} onClose={() => setMistakes(false)}/>}
    {mode === "reading" && solutions.length > 0 && <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary>{t("database.basket.solutions")} ({solutions.length})</summary>
      {expanded && near && solutions.map(answer => <div key={answer.id}>
        <Text size="sm" p="xs">{answer.title || answer.number}</Text>
        <ExercisePreview mode="reading" item={answer}/>
      </div>)}
    </details>}
  </div>;
}

export default function ExerciseFeed({ rows, activeId, basketIds, ...props }: Props) {
  const scope = useDatabaseStore((state) => state.dbPath);
  const feed = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    feed.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [props.mode]);
  return <div className={styles.feed} ref={feed}>
    <div className={styles[props.mode]}>
      {rows.map(item => <FeedItem key={item.id} item={item} active={activeId === item.id}
        added={basketIds.has(item.id)} scope={scope} {...props}/>)}
    </div>
  </div>;
}
