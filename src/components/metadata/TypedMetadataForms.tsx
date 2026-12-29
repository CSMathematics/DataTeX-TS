// Typed Metadata Form Components with Creatable Combobox Lookups
import React, { useEffect, useState } from "react";
import {
  Stack,
  Textarea,
  Checkbox,
  Loader,
  Select,
  MultiSelect,
} from "@mantine/core";

import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useTranslation } from "react-i18next";
import { readPreambleReference } from "../../data/preambles";
import { FilePreambleField } from "../preambles/FilePreambleField";
import type { FileMetadata } from "../../types/typedMetadata";
import type { ProfileInput } from "../../types/exerciseProfile";
import { ExerciseProfileFields } from "./ExerciseProfileFields";
import { HierarchyEditor } from "./HierarchyEditor";
import { ManageableSelect, ManageableMultiSelect } from "./ManageableSelect";

// ============================================================================
// Reusable Creatable Select Component (using Standard Select)
// ============================================================================

export interface CreatableSelectProps {
  label: string;
  placeholder: string;
  data: { id: string; name: string }[];
  value?: string;
  onChange: (value: string | undefined) => void;
  onCreate: (name: string) => Promise<{ id: string; name: string }>;
  disabled?: boolean;
}

export const CreatableSelect: React.FC<CreatableSelectProps> = ({
  label,
  placeholder,
  data,
  value,
  onChange,
  onCreate,
  disabled = false,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Prepare data options - create fresh array each render
  const baseOptions = data.map((item) => ({
    value: item.id,
    label: item.name,
  }));

  // Check if search value exists in options (case insensitive)
  const exactMatch = baseOptions.some(
    (opt) => opt.label.toLowerCase() === searchQuery.trim().toLowerCase(),
  );

  // Add "Create" option if typing and no exact match
  const options =
    searchQuery.trim() && !exactMatch && !creating
      ? [
          ...baseOptions,
          { value: "$create", label: `+ Create "${searchQuery}"` },
        ]
      : baseOptions;

  const handleChange = async (val: string | null) => {
    if (val === "$create") {
      if (!searchQuery.trim()) return;
      setCreating(true);
      try {
        const newItem = await onCreate(searchQuery.trim());
        setSearchQuery("");
        onChange(newItem.id);
      } catch (error) {
        console.error("Failed to create:", error);
      } finally {
        setCreating(false);
      }
    } else {
      setSearchQuery("");
      onChange(val || undefined);
    }
  };

  return (
    <Select
      label={label}
      placeholder={placeholder}
      data={options}
      value={value}
      onChange={handleChange}
      searchable
      clearable
      onSearchChange={setSearchQuery}
      nothingFoundMessage={creating ? "Creating..." : "No options"}
      disabled={disabled || creating}
      rightSection={creating ? <Loader size={16} /> : null}
    />
  );
};

// ============================================================================
// Reusable Creatable Multi-Select Component (using Standard MultiSelect)
// ============================================================================

export interface CreatableMultiSelectProps {
  label: string;
  placeholder: string;
  data: { id: string; name: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  onCreate: (name: string) => Promise<{ id: string; name: string }>;
  disabled?: boolean;
}

export const CreatableMultiSelect: React.FC<CreatableMultiSelectProps> = ({
  label,
  placeholder,
  data,
  value,
  onChange,
  onCreate,
  disabled = false,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Prepare data options - create fresh array each render
  const baseOptions = data.map((item) => ({
    value: item.id,
    label: item.name,
  }));

  // Check if search value exists in options (case insensitive)
  const exactMatch = baseOptions.some(
    (opt) => opt.label.toLowerCase() === searchQuery.trim().toLowerCase(),
  );

  // Add "Create" option if typing and no exact match
  const options =
    searchQuery.trim() && !exactMatch && !creating
      ? [
          ...baseOptions,
          { value: "$create", label: `+ Create "${searchQuery}"` },
        ]
      : baseOptions;

  const handleChange = async (vals: string[]) => {
    if (vals.includes("$create")) {
      if (!searchQuery.trim()) return;
      setCreating(true);
      try {
        const newItem = await onCreate(searchQuery.trim());
        setSearchQuery("");
        const newValues = vals
          .filter((v) => v !== "$create")
          .concat(newItem.id);
        onChange(newValues);
      } catch (error) {
        console.error("Failed to create:", error);
        onChange(vals.filter((v) => v !== "$create"));
      } finally {
        setCreating(false);
      }
    } else {
      setSearchQuery("");
      onChange(vals);
    }
  };

  return (
    <MultiSelect
      label={label}
      placeholder={placeholder}
      data={options}
      value={value}
      onChange={handleChange}
      searchable
      onSearchChange={setSearchQuery}
      nothingFoundMessage={creating ? "Creating..." : "No options"}
      disabled={disabled || creating}
      rightSection={creating ? <Loader size={16} /> : null}
    />
  );
};

// ============================================================================
// File Metadata Form
// ============================================================================

type FileInput = Omit<FileMetadata, keyof ProfileInput> & ProfileInput;
interface FileMetadataFormProps {
  resourceId: string;
  initialMetadata?: FileInput;
  onChange?: (metadata: FileInput) => void;
  collectionName?: string;
}

const EMPTY_FILE_METADATA: FileMetadata = {};

export const FileMetadataForm: React.FC<FileMetadataFormProps> = ({
  resourceId,
  initialMetadata = EMPTY_FILE_METADATA,
  onChange,
  collectionName,
}) => {
  const [metadata, setMetadata] = useState<FileInput>(initialMetadata);
  const { t } = useTranslation();
  // Keep the read-only flag live without reinitializing unrelated form edits.
  const resource = useDatabaseStore((state) =>
    state.allLoadedResources.find((row) => row.id === resourceId) ??
    state.resources.find((row) => row.id === resourceId));
  const owned = resource?.solutionLinks?.filter((item) => item.sourcePath === resource.path);
  const managed = owned ? owned.length > 0 : resource?.metadata?.solutionManaged ?? metadata.solutionManaged;

  // The backend returns the canonical snapshot after save. Keep the form's
  // local editing buffer aligned when that snapshot (or the resource) changes.
  // Ordinary keystrokes are not clobbered because each local update is emitted
  // to the parent as the same object before this effect runs.
  useEffect(() => {
    setMetadata(initialMetadata);
  }, [initialMetadata]);

  // Only need fileTypes and exerciseTypes - HierarchyEditor handles hierarchy data
  const fileTypes = useTypedMetadataStore((state) => state.fileTypes);
  const exerciseTypes = useTypedMetadataStore((state) => state.exerciseTypes);
  const createFileType = useTypedMetadataStore((state) => state.createFileType);
  const renameFileType = useTypedMetadataStore((state) => state.renameFileType);
  const deleteFileType = useTypedMetadataStore((state) => state.deleteFileType);
  const createExerciseType = useTypedMetadataStore(
    (state) => state.createExerciseType,
  );

  const renameExerciseType = useTypedMetadataStore(
    (state) => state.renameExerciseType,
  );
  const deleteExerciseType = useTypedMetadataStore(
    (state) => state.deleteExerciseType,
  );

  const handleChange = <K extends keyof FileInput>(
    field: K,
    value: FileInput[K],
  ) => {
    const updated = { ...metadata, [field]: value };
    setMetadata(updated);
    onChange?.(updated);
  };

  return (
    <Stack gap="md">
      {/* File Type - Manageable with Edit/Delete */}
      <ManageableSelect
        label="File Type"
        placeholder="Select or create file type..."
        data={fileTypes}
        value={metadata.fileTypeId}
        onChange={(value) => handleChange("fileTypeId", value || undefined)}
        onCreate={createFileType}
        onRename={renameFileType}
        onDelete={deleteFileType}
      />

      {/* Hierarchical Category Selection (Tree View) */}
      <HierarchyEditor
        selectedFieldId={metadata.fieldId}
        selectedChapterIds={metadata.chapters}
        selectedSectionIds={metadata.sections}
        selectedSubsectionIds={metadata.subsections}
        collectionName={collectionName}
        onChange={(selections) => {
          const updated = {
            ...metadata,
            fieldId: selections.fieldId,
            chapters:
              selections.chapters.length > 0 ? selections.chapters : undefined,
            sections:
              selections.sections.length > 0 ? selections.sections : undefined,
            subsections:
              selections.subsections.length > 0
                ? selections.subsections
                : undefined,
          };
          setMetadata(updated);
          onChange?.(updated);
        }}
        mode="edit"
      />

      {/* Exercise Types - Manageable MultiSelect with Edit/Delete */}
      <ManageableMultiSelect
        label="Exercise Types"
        placeholder="Select or create exercise types..."
        data={exerciseTypes}
        value={metadata.exerciseTypes || []}
        onChange={(value) =>
          handleChange("exerciseTypes", value.length > 0 ? value : undefined)
        }
        onCreate={createExerciseType}
        onRename={renameExerciseType}
        onDelete={deleteExerciseType}
      />

      <FilePreambleField
        resourceId={resourceId}
        kind="file"
        value={metadata.preambleId === null ? null : readPreambleReference({ ...metadata })}
        onChange={(value) => handleChange("preambleId", value)}
      />

      <ExerciseProfileFields value={metadata} onChange={patch => {
        const updated = { ...metadata, ...patch };
        setMetadata(updated);
        onChange?.(updated);
      }}/>

      <Textarea
        label="Description"
        placeholder="Describe the file content..."
        value={metadata.fileDescription || ""}
        onChange={(e) =>
          handleChange("fileDescription", e.currentTarget.value || undefined)
        }
        autosize
        minRows={2}
      />

      <CreatableSelect
        label="Build Command"
        placeholder="Select build command..."
        data={[
          { id: "pdflatex", name: "pdflatex" },
          { id: "xelatex", name: "xelatex" },
          { id: "lualatex", name: "lualatex" },
          { id: "latex", name: "latex" },
        ]}
        value={metadata.buildCommand}
        onChange={(value) => handleChange("buildCommand", value)}
        onCreate={async (name) => ({ id: name, name })} // No backend call needed
      />

      <Checkbox
        label={t("database.columns.solvedProoved")}
        disabled={managed}
        checked={managed ? (owned?.some((item) => item.finalized && !item.archived) ?? !!metadata.solvedProoved)
          : metadata.solutionManaged ? false : !!metadata.solvedProoved}
        onChange={(e) => {
          const next = { ...metadata, solutionManaged: false, solvedProoved: e.currentTarget.checked };
          setMetadata(next);
          onChange?.(next);
        }}
      />

    </Stack>
  );
};
