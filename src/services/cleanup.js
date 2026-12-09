import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.js";
import User from "../models/User.js";
import TradingAccount from "../models/TradingAccount.js";
import Trade from "../models/Trade.js";
import NoTradeDay from "../models/NoTradeDay.js";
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
 * Borra las cuentas indicadas del usuario, con sus trades (e imágenes) y días sin trade.
 * Si se borró la cuenta activa, activa la cuenta no archivada más antigua que quede.
 * Devuelve las cuentas borradas y cuántos trades se fueron con ellas.
 */
export async function deleteAccountsCascade(userId, accountIds) {
  const accounts = await TradingAccount.find({ _id: { $in: toIds(accountIds) }, userId })
    .select("_id name status")
    .lean();
  if (accounts.length === 0) return { accounts: [], trades: 0 };

  const ids = accounts.map((a) => a._id);
  const trades = await Trade.find({ account: { $in: ids } })
    .select("entryImage reviewImage contextImage")
    .lean();

  const tradeResult = await Trade.deleteMany({ account: { $in: ids } });
  await NoTradeDay.deleteMany({ account: { $in: ids } });
  await TradingAccount.deleteMany({ _id: { $in: ids } });
  await destroyImages(tradeImageIds(trades));

  if (accounts.some((a) => a.status === "active")) {
    const stillActive = await TradingAccount.exists({ userId, status: "active" });
    if (!stillActive) {
      const next = await TradingAccount.findOne({ userId, status: "inactive" }).sort({ createdAt: 1 });
      if (next) {
        next.status = "active";
        await next.save();
      }
    }
  }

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

  const accountIds = await TradingAccount.distinct("_id", { userId: { $in: ids } });

  await Promise.all([
    Trade.deleteMany({ $or: [{ user: { $in: ids } }, { account: { $in: accountIds } }] }),
    NoTradeDay.deleteMany({ $or: [{ user: { $in: ids } }, { account: { $in: accountIds } }] }),
    TradingAccount.deleteMany({ userId: { $in: ids } }),
    Strategy.deleteMany({ user: { $in: ids } }),
    Pattern.deleteMany({ user: { $in: ids } }),
    ListItem.deleteMany({ user: { $in: ids } }),
    Setup.deleteMany({ user: { $in: ids } }),
    Concept.deleteMany({ user: { $in: ids } }),
  ]);
  const result = await User.deleteMany({ _id: { $in: ids } });

  await destroyImages([
    ...tradeImageIds(trades),
    ...setups.flatMap((s) => [s.theoryImage?.public_id, s.exampleImage?.public_id]),
    ...concepts.flatMap((c) => [c.image?.public_id, ...(c.images || []).map((i) => i?.public_id)]),
  ]);

  return { users: result.deletedCount };
}
