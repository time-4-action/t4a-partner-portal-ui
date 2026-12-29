import { test } from "node:test";
import assert from "node:assert/strict";
import { claimErrorText, connectErrorText, panelKey, withClaimedStore } from "../src/lib/storeConnect.js";

test("a store in use elsewhere has a text of its own, after an install and after a claim", () => {
  const text = connectErrorText("STORE_IN_USE");
  assert.match(text, /already connected to another portal account/);
  assert.equal(claimErrorText(409, { error: "x", code: "STORE_IN_USE" }), text);
});

test("a refused claim shows the message of the API, a server error the general text", () => {
  assert.equal(claimErrorText(403, { error: "Started from another account.", code: "FORBIDDEN" }), "Started from another account.");
  assert.equal(claimErrorText(404, { error: "No pending connection to claim for this store.", code: "NOT_FOUND" }), "No pending connection to claim for this store.");
  for (const [status, data] of [[500, { error: "stack" }], [502, undefined], [400, {}]]) assert.match(claimErrorText(status, data), /couldn't finish connecting/);
});

test("an unknown reason is still shown", () => {
  assert.equal(connectErrorText("SERVER_ERROR"), "Connection failed (SERVER_ERROR).");
  assert.equal(connectErrorText(null), "Connection failed (unknown error).");
});

test("a claimed store replaces its old record and its panel starts over", () => {
  const before = [{ _id: "1", status: "error", needsReconnect: true }, { _id: "2", status: "active" }];
  const after = withClaimedStore(before, { _id: "1", status: "active" });
  assert.deepEqual(after.map((c) => [c._id, c.status, c.needsReconnect]), [["1", "active", undefined], ["2", "active", undefined]]);
  assert.notEqual(panelKey(after[0]), panelKey(before[0]));
  assert.equal(panelKey(after[1]), panelKey(before[1]));
  assert.notEqual(panelKey(withClaimedStore(after, { _id: "1" })[0]), panelKey(after[0]));
});

test("a store that is new to the account is added", () => {
  assert.deepEqual(withClaimedStore([{ _id: "1" }], { _id: "2" }).map((c) => c._id), ["1", "2"]);
});
