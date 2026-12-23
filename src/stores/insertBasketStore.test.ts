import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { useInsertBasketStore as store } from "./insertBasketStore";
import { useTabsStore } from "./useTabsStore";
import { loadBasketSets, saveBasketSet } from "../services/basketSets";

const rows = Array.from({ length: 50 }, (_, i) => ({ id: `${i}`, path: `/math/${i}.tex` }));
const basket = store.getState;
beforeEach(() => {
  store.setState(store.getInitialState());
  useTabsStore.setState({ activeTabId: "sheet.tex" });
  basket().restore("math");
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("restores five of fifty across a tab change and a restart without switching targets", () => {
  const five = rows.slice(0, 5);
  basket().addMany([...five, ...five]);
  useTabsStore.setState({ activeTabId: "other.tex" });
  basket().move("4", -4);
  basket().restore("physics");
  expect(basket().items).toEqual([]);
  basket().add(rows[10]);
  store.setState(store.getInitialState());
  basket().restore("math");
  expect(basket().target).toBe("sheet.tex");
  expect(basket().items.map(i => i.id)).toEqual(["4", "0", "1", "2", "3"]);
  basket().remove("0");
  basket().undo();
  expect(basket().items[1]).toEqual(rows[0]);
  basket().clear();
  basket().undo();
  expect(basket().items).toHaveLength(5);
  expect(basket().target).toBe("sheet.tex");
});

it("keeps failed sources and later selections after partial insertion or Studio review", () => {
  basket().addMany(rows.slice(0, 3));
  const request = basket().items.slice(0, 2);
  basket().remove("0");
  basket().add(rows[0]);
  basket().consume(request);
  expect(basket().items.map(i => i.id)).toEqual(["2", "0"]);
});

it("appends or replaces a legacy selection and undoes each change without overwriting v1", () => {
  const legacy = JSON.stringify([{ name: "test", items: [rows[1], rows[1]], savedAt: 1 }]);
  localStorage.setItem("datatex.insertBasket.sets.v1", legacy);
  const [saved] = loadBasketSets();
  basket().add(rows[0]);
  basket().addMany(saved.items);
  expect(basket().items).toHaveLength(2);
  basket().undo();
  basket().replace(saved.items);
  expect(basket().items).toEqual([rows[1]]);
  basket().undo();
  expect(basket().items).toEqual([rows[0]]);
  saveBasketSet("new", basket().items);
  expect(loadBasketSets()).toHaveLength(2);
  expect(localStorage.getItem("datatex.insertBasket.sets.v1")).toBe(legacy);
  basket().restore("physics");
  expect(loadBasketSets()).toEqual([]);
  basket().restore("math");
  expect(loadBasketSets()).toHaveLength(2);
});

it("rejects damaged data and reports failed writes without dropping live choices", () => {
  localStorage.setItem("datatex.insertBasket.current.v1:bad", '{"items":[{}]}');
  basket().restore("bad");
  expect(basket().storageError).toBe(true);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("quota"); });
  basket().add(rows[0]);
  expect(basket().storageError).toBe(true);
  expect(basket().items).toEqual([rows[0]]);
  expect(() => saveBasketSet("test", rows)).toThrow("quota");
});
