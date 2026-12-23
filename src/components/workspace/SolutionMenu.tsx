import { lazy, Suspense, useState } from "react";
import { ActionIcon, Button, Checkbox, Group, Loader, Menu, Modal, SegmentedControl, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconArchive, IconArchiveOff, IconArrowDown, IconArrowUp, IconCheck, IconChevronDown, IconCopy, IconEdit, IconFileDescription, IconLink, IconListDetails, IconPlus, IconRefresh, IconStar, IconStarFilled, IconUnlink, IconWriting } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import type { SolutionFile, SolutionKind, SolutionLibrary } from "./useSolutionLibrary";
import type { SolutionSession } from "./SolutionEditor";
import styles from "./WorkspaceLayout.module.css";

const SolutionDetailsForm = lazy(() => import("./SolutionDetailsForm"));
type Dialog = "create" | "rename" | "duplicate" | "link" | "details" | "organize" | "unlink";

export function SolutionMenu({ library, session, dirty, reveal }: {
  library: SolutionLibrary;
  session: SolutionSession | null;
  dirty: boolean;
  reveal: () => void;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<SolutionKind>("solution");
  const [linkPath, setLinkPath] = useState("");
  const [copyTags, setCopyTags] = useState(false);
  const [query, setQuery] = useState("");
  const { current, items, busy, failed } = library;
  if (!current) return <Button size="compact-xs" loading aria-label={t("common.loading")} />;
  if (failed) return (
    <Button size="compact-xs" color="var(--app-warning)" variant="light" onClick={library.retry}
      leftSection={<IconRefresh size={14} />}>{t("solution.retry")}</Button>
  );
  const active = items.filter((row) => !row.archived);
  const groups = [
    { name: "solution.finals", rows: active.filter((row) => row.finalized) },
    { name: "solution.drafts", rows: active.filter((row) => !row.finalized) },
  ];
  const archived = items.filter((row) => row.archived);
  const label = (item: SolutionFile) => item.title || (item.path
    ? `${t(`solution.${item.kind}`)} ${item.number}` : t(item.kind === "proof" ? "solution.unsavedProof" : "solution.unsaved"));
  const status = (item: SolutionFile) => item.content === null
    ? t("solution.missing") : t(item.finalized ? "solution.final" : "solution.draft");
  const open = async (mode: Dialog) => {
    session?.flush();
    if (mode === "link") {
      try {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const path = await open({ multiple: false, filters: [{ name: "LaTeX", extensions: ["tex"] }] });
        if (!path) return;
        setLinkPath(path);
      } catch (error) {
        notifications.show({ color: "red", message: String(error) });
        return;
      }
    }
    setQuery("");
    setCopyTags(mode === "create" && library.copyTags);
    setTitle(mode === "rename" ? current.title : "");
    setKind(mode === "duplicate" ? current.kind : library.defaultKind ?? current.kind);
    setDialog(mode);
  };
  const submit = async () => {
    const metadata = copyTags ? { customTags: library.defaults?.customTags } : undefined;
    const ok = dialog === "rename"
      ? await library.change({ type: "rename", title })
      : dialog === "link" ? await library.link(kind, title || linkPath.split(/[\\/]/).pop()!.replace(/\.tex$/i, ""), linkPath)
      : await library.create(kind, title, dialog === "duplicate" ? session!.editor.getValue() : "",
          dialog === "duplicate" ? { ...current.metadata, date: undefined } : metadata);
    if (ok) { setDialog(null); reveal(); }
  };
  const matches = (file: SolutionFile) => [label(file), file.metadata?.solutionMethod, file.metadata?.fileDescription,
    file.metadata?.customTags?.join(" "), file.path].join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const close = () => setDialog(null);
  const choose = (id: string) => { library.choose(id); close(); reveal(); };
  return (
    <>
      <Menu withinPortal position="bottom-end" width={286} shadow="md">
        <Menu.Target>
          <Button size="compact-xs" variant="default" className={styles.solutionMenu}
            aria-label={`${t("solution.manage")}: ${label(current)}`} title={current.path ?? t("solution.local")}
            rightSection={<IconChevronDown size={14} />} loading={busy}>
            <span>{label(current)}{dirty ? " •" : ""}</span>
          </Button>
        </Menu.Target>
        <Menu.Dropdown className={styles.dropdown}>
          <Menu.Label>{t("solution.completed", { count: active.filter((row) => row.finalized).length, total: active.length })}</Menu.Label>
          {groups.map(({ name, rows }) => rows.length > 0 && (
            <div key={name}>
            <Menu.Label>{t(name)}</Menu.Label>
            {rows.map((item) => (
            <Menu.Item key={item.id} title={item.path ?? undefined}
              leftSection={item.id === current.id ? <IconCheck size={15} /> : null}
              rightSection={item.preferred ? <IconStarFilled size={15} aria-label={t("solution.preferred")} /> :
                item.content === null ? <Text size="xs" c="var(--app-danger)">{status(item)}</Text> : null}
              onClick={() => choose(item.id)}>
              <Text size="sm" lineClamp={2}>{label(item)}</Text>
              {item.metadata?.solutionMethod && <Text size="xs" c="dimmed" lineClamp={1}>{item.metadata.solutionMethod}</Text>}
            </Menu.Item>
            ))}
            </div>
          ))}
          <Menu.Divider />
          <Menu.Item leftSection={<IconPlus size={15} />} onClick={() => open("create")}>{t("solution.create")}</Menu.Item>
          <Menu.Item leftSection={<IconLink size={15} />} onClick={() => open("link")}>{t("solution.link")}</Menu.Item>
          <Menu.Item leftSection={<IconListDetails size={15} />} onClick={() => open("organize")}>{t("solution.organize")}</Menu.Item>
          <Menu.Item leftSection={<IconFileDescription size={15} />} disabled={!session || current.content === null}
            onClick={() => open("details")}>{t("solution.details")}</Menu.Item>
          <Menu.Item leftSection={<IconCopy size={15} />} disabled={!session || (current.content === null && !dirty)}
            onClick={() => open("duplicate")}>{t("solution.duplicate")}</Menu.Item>
          {current.path && <Menu.Item leftSection={<IconEdit size={15} />} onClick={() => open("rename")}>
            {t("solution.rename")}
          </Menu.Item>}
          <Menu.Item leftSection={current.finalized ? <IconWriting size={15} /> : <IconCheck size={15} />}
            disabled={!session || current.content === null}
            onClick={() => current.finalized ? void library.change({ type: "reopen" }) : session?.finalize()}>
            {t(current.finalized ? "solution.reopen" : "solution.finalize")}
          </Menu.Item>
          {current.path && <Menu.Item leftSection={<IconArchive size={15} />}
            onClick={() => void library.change({ type: "archive" })}>{t("solution.archive")}</Menu.Item>}
          {current.path && <Menu.Item leftSection={<IconUnlink size={15} />}
            onClick={() => open("unlink")}>{t("solution.unlink")}</Menu.Item>}
          {archived.length > 0 && <Menu.Label>{t("solution.restore")}</Menu.Label>}
          {archived.map((item) => (
            <Menu.Item key={item.id} leftSection={<IconArchiveOff size={15} />} title={item.path ?? undefined}
              onClick={async () => { if (await library.change({ type: "restore" }, item.id)) reveal(); }}>
              {label(item)}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      <Modal opened={!!dialog} onClose={close} title={dialog && t(`solution.${dialog}`)}
        size={dialog === "organize" || dialog === "details" ? "lg" : "sm"} centered>
        {dialog === "details" && session ? (
          <Suspense fallback={<Loader size="sm" />}>
            <SolutionDetailsForm library={library} file={current} session={session} close={close} />
          </Suspense>
        ) : dialog === "unlink" ? (
          <Stack gap="sm">
            <Text size="sm">{t(dirty ? "solution.saveBeforeUnlink" : "solution.unlinkHint")}</Text>
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{current.path}</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>{t("common.cancel")}</Button>
              <Button loading={busy} disabled={dirty} onClick={async () => {
                if (await library.change({ type: "unlink" })) close();
              }}>{t("solution.unlink")}</Button>
            </Group>
          </Stack>
        ) : dialog === "organize" ? (
          <Stack gap="xs">
            <TextInput data-autofocus label={t("solution.search")} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
            {groups.map(({ name, rows }) => {
              const saved = rows.filter((item) => item.path);
              const filtered = rows.filter(matches);
              return filtered.length > 0 && <Stack key={name} gap={4}>
                <Text fw={600} size="sm">{t(name)} ({filtered.length})</Text>
                {filtered.map((item) => {
                  const index = saved.indexOf(item);
                  const starLabel = t(item.preferred ? "solution.unprefer" : "solution.prefer");
                  return <Group key={item.id} wrap="nowrap" gap={4} className={styles.solutionRow}>
                    <UnstyledButton className={styles.solutionName} disabled={busy} onClick={() => choose(item.id)}
                      aria-current={current.id === item.id ? "true" : undefined} title={item.path ?? undefined}>
                      <Text fw={current.id === item.id ? 700 : 500} size="sm" truncate>{label(item)}</Text>
                      <Text size="xs" c="dimmed" truncate>{item.metadata?.solutionMethod || item.path?.split(/[\\/]/).pop() || status(item)}</Text>
                    </UnstyledButton>
                    {item.finalized && <ActionIcon size={30} variant="subtle" color={item.preferred ? "yellow" : "gray"}
                      title={starLabel} aria-label={`${starLabel}: ${label(item)}`} aria-pressed={!!item.preferred}
                      disabled={busy || item.content === null} onClick={() => void library.change({ type: "prefer", preferred: !item.preferred }, item.id)}>
                      {item.preferred ? <IconStarFilled size={16} /> : <IconStar size={16} />}
                    </ActionIcon>}
                    {!!item.path && [true,false].map((up) => {
                      const moveLabel = t(up ? "solution.up" : "solution.down");
                      return <ActionIcon key={moveLabel} size={30} variant="subtle" color="var(--app-text-muted)"
                        aria-label={`${moveLabel}: ${label(item)}`} title={moveLabel}
                        disabled={busy || !!query || (up ? index === 0 : index === saved.length - 1)}
                        onClick={() => void library.change({ type: "move", up }, item.id)}>
                        {up ? <IconArrowUp size={16} /> : <IconArrowDown size={16} />}
                      </ActionIcon>;
                    })}
                  </Group>;
                })}
              </Stack>;
            })}
            {!active.some(matches) && <Text role="status" size="sm">{t("solution.noResults")}</Text>}
          </Stack>
        ) : (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <Stack gap="sm">
            {dialog !== "rename" && <SegmentedControl fullWidth value={kind}
              onChange={(value) => setKind(value as SolutionKind)}
              data={["solution", "proof"].map((value) => ({ value, label: t(`solution.${value}`) }))} />}
            <TextInput data-autofocus label={t("solution.title")} placeholder={t("solution.autoTitle")}
              value={title} onChange={(event) => setTitle(event.currentTarget.value)} maxLength={120} />
            {dialog === "create" && !!library.defaults?.customTags?.length &&
              <Checkbox checked={copyTags} onChange={(event) => setCopyTags(event.currentTarget.checked)} label={t("solution.copyTags")} />}
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
              {dialog === "rename" ? current.path : dialog === "link" ? linkPath : t("solution.folder", { folder: kind === "proof" ? "Proofs" : "Solutions" })}
            </Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setDialog(null)}>{t("common.cancel")}</Button>
              <Button type="submit" loading={busy} disabled={dialog === "duplicate" && !session}>{t("workspace.save")}</Button>
            </Group>
          </Stack>
        </form>)}
      </Modal>
    </>
  );
}
