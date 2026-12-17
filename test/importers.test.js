import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as XLSX from "xlsx";
import { parseMT5File, parseFxReplayFile, looksLikeFxReplay, ImportFormatError } from "../src/utils/mt5Parser.js";
import { parseTopstepXFile, parseTopstepXDate, stopFromRisk } from "../src/utils/topstepxParser.js";
import { parseBySource } from "../src/controllers/importController.js";
import { parseEnglishVersion, CONCEPT_EN_FIELDS } from "../src/utils/englishVersion.js";

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const xlsx = (rows) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};
const BA = "America/Argentina/Buenos_Aires";

// ---------- FX Replay ----------
test("FX Replay: keeps closed trades only, in NY time", () => {
  const rows = parseFxReplayFile(fixture("fxreplay.csv"));
  assert.equal(rows.length, 4); // the CANCELED order is skipped
  const [first, second] = rows;
  assert.equal(first.symbol, "MNQ"); // "CME_MINI:MNQ"
  assert.equal(first.direction, "Long");
  assert.equal(first.entry_date, "2025-01-24T09:44"); // 14:44 UTC, winter (UTC-5)
  assert.equal(second.symbol, "NAS100USD");
  assert.equal(second.direction, "Short");
  assert.equal(second.entry_date, "2026-09-04T10:15"); // 14:15 UTC, summer (UTC-4)
  assert.equal(second.profit_loss, 966.4);
  assert.equal(second.outcome, "Win");
  assert.equal(second.external_id, "fxreplay_100000002");
});

test("FX Replay: empty stop stays 0, break-even outcome", () => {
  const rows = parseFxReplayFile(fixture("fxreplay.csv"));
  const be = rows.find((r) => r.external_id === "fxreplay_100000004");
  assert.equal(be.outcome, "Break-even");
  assert.equal(be.stop_loss, 0);
  const noSl = rows.find((r) => r.external_id === "fxreplay_100000005");
  assert.equal(noSl.stop_loss, 0);
  assert.equal(noSl.take_profit, 29164.4);
});

test("FX Replay is detected and not mistaken for TopstepX", () => {
  assert.equal(looksLikeFxReplay(fixture("fxreplay.csv")), true);
  assert.equal(parseTopstepXFile(fixture("fxreplay.csv")), null);
});

// ---------- TopstepX ----------
test("TopstepX: offset times to NY, net P&L, symbol without expiry", () => {
  const [t] = parseTopstepXFile(fixture("topstepx.csv"), { timeZone: BA });
  assert.equal(t.symbol, "MNQ");
  assert.equal(t.direction, "Short");
  assert.equal(t.entry_date, "2026-12-16T19:07");
  assert.equal(t.exit_date, "2026-12-16T19:21");
  assert.equal(t.profit_loss, 73.9); // 80 - 3.60 fees - 2.50 commissions
  assert.equal(t.outcome, "Win");
  assert.equal(t.stop_loss, 0); // no planned risk given
  assert.equal(t.external_id, "topstepx_900000001");
});

test("TopstepX: stop from planned dollar risk", () => {
  const [short, long] = parseTopstepXFile(fixture("topstepx.csv"), { timeZone: BA, riskUsd: 500 });
  assert.equal(short.stop_loss, 26609.75); // 500 / (2 x 5) = 50 points above a short
  assert.equal(long.stop_loss, 21950); // 50 points below a long
  assert.equal(long.entry_date, "2026-07-15T09:30"); // NY summer: 10:30 -03:00 = 09:30 EDT
  assert.equal(long.outcome, "Loss");
  assert.equal(stopFromRisk({ symbol: "MNQ", direction: "Long", entry_price: 21000, position_size: 3 }, 500), 20916.75);
  assert.equal(stopFromRisk({ symbol: "UNKNOWN", direction: "Long", entry_price: 1, position_size: 1 }, 500), null);
});

test("TopstepX dates: offset, naive in the browser zone, US format with AM/PM", () => {
  assert.equal(parseTopstepXDate("2026-12-16T21:07:45.599-03:00"), "2026-12-16T19:07");
  assert.equal(parseTopstepXDate("2026-12-15 12:44:02", BA), "2026-12-15T10:44");
  assert.equal(parseTopstepXDate("12/16/2026 9:07:45 PM", BA), "2026-12-16T19:07");
  assert.equal(parseTopstepXDate("2026-03-09 10:00:00", "America/New_York"), "2026-03-09T10:00"); // after DST change
  assert.equal(parseTopstepXDate(""), null);
});

// ---------- MT5 ----------
test("MT5 spreadsheet format", () => {
  const rows = parseMT5File(xlsx([
    ["Symbol", "Type", "Open Date", "Open", "Closed Date", "Closed", "TP", "SL", "Lots", "Commi", "Profit"],
    ["NDX100", "Sell", "7/1/2026, 12:20", 30059.0, "7/1/2026, 12:25", 30036.51, 30137.92, 30014.08, 0.05, 0.0, -22.24],
  ]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].direction, "Short");
  assert.equal(rows[0].entry_date, "2026-07-01T12:20");
  assert.equal(rows[0].outcome, "Loss");
  assert.equal(rows[0].source, "mt5");
});

test("MT5 classic report format", () => {
  const rows = parseMT5File(xlsx([
    ["Deal", "Symbol", "Type", "Volume", "Time", "Price", "S / L", "T / P", "Time", "Price", "Profit"],
    ["123456", "EURUSD", "buy", 0.1, "2026.07.01 10:00:00", 1.085, 1.08, 1.09, "2026.07.01 10:15:00", 1.088, 30.0],
  ]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].direction, "Long");
  assert.equal(rows[0].external_id, "123456");
  assert.equal(rows[0].profit_loss, 30);
});

test("Unknown format is a clear error", () => {
  assert.throws(() => parseMT5File(Buffer.from("a,b\n1,2")), ImportFormatError);
});

// ---------- Choosing the source ----------
test("parseBySource: the picked source must match the file", () => {
  assert.equal(parseBySource(fixture("topstepx.csv"), "topstepx", BA).length, 2);
  assert.equal(parseBySource(fixture("fxreplay.csv"), "fxreplay").length, 4);

  const mismatch = (buf, source) => {
    try {
      parseBySource(buf, source, BA);
    } catch (err) {
      return err;
    }
    assert.fail("expected an error");
  };
  const e1 = mismatch(fixture("topstepx.csv"), "fxreplay");
  assert.ok(e1 instanceof ImportFormatError);
  assert.equal(e1.code, "IMPORT_SOURCE_MISMATCH");
  assert.deepEqual(e1.vars, { expected: "FX Replay", detected: "TopstepX" });
  assert.equal(mismatch(fixture("fxreplay.csv"), "mt5").vars.detected, "FX Replay");
  assert.equal(mismatch(fixture("fxreplay.csv"), "topstepx").vars.detected, "FX Replay");
});

// ---------- English version of shared content ----------
test("parseEnglishVersion: JSON string or object, trims, drops unknown fields", () => {
  assert.deepEqual(parseEnglishVersion(JSON.stringify({ title: " Hi ", items: ["a", "", null], x: 1 }), CONCEPT_EN_FIELDS), {
    title: "Hi",
    items: ["a"],
  });
  assert.equal(parseEnglishVersion("not json", CONCEPT_EN_FIELDS), undefined);
  assert.equal(parseEnglishVersion(undefined, CONCEPT_EN_FIELDS), undefined);
});
