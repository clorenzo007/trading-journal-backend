import { test } from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import Trade from "../src/models/Trade.js";
import { deleteTrade, deleteTrades } from "../src/controllers/tradeController.js";

const response = () => ({
  code: 200,
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});
const query = (value) => ({ select() { return this; }, lean: async () => value });
const img = (id) => ({ public_id: id, url: id });
const base = { user: { _id: "u" }, account: { _id: "a" } };

test("deleting a trade deletes its images", async (t) => {
  t.mock.method(Trade, "findOneAndDelete", async () => ({ entryImage: img("e"), reviewImage: img("r"), contextImage: img("c") }));
  t.mock.method(Trade, "find", () => query([]));
  const destroy = t.mock.method(cloudinary.api, "delete_resources", async () => ({}));
  const res = response();
  await deleteTrade({ ...base, params: { id: "1" } }, res);
  assert.deepEqual(res.body, { success: true });
  assert.deepEqual(destroy.mock.calls[0].arguments[0], ["e", "r", "c"]);
});

test("bulk delete removes images, except those another trade still uses", async (t) => {
  const results = [[{ entryImage: img("e1") }, { entryImage: img("shared") }], [{ entryImage: img("shared") }]];
  const find = t.mock.method(Trade, "find", () => query(results.shift()));
  t.mock.method(Trade, "deleteMany", async () => ({ deletedCount: 2 }));
  const destroy = t.mock.method(cloudinary.api, "delete_resources", async () => ({}));
  const res = response();
  await deleteTrades({ ...base, body: { ids: ["1", "2"] } }, res);
  assert.deepEqual(res.body, { success: true, count: 2 });
  assert.deepEqual(find.mock.calls[0].arguments[0], { _id: { $in: ["1", "2"] }, user: "u", account: "a" });
  assert.deepEqual(destroy.mock.calls.map((c) => c.arguments[0]), [["e1"]]);
});

test("a trade without images, or a trade not found, never calls Cloudinary", async (t) => {
  const destroy = t.mock.method(cloudinary.api, "delete_resources", async () => ({}));
  const found = [{}, null];
  t.mock.method(Trade, "findOneAndDelete", async () => found.shift());
  await deleteTrade({ ...base, params: { id: "1" } }, response());
  const res = response();
  await deleteTrade({ ...base, params: { id: "2" } }, res);
  assert.equal(res.code, 404);
  assert.equal(destroy.mock.callCount(), 0);
});

test("the trade is still deleted when Cloudinary fails", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(Trade, "findOneAndDelete", async () => ({ entryImage: img("e") }));
  t.mock.method(Trade, "find", () => query([]));
  t.mock.method(cloudinary.api, "delete_resources", async () => { throw new Error("down"); });
  const res = response();
  await deleteTrade({ ...base, params: { id: "1" } }, res);
  assert.deepEqual(res.body, { success: true });
});
