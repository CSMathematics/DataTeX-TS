import { solutionInfo } from "../../components/database/solutionLinks";
import type { Resource } from "../../stores/databaseStore";
import { lines } from "../../types/exerciseProfile";

type Tags = Record<string, { name: string }[]>;
const fields = ["requiredConcepts", "learningObjectives", "exerciseTypes", "subsections",
  "sections", "chapters", "customTags", "title"] as const;
const normalize = (text: string) => text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ");

function terms(row: Resource, tags: Tags) {
  const metadata = row.metadata ?? {};
  return fields.map(field => {
    let values = lines(metadata[field]);
    if (field === "learningObjectives" && !values.length) values = lines(metadata.goals);
    if (field === "customTags" && tags[row.id]) values = tags[row.id].map(tag => tag.name);
    if (field === "title") {
      const name = row.title || row.path.split(/[/\\]/).pop() || "";
      values = name.replace(/\.tex$/i, "").match(/\p{L}{3,}/gu) ?? [];
    }
    return new Set(values.map(normalize).filter(Boolean));
  });
}

export function exerciseCandidates(source: Resource | undefined, resources: Resource[], tags: Tags) {
  const base = source && terms(source, tags);
  return resources.flatMap(row => {
    if (row.id === source?.id || row.path === source?.path || !/\.tex$/i.test(row.path)
      || solutionInfo(row).answer) return [];
    const shared = base ? terms(row, tags).flatMap((values, i) =>
      [...values].some(value => base[i].has(value)) ? [fields[i]] : []) : [];
    return [{ row, shared }];
  }).sort((a, b) => b.shared.length - a.shared.length);
}
