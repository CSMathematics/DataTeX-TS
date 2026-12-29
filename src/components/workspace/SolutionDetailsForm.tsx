import { useState } from "react";
import { Accordion, Button, Group, Select, SimpleGrid, Stack, TagsInput, Text, Textarea, TextInput } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { HierarchyEditor } from "../metadata/HierarchyEditor";
import { usePreambleOptions } from "../preambles/usePreambleOptions";
import type { SolutionFile, SolutionLibrary, SolutionMetadata } from "./useSolutionLibrary";
import type { SolutionSession } from "./SolutionEditor";
import { MethodFields } from "./MethodFields";
import { profileErrors } from "../../types/exerciseProfile";
import { profileEnabled } from "../../features/creator/availability";

export default function SolutionDetailsForm({ library, file, session, close }: {
  library: SolutionLibrary;
  file: SolutionFile;
  session: SolutionSession;
  close: () => void;
}) {
  const { t } = useTranslation();
  const { options } = usePreambleOptions();
  const [title, setTitle] = useState(file.title);
  const [metadata, setMetadata] = useState<SolutionMetadata>(file.metadata ?? {});
  const [hierarchy, setHierarchy] = useState<string | null>(null);
  const update = (patch: SolutionMetadata) => setMetadata((previous) => ({ ...previous, ...patch }));
  const sourceTags = library.defaults?.customTags ?? [];
  const engines = ["pdflatex", "xelatex", "lualatex", "latexmk"];
  const collection = file.collection ?? library.collection;
  const { estimatedMinutes, requiredConcepts } = profileErrors(metadata);
  const invalid = profileEnabled && !!(estimatedMinutes || requiredConcepts);
  async function submit() {
    if (invalid) return;
    const saved = file.path
      ? await library.change({ type: "details", title, metadata, expected: file.metadata ?? {} })
      : await session.saveWithDetails({ title, metadata });
    if (saved) close();
  }
  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          <Text size="sm" fw={500}>{t(`solution.${file.kind}`)} {file.number || ""}</Text>
          <Text size="xs" c="dimmed">{collection}</Text>
        </Group>
        <TextInput label={t("solution.title")} placeholder={t("solution.autoTitle")} maxLength={120}
          value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <TextInput data-autofocus label={t("solution.method")} value={metadata.solutionMethod ?? ""}
            placeholder={t("solution.methodExample")} maxLength={200}
            onChange={(e) => update({ solutionMethod: e.currentTarget.value })} />
          <TextInput type="date" label={t("solution.date")}
            value={metadata.date === undefined ? file.createdAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10) : metadata.date ?? ""}
            onChange={(e) => update({ date: e.currentTarget.value || null })} />
        </SimpleGrid>
        {profileEnabled && <MethodFields value={metadata} onChange={update}/>}
        <Textarea label={t("solution.description")} value={metadata.fileDescription ?? ""}
          autosize minRows={2} maxRows={5} onChange={(e) => update({ fileDescription: e.currentTarget.value })} />
        <TagsInput label={t("solution.tags")} value={metadata.customTags ?? []} data={sourceTags}
          onChange={(customTags) => update({ customTags })} />
        {sourceTags.length > 0 && <Button variant="subtle" size="compact-sm" w="fit-content"
          onClick={() => update({ customTags: Array.from(new Set([...(metadata.customTags ?? []), ...sourceTags])) })}>
          {t("solution.copyTags")}
        </Button>}
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <Select label={t("preambles.fieldLabel")} placeholder={t("solution.fromSource")} searchable clearable
            data={options} value={metadata.preambleId ?? null} onChange={(preambleId) => update({ preambleId })} />
          <Select label={t("solution.engine")} placeholder={t("solution.fromSource")} clearable
            data={engines} value={metadata.buildCommand ?? null} onChange={(buildCommand) => update({ buildCommand })} />
        </SimpleGrid>
        {collection && <Accordion variant="contained" value={hierarchy} onChange={setHierarchy}>
          <Accordion.Item value="hierarchy">
            <Accordion.Control>{t("solution.hierarchy")}</Accordion.Control>
            <Accordion.Panel>
              {hierarchy && <HierarchyEditor compact mode="view" collectionName={collection}
                selectedFieldId={metadata.fieldId ?? undefined} selectedChapterIds={metadata.chapters}
                selectedSectionIds={metadata.sections} selectedSubsectionIds={metadata.subsections}
                onChange={(values) => update({ ...values, fieldId: values.fieldId ?? null })} />}
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>}
        <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
          {file.path ?? t("solution.folder", { folder: file.kind === "proof" ? "Proofs" : "Solutions" })}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" disabled={invalid} loading={library.busy}>{t(file.path ? "workspace.save" : "solution.save")}</Button>
        </Group>
      </Stack>
    </form>
  );
}
