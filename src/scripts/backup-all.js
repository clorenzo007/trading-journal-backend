/**
 * Full database backup: every collection to <out>/<collection>.json as
 * Extended JSON (keeps ObjectIds and dates exactly), plus a manifest.
 *
 *   MONGO_URI=... node src/scripts/backup-all.js [outDir]
 *
 * Used by .github/workflows/backup.yml, which encrypts the folder before
 * keeping it. Reads only: it never writes to the database.
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

const { EJSON } = mongoose.mongo.BSON;
const outDir = path.resolve(process.argv[2] || "./backup");

async function run() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not defined");
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  fs.mkdirSync(outDir, { recursive: true });

  const manifest = { database: db.databaseName, createdAt: new Date().toISOString(), collections: {} };
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => !n.startsWith("system."))
    .sort();

  for (const name of collections) {
    const docs = await db.collection(name).find({}).toArray();
    fs.writeFileSync(path.join(outDir, `${name}.json`), EJSON.stringify(docs, { relaxed: false }));
    manifest.collections[name] = docs.length;
    console.log(`${name}: ${docs.length}`);
  }
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Backup failed:", err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
