import * as XLSX from "xlsx";

/**
 * TopstepX "Trades" export parser.
 *
 * TopstepX shows and exports times in the trader's computer time zone, while
 * the journal stores trade dates in New York time. Times that carry their own
 * offset ("-03:00", "Z") are converted from it; times without one are read in
 * `timeZone` (the browser's zone, sent by the import page).
 *
 * Columns are found by name, so small changes in the export keep working:
 * Id, ContractName/Contract, EnteredAt/Entry Time, ExitedAt/Exit Time,
 * EntryPrice, ExitPrice, Fees, PnL/P&L, Size, Type/Direction, Commissions.
 */

const NY = "America/New_York";
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9&]/g, "");

const COLUMNS = {
  id: ["id", "tradeid"],
  contract: ["contractname", "contract", "symbol"],
  entered: ["enteredat", "entrytime", "entrydate", "opentime"],
  exited: ["exitedat", "exittime", "exitdate", "closetime"],
  entryPrice: ["entryprice", "openprice"],
  exitPrice: ["exitprice", "closeprice"],
  fees: ["fees", "fee"],
  commissions: ["commissions", "commission"],
  pnl: ["pnl", "p&l", "profitloss", "grosspnl"],
  size: ["size", "qty", "quantity", "contracts"],
  side: ["type", "direction", "side"],
};

export const isTopstepXHeader = (row) => {
  const h = (row || []).map(norm);
  const has = (key) => COLUMNS[key].some((n) => h.includes(n));
  return has("entered") && has("exited") && has("entryPrice") && has("pnl") && has("contract");
};

const toNum = (v) => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number") return v;
  const n = parseFloat(String(v).replace(/[$\s]/g, "").replace(/,/g, ""));
  return isNaN(n) ? null : n;
};

/** Offset in minutes of `timeZone` at the UTC instant `ms` (e.g. -180 for Buenos Aires). */
const zoneOffset = (ms, timeZone) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 60000;
};

/** UTC instant of a wall-clock time in `timeZone`. */
const wallToUtc = (y, mo, d, h, mi, s, timeZone) => {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let ms = guess - zoneOffset(guess, timeZone) * 60000;
  ms = guess - zoneOffset(ms, timeZone) * 60000; // second pass across DST changes
  return ms;
};

const toNewYork = (ms) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: NY, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

/**
 * Parses "2026-12-16T21:07:45.599-03:00", "2026-12-16 21:07:45",
 * "12/16/2026 21:07:45 -03:00" or "12/16/2026 9:07:45 PM" into NY time.
 */
export const parseTopstepXDate = (value, timeZone) => {
  if (value === undefined || value === null || value === "") return null;
  const str = String(value).trim();
  const m = str.match(
    /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?\s*(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (!m) {
    const d = new Date(str);
    return isNaN(d) ? null : toNewYork(d.getTime());
  }
  const y = +(m[1] || m[6]);
  const mo = +(m[2] || m[4]);
  const d = +(m[3] || m[5]);
  let h = +m[7];
  const mi = +m[8];
  const s = +(m[9] || 0);
  if (m[10]) {
    const pm = m[10].toUpperCase() === "PM";
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  let ms;
  if (m[11]) {
    const base = Date.UTC(y, mo - 1, d, h, mi, s);
    if (m[11].toUpperCase() === "Z") ms = base;
    else {
      const sign = m[11][0] === "-" ? -1 : 1;
      const [oh, om] = m[11].slice(1).replace(":", "").match(/(\d{2})(\d{2})/).slice(1).map(Number);
      ms = base - sign * (oh * 60 + om) * 60000;
    }
  } else {
    ms = wallToUtc(y, mo, d, h, mi, s, timeZone || NY);
  }
  return toNewYork(ms);
};

// Dollars per point per contract, to turn a dollar risk into a stop distance
const POINT_VALUE = {
  MNQ: 2, NQ: 20, MES: 5, ES: 50, M2K: 5, RTY: 50, MYM: 0.5, YM: 5,
  MGC: 10, GC: 100, MCL: 100, CL: 1000, SIL: 1000, SI: 5000, MBT: 0.1, MET: 0.1,
};
const TICK = { MNQ: 0.25, NQ: 0.25, MES: 0.25, ES: 0.25, M2K: 0.1, RTY: 0.1, MYM: 1, YM: 1, MGC: 0.1, GC: 0.1, MCL: 0.01, CL: 0.01 };

/**
 * Stop loss for a planned dollar risk: entry -/+ risk / (point value x size),
 * rounded to the contract's tick. null when the symbol's point value is unknown.
 */
export const stopFromRisk = ({ symbol, direction, entry_price, position_size }, riskUsd) => {
  const pv = POINT_VALUE[symbol];
  if (!pv || !(riskUsd > 0) || !(position_size > 0) || !(entry_price > 0)) return null;
  const tick = TICK[symbol] || 0.01;
  const points = Math.round(riskUsd / (pv * position_size) / tick) * tick;
  const sl = direction === "Short" ? entry_price + points : entry_price - points;
  return Math.round(sl / tick) * tick;
};

/** "MNQH27" / "CON.F.US.MNQ.H27" / "/MNQH7" -> "MNQ" */
const cleanSymbol = (raw) => {
  const s = String(raw || "").trim().toUpperCase();
  const parts = s.split(".");
  if (parts.length >= 4) return parts[parts.length - 2];
  return s.replace(/^\//, "").replace(/[FGHJKMNQUVXZ]\d{1,2}$/, "") || s;
};

export const parseTopstepXFile = (buffer, { timeZone, riskUsd } = {}) => {
  // raw: keep date cells as the text TopstepX wrote, so no zone is guessed for us
  const wb = XLSX.read(buffer, { type: "buffer", raw: true });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });

  const headerIndex = rows.findIndex(isTopstepXHeader);
  if (headerIndex === -1) return null;

  const h = rows[headerIndex].map(norm);
  const idx = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, names]) => [k, h.findIndex((c) => names.includes(c))]),
  );
  const get = (row, k) => (idx[k] === -1 ? undefined : row[idx[k]]);

  return rows
    .slice(headerIndex + 1)
    .map((row) => {
      if (!row || row.every((c) => c === "" || c === null)) return null;
      const entryDate = parseTopstepXDate(get(row, "entered"), timeZone);
      const exitDate = parseTopstepXDate(get(row, "exited"), timeZone);
      const contract = String(get(row, "contract") ?? "").trim();
      if (!contract || !entryDate || !exitDate) return null;

      const gross = toNum(get(row, "pnl")) ?? 0;
      const fees = Math.abs(toNum(get(row, "fees")) ?? 0);
      const commissions = Math.abs(toNum(get(row, "commissions")) ?? 0);
      const pl = Math.round((gross - fees - commissions) * 100) / 100;
      const side = String(get(row, "side") ?? "").trim().toLowerCase();
      const id = String(get(row, "id") ?? "").trim();
      const symbol = cleanSymbol(contract);
      const direction = side.startsWith("s") || side === "1" || side === "ask" ? "Short" : "Long";
      const entryPrice = toNum(get(row, "entryPrice")) ?? 0;
      const size = Math.abs(toNum(get(row, "size")) ?? 0);
      const stop = stopFromRisk({ symbol, direction, entry_price: entryPrice, position_size: size }, riskUsd);

      return {
        symbol,
        direction,
        entry_date: entryDate,
        entry_price: entryPrice,
        position_size: size,
        // Planned risk -> stop; without it the stop stays empty to complete later
        stop_loss: stop ?? 0,
        ...(stop !== null && { risk_usd: riskUsd }),
        take_profit: null,
        risk_percent: 0,
        exit_date: exitDate,
        exit_price: toNum(get(row, "exitPrice")) ?? 0,
        profit_loss: pl,
        outcome: pl > 0.01 ? "Win" : pl < -0.01 ? "Loss" : "Break-even",
        review_notes: `TopstepX ${contract}: P&L bruto ${gross}, fees ${fees}, comisiones ${commissions}.`,
        external_id: id ? `topstepx_${id}` : `topstepx_${symbol}_${entryDate}_${exitDate}`,
        source: "topstepx",
      };
    })
    .filter(Boolean);
};
