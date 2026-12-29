import { v4 as uuid } from "uuid";

// Offsets in the LF-normalized document body, in textarea (UTF-16) units.
export interface QuestionPart {
  readonly partId: string;
  readonly start: number;
  readonly end: number;
  readonly included: boolean;
  readonly requires: readonly string[];
}
export type Parts = readonly QuestionPart[];
export type Questions = { readonly fingerprint: string; readonly parts: Parts };
export type QuestionSource = { fingerprint: string; body: string };

export function whole(body: string): Parts {
  return [{ partId: uuid(), start: 0, end: body.length, included: true, requires: [] }];
}

export function copyQuestions(questions: Questions): Questions {
  const ids = new Map(questions.parts.map(p => [p.partId, uuid()]));
  return { ...questions, parts: questions.parts.map(p => ({
    ...p, partId: ids.get(p.partId)!, requires: p.requires.map(id => ids.get(id)!),
  })) };
}

export function sourceOrder(parts: Parts) {
  return [...parts].sort((a, b) => a.start - b.start);
}

export function validQuestions(value: unknown, seen: Set<string>) {
  const q = value as Questions | undefined;
  if (typeof q?.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(q.fingerprint)
    || !Array.isArray(q.parts) || !q.parts.length || q.parts.length > 200) return false;
  const previous = new Map<string, boolean>();
  for (const p of q.parts as Parts) {
    if (typeof p?.partId !== "string" || !p.partId.trim() || seen.has(p.partId)
      || typeof p.included !== "boolean" || !Array.isArray(p.requires)
      || new Set(p.requires).size !== p.requires.length
      || p.requires.some(id => !previous.has(id) || (p.included && !previous.get(id)))
      || !Number.isInteger(p.start) || !Number.isInteger(p.end)
      || p.start < 0 || p.start >= p.end || p.end > 4 * 1024 * 1024) return false;
    seen.add(p.partId);
    previous.set(p.partId, p.included);
  }
  return q.parts.some(p => p.included)
    && sourceOrder(q.parts).every((p, i, all) => !i || all[i - 1].end === p.start);
}

export function linked(parts: Parts, p: QuestionPart) {
  return !!p.requires.length || parts.some(other => other.requires.includes(p.partId));
}

export function movePart(parts: Parts, index: number, step: 1 | -1) {
  const next = [...parts], other = index + step;
  if (!next[other] || next[Math.max(index, other)].requires.includes(next[Math.min(index, other)].partId)) {
    return parts;
  }
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

export function canToggle(parts: Parts, p: QuestionPart) {
  return p.included
    ? parts.some(other => other !== p && other.included)
      && !parts.some(other => other.included && other.requires.includes(p.partId))
    : !parts.some(other => !other.included && p.requires.includes(other.partId));
}

export function validRange(body: string, start: number, end: number) {
  return start >= 0 && end <= body.length && start < end && !!body.slice(start, end).trim()
    && !/[\uDC00-\uDFFF]/.test(body.charAt(start)) && !/[\uDC00-\uDFFF]/.test(body.charAt(end));
}

export type Mark = "prompt" | "split" | "ending";
export function mark(parts: Parts, body: string, start: number, end: number, mode: Mark): Parts {
  const ordered = sourceOrder(parts);
  if (mode !== "split") {
    const prompt = mode === "prompt";
    const edge = prompt ? ordered[0] : ordered[ordered.length - 1];
    const changed = prompt ? { ...edge, start: end } : { ...edge, end: start };
    if ((prompt ? body.slice(0, start) : body.slice(end)).trim() || !validRange(body, start, end)
      || !validRange(body, changed.start, changed.end) || linked(parts, edge)) return parts;
    return parts.map(p => p === edge ? changed : p);
  }
  const part = parts.find(p => p.start <= start && end <= p.end);
  if (!part || linked(parts, part) || (start !== end && !validRange(body, start, end))) return parts;
  // Keep whitespace at the edges with its question, never create blank parts.
  const cuts = [...new Set([start, end])].filter(at =>
    validRange(body, part.start, at) && validRange(body, at, part.end));
  if (!cuts.length || parts.length + cuts.length > 200) return parts;
  const split = [...cuts, part.end].map((to, i) => ({
    ...part, partId: i ? uuid() : part.partId, start: i ? cuts[i - 1] : part.start, end: to,
  }));
  return parts.flatMap(p => p === part ? split : [p]);
}

export function mergeNext(parts: Parts, index: number): Parts {
  const a = parts[index], b = parts[index + 1];
  if (!b || a.end !== b.start || linked(parts, a) || linked(parts, b) || a.included !== b.included) return parts;
  return [...parts.slice(0, index), { ...a, end: b.end }, ...parts.slice(index + 2)];
}
