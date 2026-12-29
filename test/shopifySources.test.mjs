import { test } from "node:test";
import assert from "node:assert/strict";
import { buildConfigPayload, knownChannels, knownLocation, makeConfig, pricesLocked, sendsPrices, sourceWithoutLocation } from "../src/lib/shopifySources.js";

const A = { type: "export_config", exportConfigId: "e1", id: "a", locationId: "L1", publicationIds: ["P1"] };
const B = { type: "own_source", feedId: "f1", id: "b", locationId: "L2", publicationIds: ["P1", "P2"] };

/** What the panel does with the stored sources when it opens a store. */
const open = (scopes, locations, channels) => scopes.map((s) => ({ ...s, locationId: knownLocation(s.locationId, locations), publicationIds: knownChannels(s.publicationIds, channels) }));

test("a store without a live location list keeps its other sources when one is removed", () => {
  const [, ...rest] = open([A, B, { ...A, id: "c", exportConfigId: "e2" }], [], []);
  assert.equal(sourceWithoutLocation(rest), null);
  const { config, shopifyLocationId } = buildConfigPayload(rest, A);
  assert.deepEqual(config.scopes.map((s) => [s.id, s.locationId, s.publicationIds]), [["b", "L2", ["P1", "P2"]], ["c", "L1", ["P1"]]]);
  assert.equal(shopifyLocationId, "L2");
});

test("a location or channel that is gone from the live list is replaced or dropped", () => {
  const [a, b] = open([A, B], [{ id: "L2" }], [{ id: "P2" }]);
  assert.deepEqual([a.locationId, b.locationId], ["L2", "L2"]);
  assert.deepEqual([a.publicationIds, b.publicationIds], [[], ["P2"]]);
});

test("a source without a location is named, and never left out of what is saved", () => {
  const broken = { ...B, locationId: null };
  assert.equal(sourceWithoutLocation([A, broken]), broken);
  assert.equal(buildConfigPayload([A, broken], A).config.scopes.length, 2);
});

test("removing the last source saves an empty list", () => {
  const { config, shopifyLocationId } = buildConfigPayload([], A);
  assert.deepEqual(config.scopes, []);
  assert.equal(shopifyLocationId, null);
});

/* ----- pricelists ----- */

const LISTS = [{ name: "RRP 2026", vat: 0, valid_from: "2025-10-31" }, { name: "RRP 2025", vat: 22, valid_from: "2025-08-07" }];
const CHOICE = [{ name: "RRP 2025", enabled: true, priority: 0 }, { name: "RRP 2026", enabled: false, priority: 1 }];
const priced = (extra) => ({ ...A, ownership: "portal_authoritative", syncPrices: true, pricelistPriority: CHOICE, compareAtPricelist: "RRP 2026", ...extra });
const store = (scopes, config = {}) => ({ _id: "c1", shopifyLocationId: "L1", config: { ...config, scopes } });
/** Opens a store and saves it again without a change. */
const reopenAndSave = (conn, lists) => { const { scopes } = makeConfig(conn, [], [], lists); return buildConfigPayload(scopes, scopes[0]).config; };

for (const [label, missing] of [["failed to load", undefined], ["are empty", []]]) {
  test(`pricelists that ${label} leave every source's choice, order, switches and compare-at as stored`, () => {
    const other = [{ name: "Old list", enabled: false, priority: 0 }, { name: "RRP 2026", enabled: true, priority: 1 }];
    const saved = reopenAndSave(store([priced(), priced({ id: "b", exportConfigId: "e2", pricelistPriority: other, compareAtPricelist: "Old list" })]), missing);
    assert.deepEqual(saved.scopes.map((s) => s.pricelistPriority), [CHOICE, other]);
    assert.deepEqual(saved.scopes.map((s) => s.compareAtPricelist), ["RRP 2026", "Old list"]);
    assert.deepEqual(saved.pricelistPriority, CHOICE);
  });
}

test("without pricelists a source with no stored choice gets none", () => {
  assert.deepEqual(reopenAndSave(store([{ ...A }]), []).scopes[0].pricelistPriority, []);
});

test("a stored choice is shown in its own order, also when the entries are not sorted", () => {
  const [a] = makeConfig(store([priced({ pricelistPriority: [...CHOICE].reverse() })]), [], [], []).scopes;
  assert.deepEqual(a.pricelistPriority.map((p) => [p.name, p.enabled]), [["RRP 2025", true], ["RRP 2026", false]]);
});

test("loaded pricelists keep the stored order and switches, and add the new ones", () => {
  const [a] = makeConfig(store([priced()]), [], [], [...LISTS, { name: "RRP 2027" }]).scopes;
  assert.deepEqual(a.pricelistPriority.map((p) => [p.name, p.enabled]), [["RRP 2025", true], ["RRP 2026", false], ["RRP 2027", true]]);
});

test("a source without its own pricelists or channels keeps the ones the store uses for it", () => {
  for (const lists of [[], LISTS]) {
    const { publicationIds, pricelistPriority, ...bare } = priced();
    const [a] = reopenAndSave(store([bare], { pricelistPriority: CHOICE, publicationIds: ["P1"] }), lists).scopes;
    assert.deepEqual([a.pricelistPriority, a.publicationIds], [CHOICE, ["P1"]]);
  }
});

test("prices can't be started without pricelists, and stay as they are where they were chosen", () => {
  assert.equal(pricesLocked(null, []), true);
  assert.equal(pricesLocked({ ownership: "stock_only", syncPrices: true, pricelistPriority: [] }, []), true);
  assert.equal(pricesLocked(priced(), []), false);
  assert.equal(pricesLocked(priced({ pricelistPriority: [] }), []), false);
  assert.equal(pricesLocked(null, LISTS), false);
  assert.equal(sendsPrices({ ownership: "stock_only", syncPrices: true }), false);
});
