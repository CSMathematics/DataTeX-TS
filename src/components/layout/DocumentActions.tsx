import React from "react";
import { Menu, Tooltip } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faChevronDown,
  faCopy,
  faDatabase,
  faExchangeAlt,
  faFilePdf,
  faPlay,
  faPlus,
  faStop,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import classes from "./DocumentActions.module.css";

export interface DocumentCollection {
  name: string;
}

interface DocumentActionsProps {
  solution?: boolean;
  isTexFile: boolean;
  isCompiling?: boolean;
  selectedEngine: string;
  onCompile: () => void;
  onStopCompile?: () => void;
  onSelectEngine: (engine: string) => void;
  collection?: string;
  collections: DocumentCollection[];
  onAddToCollection: (collectionName: string) => void | Promise<void>;
  onRemoveFromCollection: () => void | Promise<void>;
  onMoveToCollection: (collectionName: string) => void | Promise<void>;
  onCopyToCollection?: (collectionName: string) => void | Promise<void>;
  showPdf?: boolean;
  onTogglePdf?: () => void;
}

const PRIMARY_ENGINES = [
  { id: "pdflatex", labelKey: "editorActionBar.enginePdfLaTeX" },
  { id: "xelatex", labelKey: "editorActionBar.engineXeLaTeX" },
  { id: "lualatex", labelKey: "editorActionBar.engineLuaLaTeX" },
  { id: "pythontex", labelKey: "editorActionBar.enginePythonTeX" },
];

const AUX_ENGINES = [
  { id: "latex", labelKey: "editorActionBar.engineLaTeX" },
  { id: "bibtex", labelKey: "editorActionBar.engineBibTeX" },
  { id: "biber", labelKey: "editorActionBar.engineBiber" },
];

interface EngineItemProps {
  id: string;
  labelKey: string;
  selected: boolean;
  onSelect: (engine: string) => void;
}

const EngineItem: React.FC<EngineItemProps> = ({
  id,
  labelKey,
  selected,
  onSelect,
}) => {
  const { t } = useTranslation();
  return (
    <Menu.Item
      onClick={() => onSelect(id)}
      fw={selected ? 700 : undefined}
      rightSection={
        selected ? <span className={classes.check}>✓</span> : undefined
      }
    >
      {t(labelKey)}
    </Menu.Item>
  );
};

interface RowActionProps {
  title: string;
  icon: IconDefinition;
  variant?: "move";
  onClick: () => void;
}

/* An icon-only collection verb. Mantine's Menu.Item supplies the menuitem
   role, focus management and arrow-key behavior; the accessible name and the
   tooltip spell out what the action does, so no text column is needed. */
const RowAction: React.FC<RowActionProps> = ({ title, icon, variant, onClick }) => (
  <Menu.Item
    className={`${classes.collectionAction} ${
      variant === "move" ? classes.collectionActionMove : ""
    }`}
    title={title}
    aria-label={title}
    onClick={onClick}
  >
    <FontAwesomeIcon icon={icon} className={classes.collectionActionIcon} />
  </Menu.Item>
);

export const DocumentActions: React.FC<DocumentActionsProps> = ({
  solution = false,
  isTexFile,
  isCompiling = false,
  selectedEngine,
  onCompile,
  onStopCompile,
  onSelectEngine,
  collection,
  collections,
  onAddToCollection,
  onRemoveFromCollection,
  onMoveToCollection,
  onCopyToCollection,
  showPdf,
  onTogglePdf,
}) => {
  const { t } = useTranslation();
  const isStoppable = isCompiling && Boolean(onStopCompile);
  const compileDisabled = !isTexFile || (isCompiling && !onStopCompile);

  const compileTooltip = solution
    ? `${t(isStoppable ? "solution.stop" : "solution.compile")} (${selectedEngine})`
    : !isTexFile
      ? t("documentActions.compileUnavailable")
      : isCompiling
        ? t("documentActions.compiling")
        : t("editorActionBar.compileTooltip", { engine: selectedEngine });

  const handleConfirmRemove = async () => {
    if (window.confirm(t("editorActionBar.confirmRemoveFromCollection"))) {
      await onRemoveFromCollection();
    }
  };

  // Collections this document is not in yet: they are the targets of both the
  // "Move to..." and the "Copy to..." sections.
  const otherCollections = collections.filter(
    (item) => item.name !== collection,
  );

  return (
    <div className={classes.bar}>
      {/* Compile: filled split button, the primary action of the document */}
      <div className={`${classes.split} ${isStoppable ? classes.danger : ""}`}>
        <Tooltip label={compileTooltip} withArrow openDelay={400}>
          <span className={classes.slot}>
            <button
              type="button"
              className={classes.main}
              data-perf-target="compile-document"
              onClick={isStoppable ? onStopCompile : onCompile}
              disabled={compileDisabled}
              aria-label={solution ? compileTooltip : t("editorActionBar.compileAria", {
                engine: selectedEngine,
              })}
            >
              <FontAwesomeIcon
                icon={isStoppable ? faStop : faPlay}
                className={classes.icon}
              />
              <span className={classes.label}>
                {isStoppable
                  ? t("documentActions.stop")
                  : t("documentActions.compile")}
              </span>
            </button>
          </span>
        </Tooltip>

        <Menu shadow="md" width={200} position="bottom-end" withinPortal>
          <Menu.Target>
            <button
              type="button"
              className={classes.arrow}
              disabled={compileDisabled}
              aria-label={t("editorActionBar.selectEngineAria")}
              aria-haspopup="menu"
            >
              <FontAwesomeIcon
                icon={faChevronDown}
                className={classes.arrowIcon}
              />
            </button>
          </Menu.Target>
          <Menu.Dropdown bg="var(--mantine-color-default)">
            <Menu.Label>{t("editorActionBar.selectEngineLabel")}</Menu.Label>
            {PRIMARY_ENGINES.filter((engine) => !solution || engine.id !== "pythontex").map((engine) => (
              <EngineItem
                key={engine.id}
                id={engine.id}
                labelKey={engine.labelKey}
                selected={selectedEngine === engine.id}
                onSelect={onSelectEngine}
              />
            ))}
            {!solution && <Menu.Divider />}
            {!solution && AUX_ENGINES.map((engine) => (
              <EngineItem
                key={engine.id}
                id={engine.id}
                labelKey={engine.labelKey}
                selected={selectedEngine === engine.id}
                onSelect={onSelectEngine}
              />
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>

      {/* Collection: one permanent slot, two states */}
      <Menu shadow="md" width={260} position="bottom-end" withinPortal>
        <Menu.Target>
          <button
            type="button"
            className={`${classes.menuButton} ${
              collection ? classes.secondaryActive : classes.secondary
            }`}
            aria-haspopup="menu"
            aria-label={
              collection
                ? t("editorActionBar.inCollectionAria", { collection })
                : t("editorActionBar.addToCollectionAria")
            }
          >
            <FontAwesomeIcon
              icon={collection ? faDatabase : faPlus}
              className={classes.icon}
            />
            <span className={classes.label}>
              {collection ?? t("documentActions.addToCollection")}
            </span>
            <FontAwesomeIcon
              icon={faChevronDown}
              className={classes.arrowIcon}
            />
          </button>
        </Menu.Target>
        <Menu.Dropdown
          bg="var(--mantine-color-default)"
          className={classes.collectionDropdown}
          style={{
            border: "1px solid var(--mantine-color-default-border)",
          }}
        >
          {/* One tight row per collection. When the document is already in a
              collection, the row ends in two icon actions (copy / move);
              otherwise the whole row is the "add" action. */}
          <div className={classes.collectionList}>
            {(collection ? otherCollections : collections).length > 0 ? (
              (collection ? otherCollections : collections).map((item) =>
                collection ? (
                  <div key={item.name} className={classes.collectionRow}>
                    <span className={classes.collectionName} title={item.name}>
                      <FontAwesomeIcon
                        icon={faDatabase}
                        className={classes.collectionDatabaseIcon}
                      />
                      <span>{item.name}</span>
                    </span>
                    <div className={classes.collectionRowActions}>
                      {onCopyToCollection && (
                        <RowAction
                          icon={faCopy}
                          title={t("editorActionBar.copyToItemTitle", {
                            collection: item.name,
                          })}
                          onClick={() => onCopyToCollection(item.name)}
                        />
                      )}
                      <RowAction
                        icon={faExchangeAlt}
                        variant="move"
                        title={t("editorActionBar.moveToItemTitle", {
                          collection: item.name,
                        })}
                        onClick={() => onMoveToCollection(item.name)}
                      />
                    </div>
                  </div>
                ) : (
                  <Menu.Item
                    key={item.name}
                    leftSection={
                      <FontAwesomeIcon
                        icon={faPlus}
                        style={{ width: 12, height: 12 }}
                      />
                    }
                    title={t("editorActionBar.addToItemTitle", {
                      collection: item.name,
                    })}
                    onClick={() => onAddToCollection(item.name)}
                  >
                    {item.name}
                  </Menu.Item>
                ),
              )
            ) : (
              <p className={classes.collectionEmpty}>
                {collection
                  ? t("editorActionBar.noOtherCollectionsFound")
                  : t("editorActionBar.noCollectionsFound")}
              </p>
            )}
          </div>

          {/* The document's own row only offers leaving it. */}
          {collection ? (
            <>
              <Menu.Divider />
              <Menu.Item
                color="var(--app-danger)"
                leftSection={
                  <FontAwesomeIcon icon={faTrash} style={{ width: 12 }} />
                }
                onClick={handleConfirmRemove}
              >
                {t("editorActionBar.removeFromCollection")}
              </Menu.Item>
            </>
          ) : null}
        </Menu.Dropdown>
      </Menu>

      {/* PDF preview toggle */}
      {onTogglePdf && (
        <Tooltip label={t(solution ? "workspace.pair.solutionPdf" : "editorActionBar.togglePdfTooltip")}>
          <button
            type="button"
            className={`${classes.iconButton} ${
              showPdf ? classes.iconButtonActive : ""
            }`}
            onClick={onTogglePdf}
            aria-pressed={Boolean(showPdf)}
            aria-label={t(solution ? "workspace.pair.solutionPdf" : "editorActionBar.togglePdfAria")}
          >
            <FontAwesomeIcon icon={faFilePdf} className={classes.icon} style={{ width: 22, height: 22 }} />
          </button>
        </Tooltip>
      )}
    </div>
  );
};
