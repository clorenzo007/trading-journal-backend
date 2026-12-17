import express from "express";
import mongoose from "mongoose";
import auth from "../middleware/authMiddleware.js";
import { requireAdmin } from "../middleware/admin.js";
import Trade from "../models/Trade.js";
import TradingAccount from "../models/TradingAccount.js";
import User from "../models/User.js";

// ===========================================
// REVIEW ROUTES — Base path: /review
// Admins can read any user's journal (read only) and comment on trades.
// The trade's owner reads those comments with the trade and can reply.
// ===========================================
const router = express.Router();
router.use(auth);

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const isAdmin = (req) => req.user.role === "admin";

// A user's accounts (admin)
router.get("/users/:userId/accounts", requireAdmin, async (req, res) => {
  try {
    if (!isId(req.params.userId)) return res.status(400).json({ error: "Invalid user id" });
    const user = await User.findById(req.params.userId).select("email role").lean();
    if (!user) return res.status(404).json({ error: "User not found" });
    const accounts = await TradingAccount.find({ userId: user._id }).sort({ createdAt: 1 }).lean();
    res.json({ user, accounts });
  } catch (err) {
    console.error("REVIEW ACCOUNTS ERROR:", err);
    res.status(500).json({ error: "Error fetching accounts" });
  }
});

// Trades of one of a user's accounts (admin)
router.get("/users/:userId/accounts/:accountId/trades", requireAdmin, async (req, res) => {
  try {
    const { userId, accountId } = req.params;
    if (!isId(userId) || !isId(accountId)) return res.status(400).json({ error: "Invalid account id" });
    const trades = await Trade.find({ user: userId, account: accountId }).sort({ entry_date: -1 }).lean();
    res.json(trades);
  } catch (err) {
    console.error("REVIEW TRADES ERROR:", err);
    res.status(500).json({ error: "Failed to fetch trades" });
  }
});

// One trade: admins any trade, everyone else only their own
async function loadTrade(req, res) {
  if (!isId(req.params.id)) {
    res.status(400).json({ error: "Invalid trade id" });
    return null;
  }
  const trade = await Trade.findById(req.params.id);
  if (!trade || (!isAdmin(req) && String(trade.user) !== String(req.user._id))) {
    res.status(404).json({ error: "Trade not found" });
    return null;
  }
  return trade;
}

router.get("/trades/:id", async (req, res) => {
  try {
    const trade = await loadTrade(req, res);
    if (trade) res.json(trade);
  } catch (err) {
    console.error("REVIEW TRADE ERROR:", err);
    res.status(500).json({ error: "Failed to fetch trade" });
  }
});

// Add a comment (admin or the trade's owner)
router.post("/trades/:id/comments", async (req, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return res.status(400).json({ error: "Comment is required" });
    if (text.length > 4000) return res.status(400).json({ error: "Comment is too long" });
    const trade = await loadTrade(req, res);
    if (!trade) return;
    trade.comments.push({ author: req.user._id, authorEmail: req.user.email, authorRole: req.user.role, text });
    await trade.save();
    res.status(201).json(trade.comments);
  } catch (err) {
    console.error("ADD COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to add comment" });
  }
});

// Delete a comment (its author or an admin)
router.delete("/trades/:id/comments/:commentId", async (req, res) => {
  try {
    const trade = await loadTrade(req, res);
    if (!trade) return;
    const comment = trade.comments.id(req.params.commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (!isAdmin(req) && String(comment.author) !== String(req.user._id)) {
      return res.status(403).json({ error: "You can only delete your own comments" });
    }
    comment.deleteOne();
    await trade.save();
    res.json(trade.comments);
  } catch (err) {
    console.error("DELETE COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to delete comment" });
  }
});

export default router;
