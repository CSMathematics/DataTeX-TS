import type { DocumentNode } from "./documentDraft";
import { questionTypes as profileTypes } from "../../types/exerciseProfile";

export const questionTypes = profileTypes.filter(type => type !== "other");
export type QuestionType = typeof questionTypes[number];
export interface ExamFields {
  readonly examLabel?: string;
  readonly questionType?: QuestionType;
}

export function validExamFields(value: ExamFields, kind = "exercise") {
  const { examLabel, questionType } = value;
  return (questionType === undefined || kind === "exercise" && questionTypes.includes(questionType))
    && (examLabel === undefined || (kind === "exercise" || kind === "section" || kind === "subsection")
      && typeof examLabel === "string" && examLabel.trim() !== "" && [...examLabel].length <= 40
      && !/[\p{Cc}]/u.test(examLabel));
}

// Keep in sync with composition/layout.rs. Only visible numbered positions
// consume a slot. Prompts and unnumbered containers share their parent's counter.
export function examLabels(root: readonly DocumentNode[], greek: boolean) {
  const letters = greek ? "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const labels = new Map<string, string>();
  function next(parent: string, depth: number, index: number, label?: string) {
    if (label) return label.trim();
    if (depth === 1) return parent + index;
    let text = "";
    for (let n = index; n > 0; n = Math.floor((n - 1) / letters.length)) {
      text = letters[(n - 1) % letters.length] + text;
    }
    return depth === 0 ? text : `${text.toLowerCase()})`;
  }
  function visit(nodes: readonly DocumentNode[], parent: string, depth: number, counter: number): number {
    for (const n of nodes) {
      if (!n.visible) continue;
      const numbered = n.numbered && ["exercise", "section", "subsection"].includes(n.kind);
      const label = numbered ? next(parent, depth, ++counter, n.examLabel) : parent;
      if (numbered) labels.set(n.nodeId, label);
      const level = depth + Number(numbered);
      let child = 0;
      if (n.questions?.numberParts) {
        for (const p of n.questions.parts) {
          if (p.included) labels.set(p.partId, next(label, numbered ? level : 2, ++child, p.examLabel));
        }
      }
      const end = visit(n.children, label, level, numbered ? child : counter);
      if (!numbered) counter = end;
    }
    return counter;
  }
  visit(root, "", 0, 0);
  return labels;
}
