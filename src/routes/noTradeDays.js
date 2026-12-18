import express from "express";
import auth from "../middleware/authMiddleware.js";
import { requireActiveAccount } from "../middleware/activeAccount.js";
import {
  getNoTradeDays,
  createNoTradeDay,
  updateNoTradeDay,
  deleteNoTradeDay,
  uploadNoTradeDayImages,
  deleteNoTradeDayImage,
} from "../controllers/noTradeDayController.js";
import upload from "../middleware/upload.js";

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

// Screenshots (optional): append images / remove one by public_id (?public_id=...)
router.post("/:id/images", upload.array("images", 10), uploadNoTradeDayImages);
router.delete("/:id/images", deleteNoTradeDayImage);

export default router;
