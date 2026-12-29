import { test } from "node:test";
import assert from "node:assert/strict";
import { buildConfigPayload, knownChannels, knownLocation, sourceWithoutLocation } from "../src/lib/shopifySources.js";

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
