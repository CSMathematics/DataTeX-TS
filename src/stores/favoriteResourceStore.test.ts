import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useFavoriteResourceStore as store } from "./favoriteResourceStore";

const favorites = store.getState;

beforeEach(() => {
  store.setState(store.getInitialState());
  favorites().restore("math");
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("toggles favorites, persists them per database scope, and restores after restart", () => {
  favorites().toggle("a");
  favorites().toggle("b");
  expect(favorites().ids).toEqual(["a", "b"]);

  store.setState(store.getInitialState());
  favorites().restore("math");
  expect(favorites().ids).toEqual(["a", "b"]);

  favorites().toggle("a");
  expect(favorites().ids).toEqual(["b"]);

  favorites().restore("physics");
  expect(favorites().ids).toEqual([]);
  favorites().toggle("c");
  favorites().restore("math");
  expect(favorites().ids).toEqual(["b"]);
  expect(localStorage.getItem("datatex.favorites.v1:physics")).toBe('["c"]');
});

it("cleans up orphan ids on remove, removeMany, and prune and persists the cleanup", () => {
  favorites().toggle("a");
  favorites().toggle("b");
  favorites().toggle("c");

  favorites().remove("a");
  expect(favorites().ids).toEqual(["b", "c"]);
  expect(localStorage.getItem("datatex.favorites.v1:math")).toBe('["b","c"]');

  favorites().removeMany(["b", "missing"]);
  expect(favorites().ids).toEqual(["c"]);

  favorites().prune(["c", "also-missing"]);
  expect(favorites().ids).toEqual(["c"]);
  favorites().prune([]);
  expect(favorites().ids).toEqual([]);
  expect(localStorage.getItem("datatex.favorites.v1:math")).toBe("[]");
});

it("rejects damaged data and reports failed writes without dropping live choices", () => {
  localStorage.setItem("datatex.favorites.v1:bad", '{"ids":["a"]}');
  favorites().restore("bad");
  expect(favorites().storageError).toBe(true);
  expect(favorites().ids).toEqual([]);

  localStorage.setItem(
    "datatex.favorites.v1:dupes",
    JSON.stringify(["a", "a", "b"]),
  );
  favorites().restore("dupes");
  expect(favorites().ids).toEqual(["a", "b"]);
  expect(favorites().storageError).toBe(false);

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("quota");
  });
  favorites().toggle("c");
  expect(favorites().storageError).toBe(true);
  expect(favorites().ids).toEqual(["a", "b", "c"]);
});
