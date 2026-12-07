import express from "express";
import auth from "../middleware/authMiddleware.js";
import { requireActiveAccount } from "../middleware/activeAccount.js";
import {
  getNoTradeDays,
  createNoTradeDay,
  updateNoTradeDay,
  deleteNoTradeDay,
} from "../controllers/noTradeDayController.js";

const router = express.Router();

// ===========================================
// NO-TRADE DAY ROUTES
// Base Path: /no-trade-days
// Requires: Auth + Active Account
// ===========================================
router.use(auth);
router.use(requireActiveAccount);

router.get("/", getNoTradeDays);
router.post("/", createNoTradeDay);
router.put("/:id", updateNoTradeDay);
router.delete("/:id", deleteNoTradeDay);

export default router;
