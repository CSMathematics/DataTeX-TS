import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import { prepareProfile, profileErrors } from "../../types/exerciseProfile";
import { DynamicMetadataEditor } from "./DynamicMetadataEditor";
import { ExerciseSummary } from "./ExerciseSummary";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("./HierarchyEditor", () => ({ HierarchyEditor: () => null }));
vi.mock("../preambles/FilePreambleField", () => ({ FilePreambleField: () => null }));

const row = { id: "q", kind: "file", collection: "math", path: "Άσκηση.tex",
  metadata: { difficulty: 0, goals: "Όρια", customTags: ["Άλγεβρα"], privateNote: "private" } };
const save = vi.fn(async (_id, _kind, metadata, _check) => metadata);
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  useDatabaseStore.setState({ dbPath: "db", getResourceById: async () => row, allLoadedResources: [row] });
  useTypedMetadataStore.setState({ loadAllLookupData: async () => {}, loadTypedMetadata: async () => null,
    saveTypedMetadata: save });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const input = (key: string) => screen.getByLabelText(`exerciseProfile.${key}`, { selector: "input,textarea" });
function change(key: string, value: string) {
  fireEvent.change(input(key), { target: { value } });
}
async function select(key: string, option: string) {
  fireEvent.click(screen.getByLabelText(key, { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

it("edits legacy metadata, validates locally and shares the saved profile with readers", async () => {
  render(<MantineProvider env="test"><DynamicMetadataEditor resourceId="q" resourceType="file"/></MantineProvider>);
  const submit = await screen.findByRole("button", { name: "Save Metadata" });
  expect(input("learningObjectives")).toHaveValue("Όρια");
  expect(screen.getByLabelText("database.columns.difficulty", { selector: "input" })).toHaveValue("");
  change("estimatedMinutes", "1.5");
  expect(submit).toBeDisabled();
  expect(screen.getByText("exerciseProfile.minutesError")).toBeInTheDocument();
  change("estimatedMinutes", "12");
  change("suggestedPoints", "-1");
  expect(submit).toBeDisabled();
  change("suggestedPoints", "2,25");
  await select("database.columns.difficulty", "5");
  await select("exerciseProfile.assessmentSuitable", "exerciseProfile.no");
  await select("exerciseProfile.cognitiveLevel", "exerciseProfile.apply");
  await select("exerciseProfile.questionType", "exerciseProfile.short");
  change("requiredConcepts", "Συνάρτηση\n Σύνολο\nΣυνάρτηση");
  change("learningObjectives", " Όρια \n\nΣυνέχεια");
  fireEvent.click(submit);
  await screen.findByText("Metadata saved successfully!");
  const profile = { difficulty: 5, assessmentSuitable: false, suggestedPoints: 2.25, estimatedMinutes: 12,
    cognitiveLevel: "apply", questionType: "short", requiredConcepts: ["Συνάρτηση", "Σύνολο"],
    learningObjectives: ["Όρια", "Συνέχεια"] };
  expect(save).toHaveBeenCalledWith("q", "file", expect.objectContaining(profile), {
    scope: "db", expectedProfile: expect.objectContaining({ difficulty: 0, learningObjectives: "Όρια" }),
  });
  const metadata = useDatabaseStore.getState().allLoadedResources[0].metadata;
  expect(metadata).toMatchObject(profile);
  expect(metadata).not.toHaveProperty("goals");
  expect(metadata).not.toHaveProperty("customTags");
  render(<MantineProvider><ExerciseSummary metadata={metadata}/></MantineProvider>);
  expect(screen.getByText("exerciseProfile.assessmentSuitable: exerciseProfile.no")).toBeInTheDocument();
  expect(screen.getByText(/Συνάρτηση, Σύνολο/)).toBeInTheDocument();
  expect(screen.queryByText(/private/)).toBeNull();
  change("estimatedMinutes", "");
  change("learningObjectives", "");
  change("suggestedPoints", "0");
  fireEvent.click(screen.getByRole("button", { name: "common.clear: exerciseProfile.assessmentSuitable" }));
  fireEvent.click(submit);
  await waitFor(() => expect(save).toHaveBeenLastCalledWith("q", "file", expect.objectContaining({
    estimatedMinutes: null, learningObjectives: [], suggestedPoints: 0, assessmentSuitable: null,
  }), { scope: "db", expectedProfile: profile }));
});

it("keeps a standalone .dtex profile separate from an active database", async () => {
  const changed = vi.fn();
  render(<MantineProvider env="test"><DynamicMetadataEditor resourceId="q" resourceType="file"
    initialMetadata={{ id: "local", fileType: "file", questionType: "oral", difficulty: 1 }}
    skipDatabaseSave onMetadataChange={changed}/></MantineProvider>);
  const submit = await screen.findByText("Save Metadata");
  expect(input("questionType")).toHaveValue("oral");
  change("suggestedPoints", "0");
  change("estimatedMinutes", "0");
  fireEvent.click(submit);
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({
    id: "local", difficulty: 1, suggestedPoints: 0, estimatedMinutes: 0, questionType: "oral",
  }));
  expect(save).not.toHaveBeenCalled();
});

it("preserves input and the local snapshot when another editor saved first", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  save.mockRejectedValueOnce("exercise_profile_conflict");
  render(<MantineProvider env="test"><DynamicMetadataEditor resourceId="q" resourceType="file"/></MantineProvider>);
  const submit = await screen.findByText("Save Metadata");
  change("suggestedPoints", "4,5");
  fireEvent.click(submit);
  await screen.findByText("exerciseProfile.conflict");
  expect(input("suggestedPoints")).toHaveValue("4,5");
  expect(useDatabaseStore.getState().allLoadedResources[0]).toBe(row);
  errors.mockRestore();
});

it("bounds the lists and rejects malformed numbers without rounding", () => {
  const entries = Array.from({ length: 100 }, (_, i) => String(i));
  expect(profileErrors({ learningObjectives: entries, requiredConcepts: ["α".repeat(500)] })).toEqual({});
  expect(profileErrors({ learningObjectives: [...entries, "101"], requiredConcepts: ["α".repeat(501)] }))
    .toEqual({ learningObjectives: "listError", requiredConcepts: "listError" });
  for (const bad of ["-1", "1e2", "2.3.4", "9007199254740992", "NaN", " "]) {
    expect(profileErrors({ estimatedMinutes: bad, suggestedPoints: bad }))
      .toEqual({ estimatedMinutes: "minutesError", suggestedPoints: "pointsError" });
  }
  expect(prepareProfile({})).toEqual({});
  expect(prepareProfile({ suggestedPoints: ".25" })).toEqual({ suggestedPoints: 0.25 });
});
