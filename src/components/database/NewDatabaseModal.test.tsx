import { MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { open } from "@tauri-apps/plugin-dialog";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import {
  NEW_DATABASE_LAST_LOCATION_KEY,
  NewDatabaseModal,
} from "./NewDatabaseModal";

void i18n.init({
  lng: "en",
  fallbackLng: "en",
  detection: { order: [], caches: [] },
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

const db = vi.hoisted(() => ({
  collections: [] as Array<{ name: string }>,
  error: null as string | null,
  createDatabase: vi.fn(),
}));

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign(
    (selector: (state: typeof db) => unknown) => selector(db),
    { getState: () => db },
  ),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const renderModal = () => {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(
    <MantineProvider env="test">
      <NewDatabaseModal opened onClose={onClose} onCreated={onCreated} />
    </MantineProvider>,
  );
  return { onClose, onCreated };
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
  db.collections = [];
  db.error = null;
  db.createDatabase.mockReset();
  db.createDatabase.mockImplementation(async () => {
    db.error = null;
  });
  vi.mocked(open).mockReset();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("NewDatabaseModal", () => {
  it("prefills the last location and creates the database with the same folder name", async () => {
    localStorage.setItem(NEW_DATABASE_LAST_LOCATION_KEY, "/home/user/documents");
    const { onClose, onCreated } = renderModal();

    await waitFor(() =>
      expect(screen.getByLabelText(/Location/i)).toHaveValue(
        "/home/user/documents",
      ),
    );
    fireEvent.change(screen.getByLabelText(/^Database Name/), {
      target: { value: "Calculus" },
    });
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: "Course notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(db.createDatabase).toHaveBeenCalledWith({
        name: "Calculus",
        description: "Course notes",
        parentPath: "/home/user/documents",
        folderName: "Calculus",
      }),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("Calculus"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("allows a custom root folder name and previews the final path", async () => {
    localStorage.setItem(NEW_DATABASE_LAST_LOCATION_KEY, "/home/user/documents");
    renderModal();

    await waitFor(() =>
      expect(screen.getByLabelText(/Location/i)).toHaveValue(
        "/home/user/documents",
      ),
    );
    fireEvent.change(screen.getByLabelText(/^Database Name/), {
      target: { value: "Calculus" },
    });
    fireEvent.click(
      screen.getByLabelText(/Use the database name as the folder name/i),
    );
    const folderInput = screen.getByLabelText(/Root folder name/i);
    expect(folderInput).toHaveValue("Calculus");
    fireEvent.change(folderInput, {
      target: { value: "calculus-notes" },
    });
    expect(
      screen.getByText("Final path: /home/user/documents/calculus-notes"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(db.createDatabase).toHaveBeenCalledWith({
        name: "Calculus",
        description: undefined,
        parentPath: "/home/user/documents",
        folderName: "calculus-notes",
      }),
    );
  });

  it("picks a location through the native dialog and remembers it", async () => {
    vi.mocked(open).mockResolvedValue("/picked/parent");
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: /Choose folder/i }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith({
        directory: true,
        multiple: false,
        title: "Select parent folder",
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/Location/i)).toHaveValue("/picked/parent"),
    );
    expect(localStorage.getItem(NEW_DATABASE_LAST_LOCATION_KEY)).toBe(
      "/picked/parent",
    );
  });

  it("shows inline validation errors without calling the backend", async () => {
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText("Please enter a name."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Please choose a location for the new folder."),
    ).toBeInTheDocument();
    expect(db.createDatabase).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Database Name/), {
      target: { value: "bad/name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(
      await screen.findByText("The name cannot contain / or \\."),
    ).toBeInTheDocument();
    expect(db.createDatabase).not.toHaveBeenCalled();
  });

  it("rejects a duplicate database name before calling the backend", async () => {
    db.collections = [{ name: "Math" }];
    localStorage.setItem(NEW_DATABASE_LAST_LOCATION_KEY, "/tmp");
    renderModal();

    await waitFor(() =>
      expect(screen.getByLabelText(/Location/i)).toHaveValue("/tmp"),
    );
    fireEvent.change(screen.getByLabelText(/^Database Name/), {
      target: { value: "math" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText("A database with this name already exists."),
    ).toBeInTheDocument();
    expect(db.createDatabase).not.toHaveBeenCalled();
  });

  it("shows a mapped backend error and keeps the modal open", async () => {
    db.createDatabase.mockImplementationOnce(async () => {
      db.error = "FOLDER_EXISTS";
    });
    localStorage.setItem(NEW_DATABASE_LAST_LOCATION_KEY, "/tmp");
    const { onClose, onCreated } = renderModal();

    await waitFor(() =>
      expect(screen.getByLabelText(/Location/i)).toHaveValue("/tmp"),
    );
    fireEvent.change(screen.getByLabelText(/^Database Name/), {
      target: { value: "Math" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText(
        "A folder with this name already exists in the selected location.",
      ),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});
