import MonthlyReview, { MONTHLY_ANSWER_KEYS } from "../models/MonthlyReview.js";

const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** Only the known questions, always as text. */
export function pickAnswers(answers) {
  const out = {};
  for (const k of MONTHLY_ANSWER_KEYS) out[k] = String(answers?.[k] ?? "").trim();
  return out;
}

// GET /monthly-reviews/:month (own answers; empty if there are none yet)
export const getMonthlyReview = async (req, res) => {
  try {
    const { month } = req.params;
    if (!isMonth(month)) return res.status(400).json({ error: "Invalid month" });
    const review = await MonthlyReview.findOne({ user: req.user._id, month });
    res.json(review || { month, answers: {} });
  } catch (err) {
    console.error("GET MONTHLY REVIEW ERROR:", err);
    res.status(500).json({ error: "Failed to fetch monthly review" });
  }
};

// PUT /monthly-reviews/:month — body: { answers }
export const saveMonthlyReview = async (req, res) => {
  try {
    const { month } = req.params;
    if (!isMonth(month)) return res.status(400).json({ error: "Invalid month" });
    const review = await MonthlyReview.findOneAndUpdate(
      { user: req.user._id, month },
      { $set: { answers: pickAnswers(req.body.answers) } },
      { new: true, upsert: true, runValidators: true },
    );
    res.json(review);
  } catch (err) {
    if (err.name === "ValidationError") return res.status(400).json({ error: err.message });
    console.error("SAVE MONTHLY REVIEW ERROR:", err);
    res.status(500).json({ error: "Failed to save monthly review" });
  }
};
