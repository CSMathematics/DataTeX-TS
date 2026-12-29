import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { DatabaseView } from "./DatabaseView";
import { useTagStore } from "../../stores/tagStore";
import { useFavoriteResourceStore } from "../../stores/favoriteResourceStore";
import type { Tag } from "../../types/tags";
import type { Resource } from "../../stores/databaseStore";
import type { SolutionLink } from "./solutionLinks";

vi.mock("../../features/creator/availability", () => ({ creatorEnabled: true, readerEnabled: true }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../services/monacoLoader", () => ({
  preloadLocalMonaco: vi.fn(),
}));

vi.mock("../../services/perfMarks", () => ({
  markPerf: vi.fn(),
}));

vi.mock("./NewDocumentFromBasketModal", () => ({
  NewDocumentFromBasketModal: () => null,
}));

vi.mock("./VisualGraphView", () => ({
  VisualGraphView: () => null,
}));

const makeTag = (overrides: Partial<Tag> & Pick<Tag, "id" | "name">): Tag => ({
  nameKey: overrides.name.trim().toLowerCase(),
  color: "#4263eb",
  icon: null,
  description: null,
  parentId: null,
  sortOrder: 0,
  isFavorite: false,
  archived: false,
  total: 0,
  files: 0,
  documents: 0,
  tables: 0,
  figures: 0,
  commands: 0,
  packages: 0,
  classes: 0,
  preambles: 0,
  bibliography: 0,
  bibEntries: 0,
  ...overrides,
});

const algebra = makeTag({ id: "t1", name: "Algebra", color: "#e8590c" });
const hard = makeTag({ id: "t2", name: "hard", color: "#d6336c" });

const resources: Resource[] = [
  {
    id: "r1",
    path: "/col/alpha.tex",
    title: "Alpha",
    kind: "file",
    collection: "col",
    metadata: {},
  },
  {
    id: "r2",
    path: "/col/beta.tex",
    title: "Beta",
    kind: "file",
    collection: "col",
    metadata: {},
  },
  {
    id: "r3",
    path: "/col/gamma.tex",
    title: "Gamma",
    kind: "file",
    collection: "col",
    metadata: { customTags: ["Hard"] },
  },
];

const resourceTags: Record<string, Tag[]> = {
  r1: [algebra, hard],
  r2: [algebra],
};

const dbState = {
  allLoadedResources: resources,
  loadedCollections: ["col"],
  resources,
  activeResourceId: null,
  collections: [{ name: "col", path: "/col" }],
  selectResource: vi.fn(),
  deleteResource: vi.fn(),
  moveResource: vi.fn(),
  setResourceMetadataLocal: vi.fn(),
  createResource: vi.fn(),
  importFile: vi.fn(),
};

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign(
    (selector: (state: typeof dbState) => unknown) => selector(dbState),
    { getState: () => dbState },
  ),
}));

const settingsState = { settings: { database: { defaultView: "table" } } };
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: Object.assign(
    (selector: (state: typeof settingsState) => unknown) => selector(settingsState),
    { getState: () => settingsState },
  ),
}));

const basketState = {
  scope: "db",
  items: [] as Array<{ id: string; path: string; title?: string; kind: string; collection: string }>,
  addMany: vi.fn(),
  replace: vi.fn(),
  remove: vi.fn(),
  toggle: vi.fn(),
  clear: vi.fn(),
};
vi.mock("../../stores/insertBasketStore", () => ({
  useInsertBasketStore: (selector: (state: typeof basketState) => unknown) =>
    selector(basketState),
}));

const typedState = {
  fields: [],
  chapters: [],
  sections: [],
  subsections: [],
  fileTypes: [],
  exerciseTypes: [],
  documentTypes: [],
  tableTypes: [],
  figureTypes: [],
  loadAllLookupData: vi.fn().mockResolvedValue(undefined),
};
vi.mock("../../stores/typedMetadataStore", () => ({
  useTypedMetadataStore: Object.assign(
    (selector: (state: typeof typedState) => unknown) => selector(typedState),
    { getState: () => typedState },
  ),
}));

vi.mock("../../stores/tagStore", async () => {
  const { create } = await import("zustand");
  return { useTagStore: create(() => ({})) };
});

const rowFor = (title: string) =>
  screen.getByText(title).closest("tr") as HTMLTableRowElement;

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  useTagStore.setState({
    tags: [algebra, hard],
    resourceTags,
    loading: false,
    error: null,
    selectedTagId: null,
    tableTagFilter: { allOf: [], anyOf: [], noneOf: [] },
    setTableTagFilter: (filter) => useTagStore.setState({ tableTagFilter: filter }),
    loadTags: vi.fn().mockResolvedValue(undefined),
    loadResourceTags: vi.fn().mockResolvedValue(undefined),
    setResourceTagsByNames: vi.fn().mockResolvedValue(undefined),
    tagsByName: () =>
      new Map([algebra, hard].map((tag) => [tag.nameKey, tag])),
    addTagsToResources: vi.fn().mockResolvedValue(0),
    removeTagsFromResources: vi.fn().mockResolvedValue(0),
  });
  localStorage.setItem(
    "datatex-visible-columns",
    JSON.stringify(["title", "customTags"]),
  );
  localStorage.setItem("datatex-kind-filter", "all");
});

afterEach(() => {
  cleanup();
  dbState.allLoadedResources = resources;
  basketState.items = [];
  localStorage.clear();
});

it("keeps Enter on a nested control native and toggles only the focused TeX row", () => {
  const onOpenFile = vi.fn();
  render(<MantineProvider><DatabaseView onOpenFile={onOpenFile}/></MantineProvider>);
  const row = rowFor("Alpha");
  fireEvent.keyDown(within(row).getByRole("button", { name: "Add to basket: alpha.tex" }), { key: "Enter" });
  expect(basketState.toggle).not.toHaveBeenCalled();
  fireEvent.keyDown(row, { key: "Enter" });
  expect(basketState.toggle).toHaveBeenCalledWith(expect.objectContaining({ id: resources[0].id }));
  expect(onOpenFile).not.toHaveBeenCalled();
  expect(dbState.selectResource).not.toHaveBeenCalled();
});

it("offers available actions on an unprofiled row by keyboard and right click without selecting it", async () => {
  const creator = vi.fn(), solution = vi.fn();
  render(<MantineProvider env="test"><DatabaseView onOpenCreator={creator} onOpenSolution={solution}/></MantineProvider>);
  const row = rowFor("Alpha");
  fireEvent.keyDown(row, { key: "F10", shiftKey: true });
  const menu = within(await screen.findByRole("menu"));
  expect(menu.getByText("Similar exercises")).toBeVisible();
  expect(menu.queryByText("Replace in basket")).toBeNull();
  expect(menu.queryByText("Grading rubric")).toBeNull();
  expect(menu.queryByText("Variants")).toBeNull();
  fireEvent.click(menu.getByText("Add to basket"));
  expect(basketState.addMany).toHaveBeenCalledWith([expect.objectContaining({ id: "r1" })]);
  fireEvent.contextMenu(row);
  fireEvent.click(within(await screen.findByRole("menu")).getByText("Solutions and answers"));
  expect(solution).toHaveBeenCalledWith("/col/alpha.tex", undefined);
  fireEvent.click(screen.getByLabelText("Exercise actions · Alpha"));
  fireEvent.click(within(await screen.findByRole("menu")).getByText("Document Creator"));
  expect(creator).toHaveBeenCalledWith("workspace", [expect.objectContaining({ id: "r1" })]);
  expect(dbState.selectResource).not.toHaveBeenCalled();
});

it("opens the creator from selected table rows without changing the basket, and retains quick drafts", async () => {
  const open = vi.fn();
  basketState.items = [resources[2]];
  render(<MantineProvider env="test"><DatabaseView onOpenCreator={open}/></MantineProvider>);
  fireEvent.click(rowFor("Beta"));
  fireEvent.click(rowFor("Alpha"), { ctrlKey: true });
  fireEvent.click(screen.getByRole("button", { name: "Document Creator · From selected .tex files (2)" }));
  expect(open).toHaveBeenCalledWith("workspace", expect.arrayContaining([
    expect.objectContaining({ id: "r1" }), expect.objectContaining({ id: "r2" }),
  ]));
  expect(basketState.items).toEqual([resources[2]]);
  fireEvent.click(screen.getByRole("button", { name: "Document Creator" }));
  expect(open).toHaveBeenLastCalledWith("workspace");
  fireEvent.click(screen.getByLabelText("Drafts"));
  expect(open).toHaveBeenLastCalledWith("quick");
});

it("reports each failure before offering partial insertion and lets the user cancel", async () => {
  basketState.items = ["one", "two"].map(id => ({ id, path: `${id}.tex`, kind: "file", collection: "col" }));
  const proceed = vi.fn(async () => {});
  const report = { target: "/math/sheet.tex", failed: [{ path: "one.tex", reason: "File missing" }],
    ready: 1, review: false, proceed };
  const insert = vi.fn(async () => report);
  render(<MantineProvider env="test"><DatabaseView canInsert onAddToDocument={insert}/></MantineProvider>);
  const start = () => fireEvent.click(screen.getByRole("button", { name: "Add to document" }));
  start();
  const modal = within(await screen.findByRole("dialog"));
  expect(modal.getByText("one.tex")).toBeVisible();
  expect(modal.getByText("File missing")).toBeVisible();
  expect(modal.getByText("Add to: /math/sheet.tex")).toBeVisible();
  fireEvent.click(modal.getByText("Cancel"));
  expect(proceed).not.toHaveBeenCalled();
  start();
  fireEvent.click(await screen.findByText("Insert only ready files (1)"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(proceed).toHaveBeenCalledOnce();
  expect(insert).toHaveBeenCalledTimes(2);
});

it("renders Hybrid B+C basket buttons, insertion order, header toggle, and .tex only label", () => {
  const bib: Resource = {
    id: "r4",
    path: "/col/refs.bib",
    title: "Refs",
    kind: "bibliography",
    collection: "col",
    metadata: {},
  };
  dbState.allLoadedResources = [...resources, bib];
  basketState.items = [
    { id: "r2", path: "/col/beta.tex", title: "Beta", kind: "file", collection: "col" },
    { id: "r1", path: "/col/alpha.tex", title: "Alpha", kind: "file", collection: "col" },
  ];
  const onOpenFile = vi.fn();
  render(<MantineProvider><DatabaseView onOpenFile={onOpenFile} /></MantineProvider>);

  const headerBtn = screen.getByRole("button", { name: "Select all visible .tex files" });
  expect(headerBtn).toHaveAttribute("aria-pressed", "mixed");

  const alphaBtn = within(rowFor("Alpha")).getByRole("button", {
    name: "Remove from basket: alpha.tex (position #2)",
  });
  expect(alphaBtn).toHaveAttribute("aria-pressed", "true");
  expect(alphaBtn).toHaveTextContent("#2");

  const gammaBtn = within(rowFor("Gamma")).getByRole("button", {
    name: "Add to basket: gamma.tex",
  });
  expect(gammaBtn).toHaveAttribute("aria-pressed", "false");
  expect(gammaBtn).toHaveTextContent("");

  fireEvent.click(gammaBtn);
  expect(basketState.toggle).toHaveBeenCalledWith(expect.objectContaining({ id: "r3" }));
  expect(onOpenFile).not.toHaveBeenCalled();
  expect(dbState.selectResource).not.toHaveBeenCalled();

  const bibRow = rowFor("Refs");
  expect(within(bibRow).getByText(".tex only")).toBeInTheDocument();
  expect(within(bibRow).queryByRole("button", { name: /basket/i })).toBeNull();
});

it("opens the preferred answer from the count and an exact answer from its own row", async () => {
  const first: SolutionLink = {
    id: "one", sourcePath: resources[0].path, path: resources[1].path, kind: "solution",
    title: "Beta", number: 1, finalized: true, preferred: false, archived: false,
  };
  const second = { ...first, id: "two", path: "/col/two.tex", number: 2, preferred: true };
  dbState.allLoadedResources = [
    { ...resources[0], solutionLinks: [first, second] },
    { ...resources[1], solutionLinks: [first] },
    { ...resources[2], metadata: { fileTypeId: "exercise" } },
  ];
  localStorage.setItem("datatex-visible-columns", JSON.stringify(["title", "solutionCount"]));
  const onOpenSolution = vi.fn();
  const onOpenFile = vi.fn();
  render(<MantineProvider><DatabaseView {...{ onOpenSolution, onOpenFile }} /></MantineProvider>);
  await screen.findByText("Alpha");
  fireEvent.click(within(rowFor("Alpha")).getByText("2"));
  fireEvent.click(rowFor("Beta"));
  fireEvent.click(within(rowFor("Gamma")).getByText("0"));
  expect(onOpenSolution.mock.calls).toEqual([
    [first.sourcePath, "two"], [first.sourcePath, "one"], [resources[2].path, undefined],
  ]);
  expect(onOpenFile).not.toHaveBeenCalled();
});

describe("Database table tags", () => {
  it("renders the Tags column with chips and filters rows from a chip click", async () => {
    render(
      <MantineProvider>
        <DatabaseView />
      </MantineProvider>,
    );

    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /Tags/ }),
    ).toBeInTheDocument();
    expect(within(rowFor("Alpha")).getByText("Algebra")).toBeInTheDocument();
    expect(within(rowFor("Alpha")).getByText("hard")).toBeInTheDocument();
    // Gamma falls back to legacy metadata.customTags.
    expect(within(rowFor("Gamma")).getByText("Hard")).toBeInTheDocument();

    fireEvent.click(within(rowFor("Alpha")).getByText("Algebra"));
    await waitFor(() => expect(screen.queryByText("Gamma")).toBeNull());
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();

    // Adding a second AND tag narrows the table to Alpha only.
    fireEvent.click(within(rowFor("Alpha")).getByText("hard"));
    await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Alpha")).toBeInTheDocument();

    // Clicking the same chip again removes it from AND, leaving hard only.
    fireEvent.click(within(rowFor("Alpha")).getByText("Algebra"));
    await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    // Clicking hard again clears the last tag filter.
    fireEvent.click(within(rowFor("Alpha")).getByText("hard"));
    await waitFor(() => expect(screen.getByText("Beta")).toBeInTheDocument());
    expect(screen.getByText("Gamma")).toBeInTheDocument();
  });

  it("offers the row TagPicker in the Tags column", async () => {
    render(
      <MantineProvider>
        <DatabaseView />
      </MantineProvider>,
    );

    await screen.findByText("Alpha");
    const editButtons = screen.getAllByRole("button", { name: /edit tag/i });
    expect(editButtons.length).toBe(resources.length);

    fireEvent.click(editButtons[0]);
    expect(
      await screen.findByRole("combobox", { name: "Search tags" }),
    ).toBeInTheDocument();
  });
});

describe("Database table favorites", () => {
  beforeEach(() => {
    useFavoriteResourceStore.setState(useFavoriteResourceStore.getInitialState());
    useFavoriteResourceStore.getState().restore("test-db");
  });

  it("marks a favorite without opening the row and filters to favorites only", async () => {
    const onOpenFile = vi.fn();
    render(
      <MantineProvider>
        <DatabaseView onOpenFile={onOpenFile} />
      </MantineProvider>,
    );
    await screen.findByText("Alpha");

    const add = within(rowFor("Alpha")).getByRole("button", {
      name: "Add to favorites: alpha.tex",
    });
    expect(add).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(add);
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(dbState.selectResource).not.toHaveBeenCalled();
    expect(
      within(rowFor("Alpha")).getByRole("button", {
        name: "Remove from favorites: alpha.tex",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      JSON.parse(localStorage.getItem("datatex.favorites.v1:test-db")!),
    ).toEqual(["r1"]);

    const filter = screen.getByRole("button", { name: "Show favorites only" });
    fireEvent.click(filter);
    expect(filter).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).toBeNull();
    expect(screen.queryByText("Gamma")).toBeNull();

    fireEvent.click(
      within(rowFor("Alpha")).getByRole("button", {
        name: "Remove from favorites: alpha.tex",
      }),
    );
    expect(screen.queryByText("Alpha")).toBeNull();

    fireEvent.click(filter);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.getByText("Gamma")).toBeInTheDocument();
  });

  it("favorites non-TeX rows too", async () => {
    const bib: Resource = {
      id: "r4",
      path: "/col/refs.bib",
      title: "Refs",
      kind: "bibliography",
      collection: "col",
      metadata: {},
    };
    dbState.allLoadedResources = [...resources, bib];
    const onOpenFile = vi.fn();
    render(
      <MantineProvider>
        <DatabaseView onOpenFile={onOpenFile} />
      </MantineProvider>,
    );
    await screen.findByText("Refs");

    fireEvent.click(
      within(rowFor("Refs")).getByRole("button", {
        name: "Add to favorites: refs.bib",
      }),
    );
    expect(useFavoriteResourceStore.getState().ids).toEqual(["r4"]);
    expect(onOpenFile).not.toHaveBeenCalled();
  });
});
