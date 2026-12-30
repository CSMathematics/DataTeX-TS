import { useState } from "react";
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, Stack, Table, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { ExerciseProfile } from "../../types/exerciseProfile";
import {
  collectQuestions, proposeAllocation, proposeConversion, reserveChoices, scoreUpdates, targetScopes, weightValue,
  type PlanIssue, type PlanKind, type WeightMode,
} from "./allocation";
import type { DocumentNode, ScoreChange } from "./documentDraft";
import type { GradingRules } from "./gradingRules";
import { ScaleFields } from "./AssessmentFields";
import { parsePoints, pointsText } from "./points";

type Props = {
  kind: PlanKind;
  root: readonly DocumentNode[];
  labels: ReadonlyMap<string, string>;
  sources?: ReadonlyMap<string, { metadata?: ExerciseProfile }>;
  scale: { total: number | null; step: number | null };
  initialScope: string;
  rules?: GradingRules;
  disabled: boolean;
  onClose: () => void;
  onApply: (changes: ScoreChange[], scale?: { total: number; step: number }) => void;
};

export function AllocationDialog({ kind, root, labels, sources, scale, initialScope, rules,
  disabled, onClose, onApply }: Props) {
  const { t, i18n } = useTranslation();
  const greek = i18n.language.startsWith("el");
  const format = (n: number) => pointsText(n, greek);
  const kindLabel = (kind: string) => t(`creator.kinds.${kind}`);
  const scopes = targetScopes(root, labels, kindLabel);
  const [scope, setScope] = useState(initialScope === "" || scopes.some(item => item.nodeId === initialScope)
    ? initialScope : "");
  const [mode, setMode] = useState<WeightMode>("equal");
  const [form, setForm] = useState(() => ({
    points: pointsText(scale.total, greek), step: pointsText(scale.step, greek),
  }));
  const [locks, setLocks] = useState<Record<string, boolean>>({});
  const all = collectQuestions(root, labels, sources, scope || undefined, kindLabel);
  const convertingPaper = kind === "convert" && !scope;
  const target = convertingPaper ? parsePoints(form.points) ?? 0
    : scope ? scopes.find(item => item.nodeId === scope)?.target ?? 0 : scale.total ?? 0;
  const step = convertingPaper ? parsePoints(form.step) ?? 0 : scale.step ?? 0;
  const scaleChanged = convertingPaper && (target !== scale.total || step !== scale.step);
  const { items: collected, reserved, fixed, incompatible } = reserveChoices(all, rules, target, step, !scope);
  const originalLocks = new Map(collected.map(item => [item.key, item.locked]));
  const items = collected.map(item => ({ ...item, locked: locks[item.key] ?? item.locked }));
  const remaining = target - reserved;
  const proposal = kind === "allocate"
    ? proposeAllocation(items, remaining, step, mode)
    : proposeConversion(items, remaining, step);
  const changedCount = proposal.items.filter(item => item.changed || item.locked !== originalLocks.get(item.key)).length;
  const canApply = !disabled && !incompatible && !proposal.issue && (changedCount > 0 || scaleChanged);
  const scopeOptions = [
    { value: "", label: `${t("allocation.wholePaper")} · ${format(scale.total ?? 0)}` },
    ...scopes.map(item => ({ value: item.nodeId, label: `${item.label} · ${format(item.target)}` })),
  ];
  const modeName = (value: WeightMode) => t(`allocation.modes.${value}`);
  const issueMessage = (issue: PlanIssue) => {
    switch (issue.code) {
      case "noQuestions": return t("allocation.issue.noQuestions");
      case "targetMissing": return t("allocation.issue.targetMissing");
      case "targetNotMultiple": return t("allocation.issue.targetNotMultiple", {
        target: format(issue.target), step: format(issue.step) });
      case "lockedExceeds": return t("allocation.issue.lockedExceeds", {
        locked: format(issue.locked), target: format(issue.target) });
      case "lockedNotMultiple": return t("allocation.issue.lockedNotMultiple", {
        items: issue.items.join(", "), step: format(issue.step) });
      case "missingWeights": return t("allocation.issue.missingWeights", {
        mode: modeName(issue.mode), items: issue.items.join(", ") });
      case "invalidWeights": return t("allocation.issue.invalidWeights", {
        mode: modeName(issue.mode), items: issue.items.join(", ") });
      case "missingScores": return t("allocation.issue.missingScores", { items: issue.items.join(", ") });
      case "noUnlocked": return t("allocation.issue.noUnlocked");
      case "noPositiveScores": return t("allocation.issue.noPositiveScores");
    }
  };
  const weightText = (item: (typeof proposal.items)[number]) => {
    const weight = weightValue(item, mode);
    if (!weight.ok) return "—";
    return mode === "time" ? `${weight.value}′` : mode === "difficulty" ? `${weight.value}/5` : "1";
  };
  const deltaText = (item: (typeof proposal.items)[number]) => {
    if (item.next === undefined || item.current === undefined) return "—";
    const delta = item.next - item.current;
    return delta === 0 ? "0" : `${delta > 0 ? "+" : ""}${format(delta)}`;
  };

  return <Modal opened size="xl" title={t(kind === "allocate" ? "allocation.allocateTitle" : "allocation.convertTitle")}
    onClose={onClose} closeOnClickOutside={false} withCloseButton={false}>
    <Stack gap="sm">
      <NativeSelect label={t("allocation.scope")} value={scope} data={scopeOptions}
        onChange={event => setScope(event.currentTarget.value)}/>
      {kind === "allocate" && <>
        <NativeSelect label={t("allocation.mode")} value={mode}
          data={(["equal", "time", "difficulty"] as const).map(value => ({ value, label: modeName(value) }))}
          onChange={event => setMode(event.currentTarget.value as WeightMode)}/>
        <Text size="sm" c="dimmed">{t(`allocation.${mode}Help`)}</Text>
      </>}
      {convertingPaper && <>
        <ScaleFields form={form} update={patch => setForm({ ...form, ...patch })}/>
        {scopes.length > 0 && <Text size="xs" c="dimmed">{t("allocation.keepTargets")}</Text>}
      </>}
      {kind === "convert" && <Text size="sm">{t("allocation.convertHelp", {
        before: format(proposal.before), target: format(target), step: format(step) })}</Text>}
      {fixed && <Text size="sm">{t("rules.reserved", { n: format(reserved) })}</Text>}
      <Text size="sm" role="status">{t("allocation.totals", {
        before: format(proposal.before + reserved), target: format(target) })}</Text>
      <Text size="xs" c="dimmed">{t("allocation.rounding")}</Text>
      <Text size="xs" c="dimmed">{t("allocation.lockHelp")}</Text>
      {incompatible
        ? <Alert color="orange" role="alert">{t("rules.adjust")}</Alert>
        : proposal.issue && <Alert color="orange" role="alert">{issueMessage(proposal.issue)}</Alert>}
      <div style={{ overflowX: "auto" }} tabIndex={0} role="region" aria-label={t("allocation.preview")}>
        <Table verticalSpacing="xs" withTableBorder aria-label={t("allocation.preview")}
          style={{ minWidth: kind === "allocate" ? 620 : 520 }}>
          <Table.Thead><Table.Tr>
            <Table.Th>{t("allocation.question")}</Table.Th>
            {kind === "allocate" && <Table.Th>{t("allocation.weight")}</Table.Th>}
            <Table.Th>{t("allocation.current")}</Table.Th>
            <Table.Th>{t("allocation.new")}</Table.Th>
            <Table.Th>{t("allocation.difference")}</Table.Th>
            <Table.Th>{t("allocation.lock")}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {proposal.items.map(item => <Table.Tr key={item.key}>
              <Table.Td style={{ overflowWrap: "anywhere", minWidth: 170 }}>{item.label}</Table.Td>
              {kind === "allocate" && <Table.Td>{weightText(item)}</Table.Td>}
              <Table.Td style={{ fontVariantNumeric: "tabular-nums" }}>{item.current === undefined ? "—" : format(item.current)}</Table.Td>
              <Table.Td style={{ fontVariantNumeric: "tabular-nums" }}>{item.next === undefined ? "—" : format(item.next)}</Table.Td>
              <Table.Td style={{ fontVariantNumeric: "tabular-nums" }}>{deltaText(item)}</Table.Td>
              <Table.Td>
                <Checkbox aria-label={`${t("allocation.lock")} · ${item.label}`} checked={item.locked}
                  disabled={item.current === undefined && !item.locked}
                  onChange={event => setLocks({ ...locks, [item.key]: event.currentTarget.checked })}/>
              </Table.Td>
            </Table.Tr>)}
          </Table.Tbody>
        </Table>
      </div>
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm" role="status">
          {!incompatible && !proposal.issue && (changedCount ? t("allocation.changes", { n: changedCount })
            : t(scaleChanged ? "allocation.scaleOnly" : "allocation.noChanges"))}
        </Text>
        <Group gap="xs">
          <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
          <Button disabled={!canApply} onClick={() => {
            if (!canApply) return;
            const changes = scoreUpdates(proposal.items);
            if (scaleChanged) onApply(changes, { total: target, step });
            else onApply(changes);
          }}>{t("allocation.apply")}</Button>
        </Group>
      </Group>
    </Stack>
  </Modal>;
}
