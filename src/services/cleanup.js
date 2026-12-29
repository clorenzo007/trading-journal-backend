import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.js";
import { deleteAccountFolders } from "./accountFolders.js";
import User from "../models/User.js";
import TradingAccount from "../models/TradingAccount.js";
import Trade from "../models/Trade.js";
import NoTradeDay from "../models/NoTradeDay.js";
import MonthlyReview from "../models/MonthlyReview.js";
import Strategy from "../models/Strategy.js";
import Pattern from "../models/Pattern.js";
import ListItem from "../models/ListItem.js";
import Setup from "../models/Setup.js";
import Concept from "../models/Concept.js";

// =========================================================================
// CLEANUP
// Borrado en cascada: nada de lo que cuelga de una cuenta o de un usuario
// queda huérfano en la base ni en Cloudinary.
// =========================================================================

const toIds = (ids) => ids.map((id) => new mongoose.Types.ObjectId(String(id)));

const tradeImageIds = (trades) =>
  trades.flatMap((t) => [t.entryImage?.public_id, t.reviewImage?.public_id, t.contextImage?.public_id]);

const dayImageIds = (days) => days.flatMap((d) => (d.images || []).map((i) => i?.public_id));

// Best effort: si Cloudinary falla, los datos igual se borran y queda en el log.
async function destroyImages(publicIds) {
  const ids = [...new Set(publicIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      await cloudinary.api.delete_resources(chunk);
    } catch (err) {
      console.error("CLEANUP: could not delete images from Cloudinary:", chunk, err?.message || err);
    }
  }
}

/**
 * Borra de Cloudinary las imágenes de trades ya eliminados de la base.
 * Si otro trade todavía usa la misma imagen, se conserva.
 */
export async function destroyTradeImages(trades) {
  const ids = [...new Set(tradeImageIds(trades).filter(Boolean))];
  if (ids.length === 0) return;
  const inUse = await Trade.find({
    $or: ["entryImage", "reviewImage", "contextImage"].map((f) => ({ [`${f}.public_id`]: { $in: ids } })),
  })
    .select("entryImage reviewImage contextImage")
    .lean();
  const keep = new Set(tradeImageIds(inUse));
  await destroyImages(ids.filter((id) => !keep.has(id)));
}

/**
 * Borra las cuentas indicadas del usuario, con sus trades y días sin trade (e imágenes) y su carpeta en Cloudinary.
 * Devuelve las cuentas borradas y cuántos trades se fueron con ellas.
 */
export async function deleteAccountsCascade(userId, accountIds) {
  const accounts = await TradingAccount.find({ _id: { $in: toIds(accountIds) }, userId })
    .select("_id name status imageFolder")
    .lean();
  if (accounts.length === 0) return { accounts: [], trades: 0 };

  const ids = accounts.map((a) => a._id);
  const trades = await Trade.find({ account: { $in: ids } })
    .select("entryImage reviewImage contextImage")
    .lean();
  const days = await NoTradeDay.find({ account: { $in: ids } }).select("images").lean();

  const tradeResult = await Trade.deleteMany({ account: { $in: ids } });
  await NoTradeDay.deleteMany({ account: { $in: ids } });
  await TradingAccount.deleteMany({ _id: { $in: ids } });
  await destroyImages([...tradeImageIds(trades), ...dayImageIds(days)]);
  await deleteAccountFolders(accounts);

  return {
    accounts: accounts.map((a) => ({ _id: a._id, name: a.name })),
    trades: tradeResult.deletedCount,
  };
}

/**
 * Borra usuarios y todo lo suyo: cuentas, trades, días sin trade, estrategias,
 * patrones, listas, setups y conceptos (con sus imágenes en Cloudinary).
 */
export async function deleteUsersCascade(userIds) {
  const ids = toIds(userIds);
  if (ids.length === 0) return { users: 0 };

  const [trades, setups, concepts] = await Promise.all([
    Trade.find({ user: { $in: ids } }).select("entryImage reviewImage contextImage").lean(),
    Setup.find({ user: { $in: ids } }).select("theoryImage exampleImage").lean(),
    Concept.find({ user: { $in: ids } }).select("image images").lean(),
  ]);

  const accounts = await TradingAccount.find({ userId: { $in: ids } }).select("imageFolder").lean();
  const accountIds = accounts.map((a) => a._id);
  const days = await NoTradeDay.find({ $or: [{ user: { $in: ids } }, { account: { $in: accountIds } }] })
    .select("images")
    .lean();

  await Promise.all([
    Trade.deleteMany({ $or: [{ user: { $in: ids } }, { account: { $in: accountIds } }] }),
    NoTradeDay.deleteMany({ $or: [{ user: { $in: ids } }, { account: { $in: accountIds } }] }),
    TradingAccount.deleteMany({ userId: { $in: ids } }),
    Strategy.deleteMany({ user: { $in: ids } }),
    Pattern.deleteMany({ user: { $in: ids } }),
    ListItem.deleteMany({ user: { $in: ids } }),
    Setup.deleteMany({ user: { $in: ids } }),
    Concept.deleteMany({ user: { $in: ids } }),
    MonthlyReview.deleteMany({ user: { $in: ids } }),
  ]);
  const result = await User.deleteMany({ _id: { $in: ids } });

  await destroyImages([
    ...tradeImageIds(trades),
    ...dayImageIds(days),
    ...setups.flatMap((s) => [s.theoryImage?.public_id, s.exampleImage?.public_id]),
    ...concepts.flatMap((c) => [c.image?.public_id, ...(c.images || []).map((i) => i?.public_id)]),
  ]);
  await deleteAccountFolders(accounts);

  return { users: result.deletedCount };
}
