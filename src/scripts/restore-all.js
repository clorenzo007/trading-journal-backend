/**
 * Restores a backup made by backup-all.js into the database in MONGO_URI.
 *
 *   MONGO_URI=... node src/scripts/restore-all.js <backupDir> [--only=trades,concepts] [--replace]
 *
 * Safe by default: a collection that already has documents is skipped.
 * With --replace, those collections are emptied first and then restored
 * (that deletes what is there now: point MONGO_URI at the right database).
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

const { EJSON } = mongoose.mongo.BSON;
const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
const replace = args.includes("--replace");
const only = (args.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);

async function run() {
  if (!dir) throw new Error("Usage: node src/scripts/restore-all.js <backupDir> [--only=a,b] [--replace]");
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not defined");
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  for (const name of Object.keys(manifest.collections)) {
    if (only.length && !only.includes(name)) continue;
    const docs = EJSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"), { relaxed: false });
    const coll = db.collection(name);
    const existing = await coll.countDocuments();
    if (existing > 0 && !replace) {
      console.log(`${name}: skipped (${existing} documents already there; use --replace to overwrite)`);
      continue;
    }
    if (existing > 0) await coll.deleteMany({});
    if (docs.length) await coll.insertMany(docs, { ordered: false });
    console.log(`${name}: restored ${docs.length}`);
  }
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Restore failed:", err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
