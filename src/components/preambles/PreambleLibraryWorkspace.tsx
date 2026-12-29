import { Alert, Badge, Box, Button, Drawer, Group, Modal, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { AUTO_PREAMBLE_ID, inheritedPreamble, readPreambleReference } from "../../data/preambles";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";
import { PreambleDetails, preambleFileLabel } from "./PreambleDetails";
import { PreambleEditor } from "./PreambleEditor";
import { PreambleList } from "./PreambleList";
import { usePreambleLibrary } from "./usePreambleLibrary";

type Props = {
  activeFilePath?: string | null;
  activeFileSource?: string;
  activeFileEngine?: string;
  targetResourceId?: string;
  initialPreambleId?: string | null;
  requestKey?: number;
  navigationGuard: RefObject<((next: () => void) => void) | null>;
  onBack: () => void;
  onConfigure?: () => void;
  onOpenResource: (resource: Resource) => void;
};

export function PreambleLibraryWorkspace({
  activeFilePath, activeFileSource, activeFileEngine, targetResourceId, initialPreambleId,
  requestKey = 0, navigationGuard, onBack, onOpenResource, onConfigure,
}: Props) {
  const { t } = useTranslation();
  const collections = useDatabaseStore((state) => state.collections);
  const library = usePreambleLibrary({ activeFilePath, activeFileSource, activeFileEngine, targetResourceId });
  const {
    entries, autoEntry, builtinEntries, userEntries, selectedEntry: entry, selectedId,
    catalogStatus, defaultPreambleId, defaultEngine, activeFileResource: target,
    targetHasDocumentClass, targetSourceStatus, dirty, busy, operation, selectEntry,
    save, discardDraft, error, clearFeedback,
  } = library;

  const { ref, width } = useElementSize();
  const docked = width >= 820;
  const [listOpen, setListOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [drawer, setDrawer] = useState<"list" | "details" | null>(null);
  const [pending, setPending] = useState<{ run: () => void } | null>(null);
  const [create, setCreate] = useState<{ source?: string } | null>(null);
  const [name, setName] = useState("");
  const [collection, setCollection] = useState<string | null>(null);
  const [startFrom, setStartFrom] = useState<string | null>(null);
  const [choosingPath, setChoosingPath] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<{ message: string; error?: boolean } | null>(null);
  const appliedRequest = useRef<number | null>(null);
  const closeApproved = useRef(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  const requestTransition = useCallback((run: () => void) => {
    if (busy || choosingPath || pending) return;
    if (dirty) {
      clearFeedback();
      setPending({ run });
    } else {
      run();
    }
  }, [busy, choosingPath, pending, dirty, clearFeedback]);

  useLayoutEffect(() => {
    navigationGuard.current = requestTransition;
    return () => { navigationGuard.current = null; };
  }, [navigationGuard, requestTransition]);

  const targetAssignment = readPreambleReference(target?.metadata);
  const inherited = target ? inheritedPreamble(target.kind, defaultPreambleId) : defaultPreambleId;
  const effective = targetAssignment ?? inherited;
  const requested = initialPreambleId || (targetHasDocumentClass ? defaultPreambleId : effective);
  useEffect(() => {
    if (appliedRequest.current === requestKey || busy || pending || choosingPath) return;
    if (!initialPreambleId && catalogStatus === "loading") return;
    // A cross-collection ID may arrive after the initial render.
    const known = entries.some(({ id }) => id === requested);
    if (!known && catalogStatus !== "ready") return;
    appliedRequest.current = requestKey;
    setUnavailable(known ? null : requested);
    const fallback = entries.some(({ id }) => id === defaultPreambleId) ? defaultPreambleId : AUTO_PREAMBLE_ID;
    requestTransition(() => selectEntry(known ? requested : fallback));
  }, [busy, pending, choosingPath, catalogStatus, defaultPreambleId, entries, initialPreambleId, requested, requestKey, requestTransition, selectEntry]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat && dirty && !busy && !create && rename === null && !removing && !pending && !drawer) {
        void save();
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [busy, dirty, save, create, rename, removing, pending, drawer]);

  useEffect(() => {
    if (!dirty && !busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", beforeUnload);
    let active = true;
    const nativeListener = "__TAURI_INTERNALS__" in window
      ? getCurrentWindow().onCloseRequested((event) => {
          if (!active || closeApproved.current) return;
          event.preventDefault();
          requestTransition(() => {
            closeApproved.current = true;
            void getCurrentWindow().close().catch((reason) => {
              closeApproved.current = false;
              setLocalFeedback({ error: true, message: String(reason) });
            });
          });
        })
      : undefined;
    return () => {
      active = false;
      window.removeEventListener("beforeunload", beforeUnload);
      void nativeListener?.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [dirty, busy, requestTransition]);

  const continueTransition = async (keepChanges: boolean) => {
    if (busy || !pending) return;
    if (keepChanges) {
      if (!await save(true)) return;
    } else {
      discardDraft();
    }
    setPending(null);
    pending.run();
  };

  const select = (id: string) => {
    if (id === selectedId) {
      setDrawer(null);
      return;
    }
    requestTransition(() => {
      setDrawer(null);
      setUnavailable(null);
      setLocalFeedback(null);
      selectEntry(id);
    });
  };

  const openCreate = (source?: string) => requestTransition(() => {
    clearFeedback();
    setDrawer(null);
    setName(source && entry
      ? t("preambles.copyName", { defaultValue: "{{name}} copy", name: entry.label })
      : "");
    setCollection(entry && source ? entry.collection ?? collections[0]?.name ?? null : collections[0]?.name ?? null);
    setStartFrom(source ?? null);
    setLocalFeedback(null);
    setCreate({ source });
  });

  const createFile = async () => {
    if (!create || !collection || !name.trim() || choosingPath || busy) return;
    setChoosingPath(true);
    clearFeedback();
    setLocalFeedback(null);
    try {
      const base = name.trim().split(/[\\/]/).pop() || name.trim();
      const path = await saveDialog({
        defaultPath: /\.tex$/i.test(base) ? base : `${base}.tex`,
        filters: [{ name: "TeX", extensions: ["tex"] }],
      });
      if (path && await library.createPreamble(create.source ?? startFrom ?? "", path, collection)) {
        setUnavailable(null);
        setCreate(null);
      }
    } catch (reason) {
      setLocalFeedback({ error: true, message: String(reason) });
    } finally {
      setChoosingPath(false);
    }
  };

  const content = entry?.kind === "auto" ? library.autoContent : library.content;
  const loading = entry?.kind === "auto" ? library.autoLoading : library.loadingContent;
  const readError = entry?.kind === "auto" ? library.autoError ?? undefined : library.contentError;
  const canActOnContent = !loading && !readError && !busy;
  const targetName = target && preambleFileLabel(target);
  const effectiveName = entries.find(({ id }) => id === effective)?.label ?? effective;
  const targetHint = !target
    ? catalogStatus === "loading" && (targetResourceId || activeFilePath)
      ? t("preambles.loadingCatalog", { defaultValue: "Loading library preambles…" })
      : t("preambles.targetUnavailable", { defaultValue: "Choose a LaTeX file in the library first." })
    : targetSourceStatus === "loading"
      ? t("preambles.checkingTarget", { defaultValue: "Checking the file's LaTeX source…" })
      : targetSourceStatus === "error"
        ? t("preambles.targetReadError", { defaultValue: "The file's LaTeX source could not be read." })
        : targetHasDocumentClass
          ? t("preambles.embedded", { defaultValue: "This .tex file declares its own document class and uses its embedded preamble." })
          : t("preambles.effective", {
              defaultValue: "Uses {{name}} ({{source}}).", name: effectiveName,
              source: targetAssignment
                ? t("preambles.sourceAssigned", { defaultValue: "assigned to this file" })
                : target.kind === "file"
                  ? t("preambles.sourceDefault", { defaultValue: "from Compilation settings" })
                  : t("preambles.sourceInherited", { defaultValue: "no file-specific selection" }),
            });
  const canAssign = Boolean(target && targetSourceStatus === "ready" && !targetHasDocumentClass && entry);
  const canSave = dirty && !library.issue && canActOnContent;
  const preferAssignment = Boolean(targetResourceId && canAssign && !dirty);
  const busyModal = choosingPath || busy;
  const labelDetails = t("preambles.details", { defaultValue: "Details" });
  const labelBrowse = t("preambles.browse", { defaultValue: "Browse preambles" });
  const errorAlert = error && <Alert color="var(--app-danger)" role="alert">{error}</Alert>;
  const showStatus = library.issue || library.syncWarning || library.notice || library.testPdf ||
    operation === "test" || (catalogStatus === "ready" && library.missingReferences.length > 0) ||
    (!pending && !create && rename === null && !removing && (error || localFeedback));

  const showFile = (file: Resource) => requestTransition(() => onOpenResource(file));
  const openRename = () => {
    clearFeedback();
    setDrawer(null);
    setRename(entry?.label ?? "");
  };
  const openRemove = () => requestTransition(() => {
    clearFeedback();
    setDrawer(null);
    setRemoving(true);
  });
  const list = (
    <PreambleList autoEntry={autoEntry} builtinEntries={builtinEntries} userEntries={userEntries}
      selectedId={selectedId} onSelect={select} status={catalogStatus} onRetry={library.refresh} />
  );
  const details = entry && (
    <PreambleDetails key={entry.id} entry={entry} busy={busy} onOpenResource={showFile}
      onSetDefault={() => library.setAsDefault()} onDuplicate={() => openCreate(entry.id)}
      onRename={openRename} onRemove={openRemove} />
  );
  const reportExternal = async (action: () => Promise<void>, success?: string) => {
    try {
      await action();
      setLocalFeedback(success ? { message: success } : null);
    } catch (reason) {
      setLocalFeedback({ message: String(reason), error: true });
    }
  };

  return (
    <Box ref={ref} h="100%" bg="var(--app-bg)" style={{ minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <Group component="header" px="sm" py="xs" gap="xs" justify="space-between"
        style={{ borderBottom: "1px solid var(--app-border-color)", background: "var(--app-header-bg)", flexShrink: 0 }}>
        <Group gap="xs">
          <Button size="compact-sm" variant="subtle" disabled={busy} onClick={() => requestTransition(onBack)}>
            {t("preambles.back", { defaultValue: "Back" })}
          </Button>
          <Title order={2} size="h4" tabIndex={-1} ref={heading}>{t("preambles.title", { defaultValue: "Preambles" })}</Title>
        </Group>
        <Group gap="xs">
          {onConfigure && activeFilePath && target?.path === activeFilePath &&
            (targetHasDocumentClass || effective === selectedId) &&
            <Button size="compact-sm" variant="light" disabled={busy} onClick={() => requestTransition(onConfigure)}>
              Package Studio
            </Button>}
          <Button size="compact-sm" variant="default" {...(docked ? { "aria-expanded": listOpen } : { "aria-haspopup": "dialog" })}
            onClick={() => docked ? setListOpen(!listOpen) : setDrawer("list")}>{labelBrowse}</Button>
          <Button size="compact-sm" variant="default" disabled={!entry} {...(docked ? { "aria-expanded": detailsOpen } : { "aria-haspopup": "dialog" })}
            onClick={() => docked ? setDetailsOpen(!detailsOpen) : setDrawer("details")}>{labelDetails}</Button>
          <Button size="compact-sm" variant="light" disabled={busy} onClick={() => openCreate()}>
            {t("preambles.new", { defaultValue: "New preamble" })}
          </Button>
        </Group>
      </Group>

      <Box style={{ flex: 1, minHeight: 0, display: "flex" }}>
        {docked && listOpen && (
          <Box component="nav" aria-label={labelBrowse} w={216} style={{ flexShrink: 0, borderRight: "1px solid var(--app-border-color)" }}>{list}</Box>
        )}
        <Box component="section" aria-label={t("preambles.source", { defaultValue: "Preamble source" })}
          style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", overflow: "auto" }}>
          <Stack gap="xs" px="md" py="sm" style={{ flexShrink: 0, borderBottom: "1px solid var(--app-border-color)" }}>
            {(target || targetResourceId || activeFilePath) && (
              <Stack gap={4}>
                <Text size="sm" fw={600} style={{ overflowWrap: "anywhere" }}>{targetName ?? t("preambles.fileContext", { defaultValue: "File preamble" })}</Text>
                <Text size="sm" c="dimmed" role="status">{targetHint}</Text>
                {(canAssign || targetAssignment) && (
                  <Group gap="xs">
                    {canAssign && entry && targetAssignment !== entry.id && (
                      <Button size="compact-sm" variant={preferAssignment ? "filled" : "light"}
                        disabled={busy || dirty || Boolean(loading || readError)}
                        styles={{ root: { maxWidth: "100%", height: "auto", minHeight: 28 }, label: { whiteSpace: "normal" } }}
                        onClick={() => void library.assignToFile(entry.id)}>
                        {t("preambles.assignNamed", { defaultValue: "Assign “{{name}}” to this file", name: entry.label })}
                      </Button>
                    )}
                    {targetAssignment && (
                      <Button size="compact-sm" variant="subtle" disabled={busy} onClick={() => void library.assignToFile(null)}>
                        {t("preambles.clearAssignment", { defaultValue: "Clear assignment" })}
                      </Button>
                    )}
                  </Group>
                )}
              </Stack>
            )}
            {unavailable && (
              <Alert color="var(--app-warning)" role="status" withCloseButton onClose={() => setUnavailable(null)}
                closeButtonLabel={t("common.clear", { defaultValue: "Dismiss" })}>
                {t("preambles.unavailableEntry", { defaultValue: "Preamble “{{id}}” is unavailable. Select another preamble to continue.", id: unavailable })}
              </Alert>
            )}
            {catalogStatus === "error" && (
              <Group gap="xs">
                <Text size="sm" role="status">{t("preambles.catalogError", { defaultValue: "Some library preambles could not be loaded." })}</Text>
                <Button size="compact-sm" variant="subtle" onClick={() => void library.refresh()}>{t("preambles.retry", { defaultValue: "Retry" })}</Button>
              </Group>
            )}
            {entry && (
              <>
                <Group justify="space-between" gap="xs" align="flex-start">
                  <Group gap="xs" style={{ minWidth: 0 }}>
                    <Title order={3} size="h5" style={{ overflowWrap: "anywhere" }}>{entry.label}</Title>
                    {entry.kind !== "user" && <Badge variant="light" color="var(--app-text-muted)">{t("preambles.readOnly", { defaultValue: "Read-only" })}</Badge>}
                    {dirty && <Badge variant="light" color="var(--app-warning)">{t("preambles.unsaved", { defaultValue: "Unsaved" })}</Badge>}
                  </Group>
                  <Group gap="xs">
                    <Button size="compact-sm" variant="subtle" disabled={!canActOnContent || !content}
                      onClick={() => void reportExternal(() => writeText(content), t("preambles.copied", { defaultValue: "LaTeX source copied." }))}>
                      {t("preambles.copy", { defaultValue: "Copy source" })}
                    </Button>
                    {entry.kind !== "auto" && (
                      <Button size="compact-sm" variant="default" disabled={!canActOnContent || !content.trim() || Boolean(library.issue)}
                        loading={operation === "test"} onClick={() => void library.testCompile()}>
                        {t("preambles.testCompile", { defaultValue: "Test compile" })}
                      </Button>
                    )}
                    {entry.kind === "builtin" && (
                      <Button size="compact-sm" variant={preferAssignment ? "light" : "filled"} disabled={busy} onClick={() => openCreate(entry.id)}>
                        {t("preambles.duplicate", { defaultValue: "Create a copy" })}
                      </Button>
                    )}
                    {entry.kind === "user" && (
                      <Button size="compact-sm" variant={dirty ? "filled" : "default"} disabled={!canSave}
                        loading={operation === "save"} onClick={() => void save()}>
                        {t("common.save", { defaultValue: "Save" })}
                      </Button>
                    )}
                  </Group>
                </Group>
                <Text size="xs" c="dimmed">
                  {entry.kind === "auto"
                    ? t("preambles.autoDescription", { defaultValue: "Generated for {{engine}} from packages available on this system.", engine: defaultEngine })
                    : t("preambles.testHint", { defaultValue: "Test with {{engine}} using a minimal document.", engine: defaultEngine })}
                  {entry.kind === "builtin" && ` ${t("preambles.engineNotice", { defaultValue: "The editor shows the original template; engine lines are added when it compiles." })}`}
                </Text>
              </>
            )}
          </Stack>

          <Box style={{ flex: 1, minHeight: 140, display: "flex", flexDirection: "column" }}>
            {entry ? (
              <PreambleEditor key={entry.id} entryId={entry.id} name={entry.label} content={content} readOnly={library.readOnly}
                loading={loading} readError={readError}
                onRetry={entry.kind === "auto" ? library.retryAuto : library.retryRead} onChange={library.setContent} />
            ) : (
              <Text p="md" size="sm" c="dimmed" role="status">
                {catalogStatus === "loading"
                  ? t("preambles.loadingCatalog", { defaultValue: "Loading library preambles…" })
                  : t("preambles.selectPrompt", { defaultValue: "Browse preambles and select one to see its LaTeX source." })}
              </Text>
            )}
          </Box>
          {showStatus && <Stack gap={6} px="md" py="xs" style={{ flexShrink: 0, borderTop: "1px solid var(--app-border-color)" }}>
            {library.issue && <Text size="sm" c="var(--app-danger)" role="status">{t(`preambles.validation.${library.issue.code}`, { defaultValue: library.issue.message })}</Text>}
            {library.syncWarning && (
              <Group gap="xs">
                <Text size="sm" role="status">{library.syncWarning}</Text>
                <Button size="compact-sm" variant="light" disabled={busy} loading={operation === "sync"}
                  onClick={() => void library.retrySync()}>{t("preambles.retrySync", { defaultValue: "Retry library sync" })}</Button>
              </Group>
            )}
            {!pending && !create && rename === null && !removing && errorAlert}
            {library.notice && <Text size="sm" role="status">{library.notice}</Text>}
            {localFeedback && !create && <Text size="sm" c={localFeedback.error ? "red" : undefined} role={localFeedback.error ? "alert" : "status"}>{localFeedback.message}</Text>}
            {operation === "test" && <Text size="sm" role="status">{t("preambles.testing", { defaultValue: "Running test compile…" })}</Text>}
            {library.testPdf && (
              <Group gap="xs">
                <Text size="sm" role="status">{t("preambles.testPassed", { defaultValue: "Test compiled successfully." })}</Text>
                <Button size="compact-sm" variant="light" onClick={() => void reportExternal(() => openPath(library.testPdf!))}>
                  {t("preambles.openTestPdf", { defaultValue: "Open test PDF" })}
                </Button>
              </Group>
            )}
            {catalogStatus === "ready" && library.missingReferences.length > 0 && (
              <details>
                <Text component="summary" size="sm" style={{ cursor: "pointer" }}>
                  {t("preambles.missingAssignments", { defaultValue: "Files with unavailable preambles" })}
                </Text>
                {library.missingReferences.map((reference) => (
                  <Group key={reference.id} gap="xs" py={4}>
                    <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{reference.id}</Text>
                    {reference.users.map((file) => (
                      <Button key={file.id} size="compact-sm" variant="subtle" disabled={busy} onClick={() => showFile(file)}>
                        {preambleFileLabel(file)}
                      </Button>
                    ))}
                  </Group>
                ))}
              </details>
            )}
          </Stack>}
        </Box>
        {docked && detailsOpen && details && (
          <Box component="aside" aria-label={labelDetails} w={234} style={{ flexShrink: 0, borderLeft: "1px solid var(--app-border-color)" }}>{details}</Box>
        )}
      </Box>

      <Drawer opened={!docked && drawer !== null} onClose={() => setDrawer(null)}
        title={drawer === "list" ? labelBrowse : labelDetails} size={320}
        styles={{ body: { height: "calc(100% - 60px)", minHeight: 0, padding: 0 } }}>
        {drawer === "list" ? list : details}
      </Drawer>

      <Modal opened={pending !== null} onClose={() => setPending(null)} closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}
        title={t("preambles.unsavedChanges", { defaultValue: "Unsaved changes" })} centered>
        <Stack>
          <Text size="sm">{t("preambles.unsavedWarning", { defaultValue: "The selected preamble has edits that have not been saved to its .tex file." })}</Text>
          {errorAlert}
          <Group justify="flex-end" gap="xs">
            <Button data-autofocus variant="default" disabled={busy} onClick={() => setPending(null)}>
              {t("preambles.stay", { defaultValue: "Keep editing" })}
            </Button>
            <Button color="var(--app-danger)" variant="light" disabled={busy} onClick={() => void continueTransition(false)}>
              {t("preambles.discardChanges", { defaultValue: "Discard changes" })}
            </Button>
            <Button loading={operation === "save"} disabled={!canSave} onClick={() => void continueTransition(true)}>
              {t("preambles.saveAndContinue", { defaultValue: "Save and continue" })}
            </Button>
          </Group>
          {library.issue && <Text size="xs" c="dimmed">{t(`preambles.validation.${library.issue.code}`, { defaultValue: library.issue.message })}</Text>}
        </Stack>
      </Modal>

      <Modal opened={create !== null} onClose={() => setCreate(null)} closeOnClickOutside={!busyModal}
        closeOnEscape={!busyModal} withCloseButton={!busyModal} centered
        title={create?.source
          ? t("preambles.duplicateTitle", { defaultValue: "Create a copy" })
          : t("preambles.createTitle", { defaultValue: "New preamble" })}>
        <Stack component="form" onSubmit={(event) => { event.preventDefault(); void createFile(); }} gap="sm">
          <TextInput label={t("preambles.fileName", { defaultValue: "File name" })} data-autofocus required
            disabled={busyModal} value={name} onChange={(event) => setName(event.currentTarget.value)} />
          <Select label={t("preambles.collection", { defaultValue: "Collection" })} required disabled={busyModal || !collections.length}
            data={collections.map(({ name: value }) => value)} value={collection} onChange={setCollection} allowDeselect={false} />
          {!collections.length && <Text size="sm" role="status">{t("preambles.noCollections", { defaultValue: "Create a collection before adding a preamble." })}</Text>}
          {create?.source ? (
            <Text size="sm">{t("preambles.copySource", { defaultValue: "Copying {{name}}.", name: entries.find(({ id }) => id === create.source)?.label })}</Text>
          ) : (
            <Select label={t("preambles.startFrom", { defaultValue: "Start from" })} disabled={busyModal}
              data={[{ value: "", label: t("preambles.articleSkeleton", { defaultValue: "Basic article" }) }, ...entries.map(({ id, label }) => ({ value: id, label }))]}
              value={startFrom ?? ""} onChange={setStartFrom} allowDeselect={false} searchable />
          )}
          {localFeedback?.error && <Alert color="var(--app-danger)" role="alert">{localFeedback.message}</Alert>}
          {errorAlert}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" disabled={busyModal} onClick={() => setCreate(null)}>{t("common.cancel", { defaultValue: "Cancel" })}</Button>
            <Button type="submit" disabled={!name.trim() || !collection} loading={busyModal}>
              {t("preambles.chooseLocation", { defaultValue: "Choose file location…" })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={rename !== null} onClose={() => setRename(null)} closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}
        title={t("preambles.renameTitle", { defaultValue: "Rename preamble" })} centered>
        <Stack component="form" onSubmit={(event) => {
          event.preventDefault();
          if (rename?.trim()) void library.renameSelected(rename).then((ok) => { if (ok) setRename(null); });
        }}>
          <TextInput data-autofocus label={t("preambles.name", { defaultValue: "Name" })} value={rename ?? ""} disabled={busy}
            onChange={(event) => setRename(event.currentTarget.value)} />
          {errorAlert}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" disabled={busy} onClick={() => setRename(null)}>{t("common.cancel", { defaultValue: "Cancel" })}</Button>
            <Button type="submit" loading={operation === "rename"} disabled={!rename?.trim()}>{t("common.save", { defaultValue: "Save" })}</Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={removing} onClose={() => setRemoving(false)} closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}
        title={t("preambles.deleteTitle", { defaultValue: "Remove preamble" })} centered>
        <Stack>
          <Text size="sm">{t("preambles.deleteConfirm", { defaultValue: "Remove “{{name}}” from the library?", name: entry?.label })}</Text>
          <Text size="sm">{t("preambles.removeKeepsFile", { defaultValue: "The .tex file will stay on disk." })}</Text>
          {entry?.isDefault && <Text size="sm">{t("preambles.removeResetsDefault", { defaultValue: "The compilation default will return to Auto." })}</Text>}
          {Boolean(entry?.usageCount) && (
            <Alert color="var(--app-warning)">
              <Text size="sm">{t("preambles.reassignBeforeRemove", { defaultValue: "Change or clear these file assignments before removing this preamble." })}</Text>
              {entry?.usedBy.map((file) => (
                <Button key={file.id} variant="subtle" size="compact-sm" onClick={() => showFile(file)}>
                  {preambleFileLabel(file)}
                </Button>
              ))}
            </Alert>
          )}
          {errorAlert}
          <Group justify="flex-end" gap="xs">
            <Button data-autofocus variant="default" disabled={busy} onClick={() => setRemoving(false)}>{t("common.cancel", { defaultValue: "Cancel" })}</Button>
            <Button color="var(--app-danger)" disabled={Boolean(entry?.usageCount) || !entry || catalogStatus !== "ready"} loading={operation === "remove"}
              onClick={() => void library.removeSelected().then((ok) => { if (ok) setRemoving(false); })}>
              {t("preambles.remove", { defaultValue: "Remove" })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Box>
  );
}
