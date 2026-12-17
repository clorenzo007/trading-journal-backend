import Trade from "../models/Trade.js";
import { parseMT5File, parseFxReplayFile, looksLikeFxReplay, ImportFormatError } from "../utils/mt5Parser.js";
import { parseTopstepXFile } from "../utils/topstepxParser.js";

const SOURCES = { mt5: "MT5", fxreplay: "FX Replay", topstepx: "TopstepX" };

/** The browser's IANA zone, if valid; used for files whose times carry no offset. */
const validZone = (tz) => {
  try {
    if (tz) new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz || undefined;
  } catch {
    return undefined;
  }
};

/**
 * Parses the file in the format of the source the user picked. Throws
 * ImportFormatError (shown to the user) when the file doesn't match it.
 * Messages are English keys the frontend translates; `code` and `vars`
 * let it build the mismatch message in the user's language.
 */
export const parseBySource = (buffer, source, timeZone, riskUsd) => {
  const mismatch = (detected) =>
    Object.assign(
      new ImportFormatError(
        detected
          ? `The file doesn't look like a ${SOURCES[source]} export; it looks like ${SOURCES[detected]}. Pick that source and import again.`
          : `The file doesn't look like a ${SOURCES[source]} export.`,
      ),
      { code: "IMPORT_SOURCE_MISMATCH", vars: { expected: SOURCES[source], detected: detected ? SOURCES[detected] : null } },
    );
  const isTopstepX = () => parseTopstepXFile(buffer, { timeZone }) !== null;

  if (source === "topstepx") {
    const rows = parseTopstepXFile(buffer, { timeZone, riskUsd });
    if (rows === null) throw mismatch(looksLikeFxReplay(buffer) ? "fxreplay" : null);
    return rows;
  }
  if (source === "fxreplay") {
    const rows = parseFxReplayFile(buffer);
    if (rows === null) throw mismatch(isTopstepX() ? "topstepx" : null);
    return rows;
  }
  if (source === "mt5") {
    if (looksLikeFxReplay(buffer)) throw mismatch("fxreplay");
    if (isTopstepX()) throw mismatch("topstepx");
    return parseMT5File(buffer);
  }
  // No source (older clients): detect MT5 / FX Replay as before
  return parseMT5File(buffer);
};

const STRATEGY_LABEL = { mt5: "MT5 Import", fxreplay: "FX Replay Import", topstepx: "TopstepX Import" };

// =========================
// IMPORT MT5 TRADES
// Parses an uploaded file and creates trades in the active account.
// Skips duplicates based on `external_id` (ticket number) within the same account.
// =========================
export const importMT5 = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    // req.account is populated by requireActiveAccount middleware
    const account = req.account;

    if (!account) {
      return res.status(400).json({ error: "No active account" });
    }

    // Parse the file (using the memory buffer)
    let rows;
    try {
      const source = String(req.body?.source || "").toLowerCase();
      if (source && !SOURCES[source]) return res.status(400).json({ error: "Invalid import source" });
      const riskUsd = Number(req.body?.risk_usd);
      rows = parseBySource(req.file.buffer, source, validZone(req.body?.timezone), riskUsd > 0 ? riskUsd : undefined);
    } catch (err) {
      if (err instanceof ImportFormatError) {
        return res.status(400).json({ error: err.message, ...(err.code && { code: err.code, vars: err.vars }) });
      }
      throw err;
    }

    let imported = 0;
    let skipped = 0;
    const errors = [];

    for (const row of rows) {
      try {
        // Check for duplicates based on external_id and account
        if (row.external_id) {
          const existing = await Trade.findOne({
            external_id: row.external_id,
            account: account._id,
          });
          if (existing) {
            skipped++;
            continue;
          }
        }

        // Same trade already entered by hand (no external id): same symbol,
        // side, entry minute and entry price in this account
        const sameTrade = await Trade.findOne({
          account: account._id,
          symbol: row.symbol,
          direction: row.direction,
          entry_date: row.entry_date,
          entry_price: row.entry_price,
        });
        if (sameTrade) {
          skipped++;
          continue;
        }

        await Trade.create({
          user: req.user.id,
          account: account._id,

          symbol: row.symbol,
          direction: row.direction, // Save direction (Long/Short)
          entry_date: row.entry_date,
          entry_price: row.entry_price,
          position_size: row.position_size,
          stop_loss: row.stop_loss,
          take_profit: row.take_profit, // Save take_profit
          // Planned dollar risk as a % of the account's initial balance
          risk_percent:
            row.risk_usd && account.initialBalance > 0
              ? Math.round((row.risk_usd / account.initialBalance) * 10000) / 100
              : row.risk_percent || 0,

          exit_date: row.exit_date,
          exit_price: row.exit_price,
          profit_loss: row.profit_loss,
          outcome: row.outcome,
          ...(row.review_notes && { review_notes: row.review_notes }),

          external_id: row.external_id,
          source: row.source || "mt5",
          strategy_type: STRATEGY_LABEL[row.source] || "MT5 Import",
          pattern: "N/A",
        });

        imported++;
      } catch (err) {
        errors.push(`Error in row ${row.external_id || "unknown"}: ${err.message}`);
      }
    }

    return res.json({
      imported,
      skipped,
      errors,
      account: {
        id: account._id,
        name: account.name,
      },
    });
  } catch (err) {
    console.error("IMPORT MT5 ERROR:", err);
    return res.status(500).json({ error: "Import failed" });
  }
};
