import express from "express";
import auth from "../middleware/authMiddleware.js";
import { getMonthlyReview, saveMonthlyReview } from "../controllers/monthlyReviewController.js";

const router = express.Router();

// Base Path: /monthly-reviews — each user reads and writes only their own.
router.use(auth);

router.get("/:month", getMonthlyReview);
router.put("/:month", saveMonthlyReview);

export default router;
