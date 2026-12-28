import { test } from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import NoTradeDay from "../src/models/NoTradeDay.js";
import Trade from "../src/models/Trade.js";
import TradingAccount from "../src/models/TradingAccount.js";
import { createAccount, updateAccount } from "../src/controllers/accountController.js";
import { uploadEntryImage } from "../src/controllers/tradeImagesController.js";
import { deleteAccountsCascade } from "../src/services/cleanup.js";
import { accountImageFolder, buildAccountFolder } from "../src/services/accountFolders.js";

const ID = "6b181945e6420f2142f7eb1e";
const response = () => ({
  code: 200,
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});
// Mongoose query stand-in: find().select().lean()
const query = (value) => ({ select() { return this; }, lean: async () => value });
const tick = () => new Promise((r) => setTimeout(r, 10));

test("folder names are safe and unique per account", () => {
  assert.equal(buildAccountFolder({ _id: ID, name: "Fondeo Ñandú 50K / #1" }), `trading-journal/accounts/fondeo-nandu-50k-1-f7eb1e`);
  assert.equal(buildAccountFolder({ _id: ID, name: "../.." }), `trading-journal/accounts/account-f7eb1e`);
});

test("creating an account creates its four folders", async (t) => {
  t.mock.method(TradingAccount, "create", async (doc) => doc);
  const create = t.mock.method(cloudinary.api, "create_folder", async () => ({}));
  const res = response();
  await createAccount({ user: { id: ID }, body: { name: "Lucid 50K", imageFolder: "concepts" } }, res);
  await tick();
  assert.match(res.body.imageFolder, /^trading-journal\/accounts\/lucid-50k-[a-f0-9]{6}$/);
  assert.deepEqual(
    create.mock.calls.map((c) => c.arguments[0]),
    ["context", "entries", "reviews", "no-trade-days"].map((k) => `${res.body.imageFolder}/${k}`),
  );
});

test("the account is still created when Cloudinary fails", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(TradingAccount, "create", async (doc) => doc);
  t.mock.method(cloudinary.api, "create_folder", async () => { throw new Error("down"); });
  const res = response();
  await createAccount({ user: { id: ID }, body: { name: "Lucid" } }, res);
  await tick();
  assert.equal(res.code, 200);
});

test("the client can't change an account's folder", async (t) => {
  const update = t.mock.method(TradingAccount, "findOneAndUpdate", async () => ({}));
  await updateAccount({ params: { id: ID }, user: { id: ID }, body: { name: "New", imageFolder: "x" } }, response());
  assert.deepEqual(update.mock.calls[0].arguments[1], { $set: { name: "New" } });
});

test("a renamed account keeps its folder; an older account gets one saved", async (t) => {
  const update = t.mock.method(TradingAccount, "updateOne", async () => ({}));
  assert.equal(await accountImageFolder({ _id: ID, name: "New", imageFolder: "f/old" }, "entries"), "f/old/entries");
  assert.equal(update.mock.callCount(), 0);
  const folder = buildAccountFolder({ _id: ID, name: "FX Replay" });
  assert.equal(await accountImageFolder({ _id: ID, name: "FX Replay" }, "entries"), `${folder}/entries`);
  assert.deepEqual(update.mock.calls[0].arguments, [{ _id: ID }, { $set: { imageFolder: folder } }]);
});

test("a trade image goes to the folder of the trade's account", async (t) => {
  t.mock.method(Trade, "findOne", () => query({ account: ID }));
  t.mock.method(TradingAccount, "findOne", () => query({ _id: ID, name: "A", imageFolder: "f/a" }));
  const upload = t.mock.method(cloudinary.uploader, "upload_stream", () => ({ end() {} }));
  const req = { file: { buffer: Buffer.from("") }, params: { id: ID }, user: { _id: ID } };
  await uploadEntryImage(req, response());
  assert.deepEqual(upload.mock.calls[0].arguments[0], { folder: "f/a/entries" });
});

test("someone else's trade is rejected before uploading", async (t) => {
  t.mock.method(Trade, "findOne", () => query(null));
  const upload = t.mock.method(cloudinary.uploader, "upload_stream", () => ({ end() {} }));
  const res = response();
  await uploadEntryImage({ file: { buffer: Buffer.from("") }, params: { id: ID }, user: { _id: ID } }, res);
  assert.equal(res.code, 404);
  assert.equal(upload.mock.callCount(), 0);
});

test("deleting an account deletes all its images, then its folder", async (t) => {
  const imageFolder = `trading-journal/accounts/a-${ID}`;
  const order = [];
  t.mock.method(TradingAccount, "find", () => query([{ _id: ID, name: "A", imageFolder }]));
  t.mock.method(Trade, "find", () => query([{ entryImage: { public_id: "e1" } }]));
  t.mock.method(NoTradeDay, "find", () => query([{ images: [{ public_id: "d1" }] }]));
  for (const model of [Trade, NoTradeDay, TradingAccount]) t.mock.method(model, "deleteMany", async () => ({ deletedCount: 1 }));
  t.mock.method(cloudinary.api, "delete_resources", async (ids) => order.push(ids));
  t.mock.method(cloudinary.api, "delete_folder", async (path) => order.push(path));
  await deleteAccountsCascade(ID, [ID]);
  assert.deepEqual(order, [["e1", "d1"], imageFolder]);
});
