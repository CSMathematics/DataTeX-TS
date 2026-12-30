import { useEffect, useState } from "react";
import {
  Alert, Autocomplete, Button, Checkbox, Group, Modal, NativeSelect, Select, SimpleGrid,
  Stack, Tabs, Text, Textarea, TextInput,
} from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { AssessmentFields, AssessmentSummary } from "./AssessmentFields";
import { assessmentForm, presetAssessment, readAssessment } from "./assessment";
import type { Resource } from "../../stores/databaseStore";
import type { DocumentDraft, DraftAction } from "./documentDraft";
import {
  defaults, engines, layouts, papers, personalTemplates, saveTemplate, sides, validSettings,
  type DocumentSettings, type PersonalTemplate, type Preset,
} from "./documentSettings";
import { isImage } from "./NodeEditor";
import { hintLanguages, hintModes, parseDeduction, deductionText, type HintOutput } from "./hints";
import styles from "./CreatorWorkspace.module.css";

type Choice = Preset & { name?: string };

export function TemplatePicker({ scope, value, disabled, onChange }: {
  scope: string; value?: Choice; disabled?: boolean; onChange: (choice?: Choice) => void;
}) {
  const { t, i18n } = useTranslation();
  let personal: PersonalTemplate[] = [];
  let failed = false;
  try { personal = personalTemplates(scope); } catch { failed = true; }
  const options = [
    { value: "", label: t("creator.page.plain") },
    ...layouts.map(layout => ({ value: layout, label: t(`creator.page.${layout}`) })),
    ...personal.map(p => ({ value: `personal:${p.name}`, label: `${p.name} · ${t(`creator.page.${p.layout}`)}` })),
  ];
  return <NativeSelect label={t("creator.page.template")} disabled={disabled} data={options}
    error={failed ? t("creator.page.storageError") : undefined}
    value={value?.name ? `personal:${value.name}` : value?.layout ?? ""} onChange={event => {
      const key = event.currentTarget.value;
      const layout = layouts.find(l => l === key);
      onChange(layout ? { layout, settings: defaults(layout, t("creator.page.studentName")), engine: "auto",
        assessment: layout === "exam" ? presetAssessment("hourly", i18n.language.startsWith("el")) : undefined }
        : personal.find(p => `personal:${p.name}` === key));
    }}/>;
}

export function DocumentSettingsDialog({ draft, scope, resources, disabled, onCancel, onApply, focus }: {
  focus?: "total" | "duration";
  draft: DocumentDraft; scope: string; resources: Resource[]; disabled: boolean; onCancel: () => void;
  onApply: (action: Extract<DraftAction, { type: "configure" }>) => void;
}) {
  const { t, i18n } = useTranslation();
  const label = (key: string) => t(`creator.page.${key}`);
  const [title, setTitle] = useState(draft.title);
  const [layout, setLayout] = useState(draft.type);
  const [enabled, setEnabled] = useState(!!draft.settings);
  const greek = i18n.language.startsWith("el");
  const [edited, setForm] = useState<ReturnType<typeof assessmentForm>>();
  const form = edited ?? (draft.assessment && assessmentForm(draft.assessment, greek));
  const [personalName, setPersonalName] = useState<string>();
  const [settings, setSettings] = useState(() => draft.settings ?? defaults(layout, label("studentName")));
  const [engine, setEngine] = useState(draft.engine);
  const [fonts, setFonts] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [hintMode, setHintMode] = useState<"none" | HintOutput["mode"]>(draft.hintOutput?.mode ?? "none");
  const [hintLanguage, setHintLanguage] = useState<HintOutput["language"]>(
    draft.hintOutput?.language ?? (i18n.language.startsWith("el") ? "el" : "en"));
  const [useDeduction, setUseDeduction] = useState(draft.hintOutput?.deduction != null);
  const [deduction, setDeduction] = useState(deductionText(draft.hintOutput?.deduction, i18n.language.startsWith("el")));
  useEffect(() => {
    let active = true;
    void invoke<string[]>("get_system_fonts").then(list => {
      if (active && Array.isArray(list)) setFonts(list);
    }).catch(() => { /* Manual entry remains available. */ });
    return () => { active = false; };
  }, []);
  const update = (patch: Partial<DocumentSettings>) => {
    setSettings(current => ({ ...current, ...patch }));
    setMessage("");
  };
  function choose(preset?: Choice) {
    setEnabled(!!preset);
    setPersonalName(preset?.name);
    setMessage("");
    if (!preset) return;
    if (preset.layout === "exam" && preset.assessment && (preset.name || !form)) {
      setForm(assessmentForm(preset.assessment, greek));
    }
    if (preset.name) {
      setSettings(preset.settings);
      setEngine(preset.engine);
    } else {
      const previous = defaults(layout, label("studentName"));
      update({
        studentFields: settings.studentFields === previous.studentFields ? preset.settings.studentFields : settings.studentFields,
        margins: sides.every(k => settings.margins[k] === previous.margins[k]) ? preset.settings.margins : settings.margins,
      });
    }
    setLayout(preset.layout);
  }
  const valid = validSettings(settings);
  const incompatible = !!settings.font.trim() && engine === "pdflatex";
  const activeLayout = enabled ? layout : draft.settings ? "worksheet" : draft.type;
  const exam = activeLayout === "exam";
  const assessment = edited ? readAssessment(edited) : draft.assessment;
  const invalidProfile = !!edited && !assessment;
  const deductionCents = parseDeduction(deduction);
  const hintInvalid = hintMode !== "none" && !exam && useDeduction && deductionCents === null;
  const hintOutput: HintOutput | undefined = hintMode === "none" || exam || hintInvalid ? undefined : {
    mode: hintMode, layout: activeLayout as Exclude<typeof activeLayout, "exam">, language: hintLanguage,
    ...(useDeduction ? { deduction: deductionCents! } : {}),
  };
  const images = resources.filter(r => isImage(r.path)).map(r => ({ value: r.id, label: r.path }));
  if (settings.logoId && !images.some(r => r.value === settings.logoId)) {
    images.push({ value: settings.logoId, label: `${label("unloaded")} · ${settings.logoId}` });
  }
  const field = (key: "subject" | "grade" | "group" | "date" | "author" | "header" | "footer") =>
    <TextInput key={key} label={label(key)} value={settings[key]} onChange={e => update({ [key]: e.currentTarget.value })}/>;
  function save() {
    try {
      const saved = saveTemplate(scope, { name, layout, settings, engine, assessment: exam ? assessment : undefined });
      setMessage(saved ? "saved" : "duplicate");
      if (saved) {
        setPersonalName(name.trim());
        setName("");
      }
    } catch { setMessage("storageError"); }
  }
  return <Modal opened title={label("settings")} size="lg" closeOnClickOutside={false}
    closeOnEscape={false} withCloseButton={false} onClose={onCancel}>
    <Stack gap="sm">
      <TemplatePicker scope={scope} value={enabled ? { layout, settings, engine, name: personalName } : undefined} onChange={choose}/>
      {!enabled && <Text size="sm" c="dimmed">{label("plainHint")}</Text>}
      <TextInput data-autofocus={!focus || undefined} required label={label("title")} value={title} onChange={e => setTitle(e.currentTarget.value)}/>
      {exam && <>
        <AssessmentFields focus={focus} form={form ?? assessmentForm({ totalPoints: 20, step: 0.25 }, greek)}
          onChange={next => { setForm(next); setMessage(""); }}/>
        {assessment && <AssessmentSummary assessment={assessment}/>}
      </>}
      {invalidProfile && <Alert role="alert" color="red">{t("assessment.invalid")}</Alert>}
      <Stack gap="xs">
        <Text fw={500} size="sm">{label("hintOutput")}</Text>
        {exam ? <Text size="xs" c="dimmed">{label("hintsExam")}</Text> : <>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
            <NativeSelect label={label("hintMode")} value={hintMode}
              onChange={e => { setHintMode(e.currentTarget.value as typeof hintMode); setMessage(""); }}
              data={hintModes.map(mode => ({ value: mode, label: t(`creator.page.hintModes.${mode}`) }))}/>
            <NativeSelect label={label("hintLanguage")} value={hintLanguage} disabled={hintMode === "none"}
              onChange={e => { setHintLanguage(e.currentTarget.value as HintOutput["language"]); setMessage(""); }}
              data={hintLanguages.map(language => ({ value: language, label: t(`creator.page.hintLanguages.${language}`) }))}/>
          </SimpleGrid>
          {hintMode !== "none" && <>
            <Checkbox label={label("hintDeduction")} checked={useDeduction}
              onChange={e => { setUseDeduction(e.currentTarget.checked); setMessage(""); }}/>
            {useDeduction && <TextInput label={label("hintDeductionPoints")} value={deduction} maxLength={8}
              error={deductionCents === null ? label("hintInvalid") : undefined}
              onChange={e => { setDeduction(e.currentTarget.value); setMessage(""); }}/>}
            <Text size="xs" c="dimmed">{label("hintHint")}</Text>
          </>}
        </>}
      </Stack>
      {enabled && <>
        <Tabs defaultValue="details">
          <Tabs.List>
            {["details", "student", "page"].map(k => <Tabs.Tab key={k} value={k} px="sm">{label(k)}</Tabs.Tab>)}
          </Tabs.List>
          <Tabs.Panel value="details" pt="sm">
            <Stack gap="xs">
              <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
                {field("subject")}{field("author")}{field("grade")}{field("group")}
              </SimpleGrid>
              {field("date")}
              <Select label={label("logo")} searchable clearable data={images} value={settings.logoId || null}
                nothingFoundMessage={t("common.noResults")} onChange={id => update({ logoId: id ?? "" })}/>
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="student" pt="sm">
            <Stack gap="xs">
              <Textarea label={label("studentFields")} description={label("studentHint")} minRows={2} autosize maxRows={5}
                value={settings.studentFields} onChange={e => update({ studentFields: e.currentTarget.value })}/>
              <Textarea label={label("instructions")} minRows={4} autosize maxRows={8} value={settings.instructions}
                onChange={e => update({ instructions: e.currentTarget.value })}/>
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="page" pt="sm">
            <Stack gap="xs">
              <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">{field("header")}{field("footer")}</SimpleGrid>
              <Checkbox label={label("numbers")} checked={settings.pageNumbers} onChange={e => update({ pageNumbers: e.currentTarget.checked })}/>
              <SimpleGrid cols={2} spacing="xs">
                <NativeSelect label={label("paper")} data={[...papers]} value={settings.paper}
                  onChange={e => update({ paper: e.currentTarget.value as DocumentSettings["paper"] })}/>
                <NativeSelect label={label("engine")} value={engine} data={engines.map(value => ({
                  value, label: value === "auto" ? label("auto") : value,
                }))} onChange={e => { setEngine(e.currentTarget.value as DocumentDraft["engine"]); setMessage(""); }}/>
              </SimpleGrid>
              <Text size="sm" fw={500}>{label("margins")}</Text>
              <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="xs">
                {sides.map(side => <TextInput key={side} type="number" min={10} max={50} label={label(side)}
                  value={settings.margins[side] || ""} onChange={e => update({
                    margins: { ...settings.margins, [side]: Number(e.currentTarget.value) },
                  })}/>)}
              </SimpleGrid>
              <Group align="end" gap="xs">
                <Autocomplete style={{ flex: "1 1 190px" }} label={label("font")} placeholder={label("auto")}
                  data={fonts} limit={20} value={settings.font} onChange={font => update({ font })}/>
                <NativeSelect w={110} label={label("size")} data={["10", "11", "12", "14"]} value={settings.fontSize}
                  onChange={e => update({ fontSize: Number(e.currentTarget.value) })}/>
              </Group>
              <Text size="xs" c="dimmed">{label("fontHint")}</Text>
            </Stack>
          </Tabs.Panel>
        </Tabs>
        {(!valid || incompatible) && <Alert role="alert" color="red">{label(incompatible ? "incompatible" : "invalid")}</Alert>}
        {hintInvalid && <Alert role="alert" color="red">{label("hintInvalid")}</Alert>}
        <details className={styles.personal}>
          <summary>{label("personal")}</summary>
          <Text size="xs" mt="xs">{label("personalHint")}</Text>
          <Group align="end" gap="xs">
            <TextInput style={{ flex: "1 1 180px" }} label={label("name")} value={name}
              onChange={e => { setName(e.currentTarget.value); setMessage(""); }}/>
            <Button variant="default" disabled={disabled || !name.trim() || !valid || incompatible || invalidProfile} onClick={save}>{label("store")}</Button>
          </Group>
          {message && <Text size="sm" role="status" c={message === "saved" ? undefined : "red"}>{label(message)}</Text>}
        </details>
      </>}
      <Group justify="end" className={styles.settingsActions}>
        <Button variant="default" onClick={onCancel}>{t("common.cancel")}</Button>
        <Button disabled={disabled || !title.trim() || enabled && (!valid || incompatible) || hintInvalid || invalidProfile}
          onClick={() => onApply({ type: "configure", title: title.trim(), layout: activeLayout, assessment,
            engine: enabled ? engine : draft.engine, settings: enabled ? settings : undefined, hintOutput })}>
          {t("common.save")}
        </Button>
      </Group>
    </Stack>
  </Modal>;
}
