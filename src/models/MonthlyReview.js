import mongoose from "mongoose";

/** Keys of MONTHLY_QUESTIONS in the frontend. */
export const MONTHLY_ANSWER_KEYS = ["learning", "decisions", "enjoyment", "life"];

const answer = { type: String, trim: true, maxlength: 2000 };

/** Answers to the monthly review questions. One record per user and month. */
const MonthlyReviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // "YYYY-MM"
    month: { type: String, required: true },
    answers: Object.fromEntries(MONTHLY_ANSWER_KEYS.map((k) => [k, answer])),
  },
  { timestamps: true },
);

MonthlyReviewSchema.index({ user: 1, month: 1 }, { unique: true });

export default mongoose.model("MonthlyReview", MonthlyReviewSchema);
