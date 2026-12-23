import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Group, Modal, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { ask } from "@tauri-apps/plugin-dialog";
import { readerEnabled } from "../../features/creator/availability";
import { useInsertBasketStore, type InsertBasketItem } from "../../stores/insertBasketStore";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { BasketSetsModal } from "./BasketSetsModal";
import { buildPreview, CodePreview, compileError, ExercisePreview, itemTitle } from "./ExercisePreview";
import { solutionInfo } from "./solutionLinks";
import styles from "./Basket.module.css";

type ReaderProps = {
  rows?: Resource[];
  initialId?: string;
  onClose?: () => void;
};

export function BasketWorkspace({ onClose, ...props }: ReaderProps & { onClose: () => void }) {
  const { t } = useTranslation();
  return <Modal opened fullScreen onClose={onClose} title={t(props.rows ? "database.basket.quick" : "database.basket.organize")}
    transitionProps={{ duration: 0 }} classNames={{ content: styles.modal, body: styles.body }}>
    <InsertBasketPanel {...props} onClose={onClose}/>
  </Modal>;
}

function BatchCompile({ items, onBuilt }: { items: InsertBasketItem[]; onBuilt: (path: string) => void }) {
  const { t } = useTranslation();
  const cancelled = useRef(false);
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => () => { cancelled.current = true; }, []);
  const run = async () => {
    cancelled.current = false;
    setErrors([]);
    try {
      if (!await ask(t("database.basket.trust", { files: t("database.basket.tab", { count: items.length }) }),
        { kind: "warning" })) return;
    } catch (cause) {
      setErrors([String(cause)]);
      return;
    }
    for (const [index, item] of items.entries()) {
      if (cancelled.current) break;
      setProgress(`${index + 1}/${items.length}`);
      try {
        await buildPreview(item, t("database.basket.sourceChanged"));
        onBuilt(item.path);
      } catch (cause) {
        if (!cancelled.current) setErrors(prev => [...prev, `${itemTitle(item)}: ${compileError(cause)}`]);
      }
    }
    setProgress("");
  };
  return <>
    {progress ? <Button size="compact-sm" variant="light" onClick={() => { cancelled.current = true; }}>
      {t("database.basket.stop")} · {progress}
    </Button> : <Button size="compact-sm" variant="default" disabled={!items.length} onClick={run}>
      {t("database.basket.batch", { count: items.length })}
    </Button>}
    {errors.length > 0 && <details><summary>{t("database.basket.buildFailed")} {errors.length}</summary>
      {errors.map((error, index) => <Text key={index} size="sm">{error}</Text>)}</details>}
  </>;
}

const OrderRow = memo(function OrderRow({ item, index, active, pinned, editable, last, choose }: {
  item: InsertBasketItem;
  index: number;
  active: boolean;
  pinned: boolean;
  editable: boolean;
  last: boolean;
  choose: (item: InsertBasketItem) => void;
}) {
  const { t } = useTranslation();
  const move = useInsertBasketStore(state => state.move);
  const remove = useInsertBasketStore(state => state.remove);
  const dragType = "application/x-datatex-basket";
  return <div className={styles.row} draggable={editable}
    onDragStart={e => { if (editable) e.dataTransfer.setData(dragType, item.id); }}
    onDragOver={e => { if (editable && e.dataTransfer.types.includes(dragType)) e.preventDefault(); }}
    onDrop={e => {
      if (!editable) return;
      e.preventDefault();
      const id = e.dataTransfer.getData(dragType);
      const from = useInsertBasketStore.getState().items.findIndex(row => row.id === id);
      if (from >= 0) move(id, index - from);
    }}>
    <button type="button" className={styles.pick} title={item.path} aria-current={active} disabled={pinned}
      onClick={() => choose(item)}><span>{index + 1}</span><span>{itemTitle(item)}</span></button>
    {editable && <div className={styles.actions}>
      <button type="button" disabled={!index} aria-label={t("database.basket.moveUp")} title={t("database.basket.moveUp")} onClick={() => move(item.id, -1)}>↑</button>
      <button type="button" disabled={last} aria-label={t("database.basket.moveDown")} title={t("database.basket.moveDown")} onClick={() => move(item.id, 1)}>↓</button>
      <button type="button" aria-label={t("database.basket.remove")} title={t("database.basket.remove")} onClick={() => remove(item.id)}>×</button>
    </div>}
  </div>;
});

export function InsertBasketPanel({ rows, initialId, onClose }: ReaderProps) {
  const { t } = useTranslation();
  const basket = useInsertBasketStore();
  const resources = useDatabaseStore(state => state.allLoadedResources);
  const byId = useMemo(() => new Map(resources?.map(row => [row.id, row])), [resources]);
  const items = rows ?? basket.items;
  const [selectedId, setSelectedId] = useState(initialId ?? items[0]?.id);
  const [pinId, setPinId] = useState<string>();
  const pin = items.length > 1 ? items.find(item => item.id === pinId) : undefined;
  const selectedIndex = items.findIndex(item => item.id === selectedId);
  const index = selectedIndex >= 0 && selectedId !== pin?.id ? selectedIndex
    : Math.max(0, items.findIndex(item => item.id !== pin?.id));
  const selected = items[index];
  const [mode, setMode] = useState<"pdf" | "code" | "merged" | "solution">("pdf");
  const [setsOpen, setSetsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showList, setShowList] = useState(!rows && !!onClose);
  const [sync, setSync] = useState(false);
  const [side, setSide] = useState<"a" | "b">("b");
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [solutionId, setSolutionId] = useState("");
  const links = useMemo(() => {
    const a = {}, b = {};
    return [{ self: a, peer: b }, { self: b, peer: a }];
  }, []);
  const narrow = useMediaQuery("(max-width: 860px)");
  const listRef = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const compact = !onClose;
  const visible = pin && narrow && side === "a" ? pin : selected;
  const inBasket = basket.items.some(item => item.id === visible?.id);
  const canAdd = visible && /\.tex$/i.test(visible.path);
  const resource = byId.get(selected?.id);
  const answers = resource ? solutionInfo(resource).active : [];
  const solution = answers.find(s => s.id === solutionId) ?? answers.find(s => s.preferred && s.finalized) ?? answers[0];
  const comparing = !!pin;
  const pinnedIndex = basket.items.findIndex(item => item.id === pin?.id);

  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selected?.id, showList]);
  useEffect(() => {
    if (!compact) panel.current?.focus();
  }, [compact]);
  const choose = useCallback((item: InsertBasketItem, focusPanel = true) => {
    setSelectedId(item.id);
    setSolutionId("");
    setMode(current => current === "code" ? current : "pdf");
    if (compact || narrow) setShowList(false);
    setSide("b");
    if (focusPanel) panel.current?.focus();
  }, [compact, narrow]);
  const neighbor = (offset: number) =>
    items[index + offset]?.id === pin?.id ? items[index + offset * 2] : items[index + offset];
  const navigate = (offset: number) => {
    const next = neighbor(offset);
    if (next) choose(next);
  };
  const compare = () => {
    if (pin) {
      if (narrow && side === "a") {
        setSelectedId(pin.id);
        setMode("pdf");
        setSolutionId("");
      }
      setPinId(undefined);
      return;
    }
    setPinId(selected.id);
    setMode("pdf");
    choose(items[index + 1] ?? items[index - 1]);
    setShowList(false);
  };

  const comparisonPicker = (slot: "a" | "b", item: InsertBasketItem, other: InsertBasketItem) => {
    const label = slot.toUpperCase();
    return <div className={styles.picker}>
      {narrow ? <Button size="compact-sm" variant={side === slot ? "filled" : "default"}
        aria-pressed={side === slot} onClick={() => setSide(slot)}>{label}</Button> : <strong>{label}</strong>}
      <select className={styles.select} value={item.id} title={itemTitle(item)}
        aria-label={t(slot === "a" ? "database.basket.exerciseA" : "database.basket.exerciseB")}
        onChange={event => {
          const next = items.find(candidate => candidate.id === event.currentTarget.value);
          if (!next || next.id === other.id) return;
          if (slot === "b") choose(next, false);
          else { setPinId(next.id); setSide("a"); }
        }}>
        {items.map((candidate, i) => <option key={candidate.id} value={candidate.id}
          disabled={candidate.id === other.id}>{i + 1} · {itemTitle(candidate)}</option>)}
      </select>
    </div>;
  };

  const preview = (item: InsertBasketItem, first: boolean) => {
    const row = byId.get(item.id);
    const metadata = row?.metadata;
    const count = row ? solutionInfo(row).active.length : 0;
    const source = !first && mode === "solution" && solution ? solution : item;
    const goals = metadata?.learningObjectives ?? metadata?.goals;
    return <section className={styles.pane} key={first ? "a" : "b"}>
      <div className={styles.info}>
        <Text fw={600} size="sm" title={item.path}>{comparing && (first ? "A · " : "B · ")}{itemTitle(item)}</Text>
        <Text size="xs" c="dimmed">{[item.collection, metadata?.difficulty && `${t("database.basket.level")}: ${metadata.difficulty}/5`,
          metadata?.estimatedMinutes && `${metadata.estimatedMinutes}′`, `${t("database.basket.solutions")}: ${count}`,
          goals && `${t("database.basket.goals")}: ${Array.isArray(goals) ? goals.join(", ") : goals}`].filter(Boolean).join(" · ")}</Text>
      </div>
      {!first && mode === "solution" && solution && <select className={styles.select}
        aria-label={t("database.basket.solutions")} value={solution.id} onChange={e => setSolutionId(e.target.value)}>
        {answers.map(answer => <option key={answer.id} value={answer.id}>
          {answer.title || answer.number} · {t(answer.finalized ? "solution.final" : "solution.draft")}
        </option>)}
      </select>}
      <ExercisePreview key={`${source.path}:${versions[source.path] ?? 0}`} item={source}
        mode={!first && mode === "code" ? "code" : "pdf"}
        comparison={comparing && sync && !narrow ? links[first ? 0 : 1] : undefined}/>
    </section>;
  };

  const listOnly = (compact || narrow) && showList;
  return <div ref={panel} tabIndex={-1} data-autofocus className={styles.panel}
    onKeyDown={e => {
      if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey || !selected) return;
      switch (e.key.toLowerCase()) {
        case "arrowup": navigate(-1); break;
        case "arrowdown": navigate(1); break;
        case "enter": if (canAdd && !e.repeat) basket.toggle(visible); break;
        case "s": if (solution) { setSide("b"); setMode(mode === "solution" ? "pdf" : "solution"); } break;
        case "c": setSide("b"); setMode(mode === "code" ? "pdf" : "code"); break;
        default: return;
      }
      e.preventDefault();
    }}>
    <div className={styles.tools}>
      <Button size="compact-sm" variant="default" onClick={() => setShowList(!showList)} aria-pressed={showList}>
        {listOnly ? t("database.basket.preview") : t(rows ? "database.basket.results" : "database.basket.order")}
      </Button>
      {compact && readerEnabled && <Button size="compact-sm" variant="light" onClick={() => setExpanded(true)}>{t("database.basket.organize")}</Button>}
      {!rows && <Button size="compact-sm" variant="subtle" onClick={() => setSetsOpen(true)}>{t("database.basket.sets.open")}</Button>}
      {!compact && !rows && <BatchCompile items={items} onBuilt={path => setVersions(prev => ({ ...prev, [path]: (prev[path] ?? 0) + 1 }))}/>}
      {basket.previous && <Button size="compact-sm" variant="subtle" onClick={basket.undo}>{t("database.basket.undo")}</Button>}
      {selected && !listOnly && <>
        <Button size="compact-sm" variant="default" disabled={!neighbor(-1)} onClick={() => navigate(-1)}>{t("database.basket.prev")}</Button>
        <Text size="sm" aria-live="polite">{comparing && "B · "}{index + 1} / {items.length}</Text>
        <Button size="compact-sm" variant="default" disabled={!neighbor(1)} onClick={() => navigate(1)}>{t("database.basket.next")}</Button>
      </>}
    </div>
    {!selected ? <Text p="md">{t("database.basket.empty")}</Text> :
    <div className={styles.main}>
      {showList && <div ref={listRef} data-basket-list className={listOnly ? styles.only : styles.list}>
        {items.map((item, i) => <OrderRow key={item.id} item={item} index={i} choose={choose}
          active={index === i} pinned={item.id === pin?.id} editable={!rows} last={i === items.length - 1}/>)}
      </div>}
      {!listOnly && <div className={styles.reader}>
        <div className={styles.tools}>
          {(["pdf", "code", "solution", "merged"] as const).map(value =>
            (value === "merged" && (rows || pin)) || (value === "solution" && !solution) ? null :
            <Button size="compact-sm" variant={mode === value ? "light" : "subtle"}
              aria-pressed={mode === value} key={value} onClick={() => { setSide("b"); setMode(value); }}>
              {t(`database.basket.${value === "solution" ? "solutions" : value}`)}
            </Button>)}
          {!compact && <Button size="compact-sm" variant="default" disabled={items.length < 2 && !pin} onClick={compare}>
            {t(pin ? "database.basket.unpin" : "database.basket.compare")}</Button>}
          {rows && <Button size="compact-sm" disabled={!canAdd} title={!canAdd ? t("database.basket.notTex") : undefined}
            onClick={() => basket.toggle(visible)}>{t(inBasket ? "database.basket.remove" : "database.basket.append")}</Button>}
          {!rows && visible === selected && <label className={styles.position}>{t("database.basket.position")}
            <input type="number" key={`${selected.id}-${index}`} defaultValue={index + 1} min={1} max={items.length}
              onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
              onBlur={e => {
                if (e.currentTarget.validity.valid) basket.move(selected.id, e.currentTarget.valueAsNumber - index - 1);
                e.currentTarget.value = String(index + 1);
              }}/>
          </label>}
        </div>
        {pin && <Group gap="xs" p={6}>
          <div className={styles.pair}>
            {comparisonPicker("a", pin, selected)}
            {comparisonPicker("b", selected, pin)}
          </div>
          {!narrow && <Checkbox size="xs" checked={sync} onChange={e => setSync(e.currentTarget.checked)} label={t("database.basket.sync")}/>}
          {pinnedIndex >= 0 && visible === selected && !inBasket && canAdd &&
            <Button size="compact-sm" variant="light" onClick={() => {
              const next = [...basket.items];
              next[pinnedIndex] = selected;
              basket.replace(next);
            }}>{t("database.basket.replaceAt", { index: pinnedIndex + 1 })}</Button>}
        </Group>}
        {mode === "merged" ? <><Text size="xs" p="xs">{t("database.basket.raw")}</Text><CodePreview items={items}/></> :
          <div className={styles.main}>
            {pin && (!narrow || side === "a") && preview(pin, true)}
            {(!comparing || !narrow || side === "b") && preview(selected, false)}
          </div>}
      </div>}
    </div>}
    {setsOpen && <BasketSetsModal opened onClose={() => setSetsOpen(false)}/>}
    {expanded && <BasketWorkspace initialId={selectedId} onClose={() => setExpanded(false)}/>}
  </div>;
}
