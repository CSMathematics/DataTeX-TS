import { invoke } from "@tauri-apps/api/core";
import { Alert, Button, Group, Select, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AUTO_PREAMBLE_ID, inheritedPreamble } from "../../data/preambles";
import { useSettingsStore } from "../../stores/settingsStore";
import { usePreambleOptions } from "./usePreambleOptions";

export interface OpenPreamblesDetail {
  preambleId?: string;
  resourceId?: string;
}

const INHERIT = "__inherit__";

export function FilePreambleField({ resourceId, kind, value, onChange }: {
  resourceId: string;
  kind: "file" | "document";
  value?: string | null;
  onChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const defaultId = useSettingsStore((state) => state.settings.compilation.defaultFilePreamble);
  const { options, status, retry } = usePreambleOptions();
  const [source, setSource] = useState<{ id: string; embedded?: boolean }>();

  useEffect(() => {
    let active = true;
    void invoke<boolean | null>("get_tex_file_preamble_state_cmd", { resourceId }).then(
      (embedded) => { if (active) setSource({ id: resourceId, embedded: embedded ?? undefined }); },
      () => { if (active) setSource({ id: resourceId }); },
    );
    return () => { active = false; };
  }, [resourceId]);

  const embedded = source?.id === resourceId ? source.embedded : undefined;
  const effective = value || inheritedPreamble(kind, defaultId);
  const option = (id: string) => options.find(({ value: optionId }) => optionId === id);
  const selected = value ? option(value) : undefined;
  const missing = embedded !== true && status === "ready" && !option(effective);
  const sourceLabel = value
    ? t("preambles.sourceAssigned", { defaultValue: "assigned to this file" })
    : kind === "file"
      ? t("preambles.sourceDefault", { defaultValue: "from Compilation settings" })
      : t("preambles.generated", { defaultValue: "Generated" });
  const description = embedded
    ? t("preambles.embedded", { defaultValue: "This .tex file declares its own document class and uses its embedded preamble." })
    : embedded === undefined
      ? t("preambles.selectedForFragment", { defaultValue: "For a LaTeX fragment: {{name}} ({{source}}).", name: option(effective)?.label ?? effective, source: sourceLabel })
      : t("preambles.effective", { defaultValue: "Uses {{name}} ({{source}}).", name: option(effective)?.label ?? effective, source: sourceLabel });

  const openLibrary = () => {
    window.dispatchEvent(new CustomEvent<OpenPreamblesDetail>("datatex:open-preambles", {
      detail: { resourceId, preambleId: embedded ? undefined : effective },
    }));
  };

  return (
    <Stack gap={6}>
      <Select
        label={t("preambles.fieldLabel", { defaultValue: "Preamble" })}
        description={description}
        data={[
          {
            value: INHERIT,
            label: kind === "file"
              ? t("preambles.inheritDefault", { defaultValue: "Use the compilation default" })
              : t("preambles.inheritDocument", { defaultValue: "No file-specific selection" }),
          },
          ...options,
          ...(value && !selected ? [{ value, label: value }] : []),
        ]}
        value={value || INHERIT}
        disabled={embedded === true}
        allowDeselect={false}
        searchable
        onChange={(next) => {
          if (next) onChange(next === INHERIT ? null : next);
        }}
      />
      <Button variant="subtle" size="compact-sm" px="xs" w="fit-content" onClick={openLibrary}
        data-preamble-entry={`metadata-${resourceId}`}>
        {t("preambles.viewInLibrary", { defaultValue: "View in Preamble Library" })}
      </Button>
      {embedded && value && (
        <Button size="compact-sm" variant="subtle" w="fit-content" onClick={() => onChange(null)}>
          {t("preambles.clearAssignment", { defaultValue: "Clear assignment" })}
        </Button>
      )}
      {status === "loading" && (
        <Text size="xs" c="dimmed" role="status">{t("preambles.loadingCatalog", { defaultValue: "Loading library preambles…" })}</Text>
      )}
      {status === "error" && (
        <Group gap="xs">
          <Text size="sm" role="status">{t("preambles.catalogError", { defaultValue: "Some library preambles could not be loaded." })}</Text>
          <Button size="compact-sm" variant="subtle" onClick={retry}>{t("preambles.retry", { defaultValue: "Retry" })}</Button>
        </Group>
      )}
      {missing && (
        <Alert color="var(--app-warning)" variant="light" role="status" title={t("preambles.missingSelection", { defaultValue: "Preamble unavailable" })}>
          <Stack gap="xs">
            <Text size="sm">{t("preambles.missingSelectionHelp", { defaultValue: "Choose an available preamble before compiling this fragment." })}</Text>
            <Group gap="xs">
              <Button size="compact-sm" variant="light" onClick={() => onChange(AUTO_PREAMBLE_ID)}>
                {t("preambles.useAuto", { defaultValue: "Use Auto for this file" })}
              </Button>
              {value && (
                <Button size="compact-sm" variant="subtle" onClick={() => onChange(null)}>
                  {t("preambles.clearAssignment", { defaultValue: "Clear assignment" })}
                </Button>
              )}
            </Group>
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}
