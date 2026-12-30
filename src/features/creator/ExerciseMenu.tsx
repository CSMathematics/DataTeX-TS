import { lazy, Suspense, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Menu, Text } from "@mantine/core";
import { IconChecks, IconDots, IconExternalLink, IconFilePlus, IconFolderOpen, IconHistory, IconListCheck,
  IconPlus, IconReplace, IconBulb, IconBooks, IconSwitchHorizontal, IconTrash, IconZoomQuestion, IconVersions,
  IconAlertTriangle, IconPencil } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { solutionInfo, type OpenSolution } from "../../components/database/solutionLinks";
import type { Resource } from "../../stores/databaseStore";
import type { InsertBasketItem } from "../../stores/insertBasketStore";
import { useTagStore } from "../../stores/tagStore";
import { exerciseCandidates } from "./similarExercises";
import styles from "./ExerciseMenu.module.css";

const ExerciseDialog = lazy(() => import("./ExerciseDialog"));

export type ExerciseMenuProps = {
  scope: string;
  title: string;
  resource?: Resource;
  resources: Resource[];
  disabled?: boolean;
  tabIndex?: number;
  basket?: InsertBasketItem[];
  replaceBasket?: (items: InsertBasketItem[]) => void;
  add: (row: Resource) => void;
  openCreator?: () => void;
  openSolution?: OpenSolution;
  openHints?: () => void;
  /** When false, hides .tex exercise entries and shows only fileActions. Defaults to true. */
  isExercise?: boolean;
  /** Placement of the dropdown menu relative to the trigger button. Defaults to "bottom-start". */
  menuPosition?: "bottom-start" | "bottom-end";
  /** Optional per-file actions unified inside the row menu. */
  fileActions?: {
    open?: () => void;
    reveal?: () => void;
    collections?: string[];
    onMove?: (collection: string) => void;
    onRemove?: () => void;
  };
  occurrence?: {
    add: () => void;
    edit: () => void;
    replace: (row: Resource) => void;
    answers: () => void;
    hints: () => void;
    mistakes: () => void;
    check: () => void;
    history: () => void;
    rubric?: () => void;
    variants?: () => void;
  };
};
export type ExercisePanel = "replace" | "similar" | "answers" | "hints" | "mistakes" | "check" | "history";

// Keep native selection and the context menu in text fields and embedded previews.
export function rowMenu(event: MouseEvent | KeyboardEvent) {
  if ("key" in event && !(event.key === "ContextMenu" || event.shiftKey && event.key === "F10")) return;
  if (!event.currentTarget.contains(event.target as Element)
    || (event.target as Element).closest("input,textarea,select,[contenteditable=true]")) return;
  const button = event.currentTarget.querySelector<HTMLButtonElement>("[data-exercise-menu]:enabled");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  button.focus();
  button.click();
}

// Large tables only mount the floating menu and compute candidates for the active row.
export function ExerciseMenu(props: ExerciseMenuProps) {
  const { t } = useTranslation();
  const {
    title, disabled, resource, resources, scope, occurrence, basket, replaceBasket, openSolution,
    isExercise = true, menuPosition = "bottom-start", fileActions,
  } = props;
  const [opened, setOpened] = useState(false);
  const [panel, setPanel] = useState<ExercisePanel>();
  const trigger = useRef<HTMLButtonElement>(null);
  const labelKey = isExercise ? "exerciseMenu.actions" : "database.table.rowActions";
  const button = <button type="button" className={styles.trigger} ref={trigger} disabled={disabled}
    data-exercise-menu="" tabIndex={props.tabIndex} aria-label={`${t(labelKey)} · ${title}`}
    aria-haspopup="menu" aria-expanded={opened} onClick={event => {
      event.stopPropagation();
      setOpened(!opened);
    }}><IconDots size={17} aria-hidden/></button>;
  if (disabled || !opened && !panel) return button;

  const taken = isExercise ? new Set(basket?.map(item => item.id)) : new Set<string>();
  const inBasket = isExercise && resource && taken.has(resource.id);
  const candidates = isExercise
    ? exerciseCandidates(resource, resources.filter(row => !taken.has(row.id)), useTagStore.getState().resourceTags)
    : [];
  const canReplace = isExercise && (occurrence ? candidates.length > 0 :
    replaceBasket && (inBasket ? candidates.length > 0 : !!basket?.length));
  const info = isExercise && resource ? solutionInfo(resource) : undefined;
  const canTeach = isExercise && (!!occurrence || (!!resource && !info?.answer && !!scope));
  const answers = isExercise
    ? (occurrence?.answers ?? (resource && !info?.answer && openSolution
      ? () => openSolution(resource.path, (info?.preferred ?? info?.final[0] ?? info?.active[0])?.id)
      : info?.active.length ? () => setPanel("answers") : undefined))
    : undefined;
  const hasTopFileActions = !!(fileActions?.open || fileActions?.reveal || (fileActions?.onMove && fileActions.collections?.length));
  const item = (key: string, Icon: typeof IconPlus, run?: () => void) => run &&
    <Menu.Item leftSection={<Icon size={16} stroke={1.7}/>} onClick={event => {
      event.stopPropagation();
      setOpened(false);
      run();
    }}>{t(key)}</Menu.Item>;
  return <div onClick={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}>
    {opened ? <Menu opened onChange={value => {
      setOpened(value);
      if (!value) requestAnimationFrame(() => {
        if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
      });
    }} width={255} position={menuPosition} withinPortal zIndex={310} shadow="md" offset={4}
      withInitialFocusPlaceholder={false} transitionProps={{ duration: 0 }}>
      <Menu.Target>{button}</Menu.Target>
      <Menu.Dropdown mah="min(80dvh, 500px)" style={{ overflowY: "auto" }}>
        <Menu.Label><Text size="xs" truncate>{title}</Text></Menu.Label>
        {fileActions && <>
          {item("database.actions.openInEditor", IconExternalLink, fileActions.open)}
          {item("database.actions.revealInExplorer", IconFolderOpen, fileActions.reveal)}
          {!!fileActions.collections?.length && fileActions.onMove && (
            <Menu.Sub withinPortal>
              <Menu.Sub.Target>
                <Menu.Sub.Item leftSection={<IconSwitchHorizontal size={16} stroke={1.7}/>}>
                  {t("database.actions.moveToCollection")}
                </Menu.Sub.Item>
              </Menu.Sub.Target>
              <Menu.Sub.Dropdown mah="min(60dvh, 360px)" style={{ overflowY: "auto" }}>
                <Menu.Label>{t("database.actions.moveTo")}</Menu.Label>
                {fileActions.collections.map(collectionName => (
                  <Menu.Item key={collectionName} onClick={event => {
                    event.stopPropagation();
                    setOpened(false);
                    fileActions.onMove?.(collectionName);
                  }}>
                    {collectionName}
                  </Menu.Item>
                ))}
              </Menu.Sub.Dropdown>
            </Menu.Sub>
          )}
        </>}
        {isExercise && <>
          {hasTopFileActions && <Menu.Divider/>}
          {item(basket ? "database.basket.append" : occurrence ? "creator.addNode" : "creator.add",
            IconPlus, occurrence?.add ?? (resource && !inBasket ? () => props.add(resource) : undefined))}
          {!!scope && item("Document Creator", IconFilePlus, props.openCreator)}
          {item("creator.editNode", IconPencil, occurrence?.edit)}
          {canReplace && item(basket ? "exerciseMenu.replaceBasket" : "exerciseMenu.replace", IconReplace, () => setPanel("replace"))}
          {item("answers.title", IconBooks, answers)}
          {canTeach && item("hints.title", IconBulb, occurrence?.hints ?? props.openHints ?? (() => setPanel("hints")))}
          {canTeach && item("mistakes.title", IconAlertTriangle, occurrence?.mistakes ?? (() => setPanel("mistakes")))}
          {item("exerciseMenu.rubric", IconListCheck, occurrence?.rubric)}
          {item("exerciseMenu.variants", IconVersions, occurrence?.variants)}
          {candidates.some(c => c.shared.length) && item("exerciseMenu.similar", IconZoomQuestion, () => setPanel("similar"))}
          {(!!scope || !!occurrence || !!fileActions?.onRemove) && <Menu.Divider/>}
          {!!scope && item(occurrence ? "composition.check" : "exerciseMenu.check", IconChecks, occurrence?.check ?? (() => setPanel("check")))}
          {item(occurrence ? "exerciseMenu.draftHistory" : "exerciseMenu.fileHistory", IconHistory, occurrence?.history ?? (() => setPanel("history")))}
        </>}
        {fileActions?.onRemove && <>
          {(isExercise || hasTopFileActions) && <Menu.Divider/>}
          <Menu.Item color="var(--app-danger)" leftSection={<IconTrash size={16} stroke={1.7}/>}
            onClick={event => {
              event.stopPropagation();
              setOpened(false);
              fileActions.onRemove?.();
            }}>
            {t("database.actions.removeFromDatabase")}
          </Menu.Item>
        </>}
      </Menu.Dropdown>
    </Menu> : button}
    {isExercise && panel && <Suspense fallback={<Text size="xs">{t("common.loading")}</Text>}>
      <ExerciseDialog {...props} panel={panel} candidates={candidates} onClose={() => {
        setPanel(undefined);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
      }}/>
    </Suspense>}
  </div>;
}
