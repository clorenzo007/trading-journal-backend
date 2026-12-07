import NoTradeDay from "../models/NoTradeDay.js";

// Fields the client is allowed to set (user/account always come from the request)
const FIELDS = [
  "date",
  "symbol",
  "stage",
  "daily_bias",
  "bias_source",
  "reason",
  "confluences",
  "bias_played_out",
  "notes",
];

function pick(body = {}) {
  const out = {};
  for (const k of FIELDS) {
    if (body[k] !== undefined) out[k] = body[k] === "" ? undefined : body[k];
  }
  return out;
}

function duplicateError(err, res) {
  if (err?.code === 11000) {
    res.status(409).json({ error: "There is already a no-trade day for this date" });
    return true;
  }
  return false;
}

// =======================
// GET ALL (ACTIVE ACCOUNT)
// =======================
export const getNoTradeDays = async (req, res) => {
  try {
    const days = await NoTradeDay.find({
      user: req.user._id,
      account: req.account._id,
    }).sort({ date: -1 });
    res.json(days);
  } catch (err) {
    console.error("GET NO-TRADE DAYS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch no-trade days" });
  }
};

// =======================
// CREATE
// =======================
export const createNoTradeDay = async (req, res) => {
  try {
    const day = await NoTradeDay.create({
      ...pick(req.body),
      user: req.user._id,
      account: req.account._id,
    });
    res.status(201).json(day);
  } catch (err) {
    if (duplicateError(err, res)) return;
    console.error("CREATE NO-TRADE DAY ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// =======================
// UPDATE
// =======================
export const updateNoTradeDay = async (req, res) => {
  try {
    const day = await NoTradeDay.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, account: req.account._id },
      pick(req.body),
      { new: true, runValidators: true },
    );
    if (!day) return res.status(404).json({ error: "No-trade day not found" });
    res.json(day);
  } catch (err) {
    if (duplicateError(err, res)) return;
    console.error("UPDATE NO-TRADE DAY ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// =======================
// DELETE
// =======================
export const deleteNoTradeDay = async (req, res) => {
  try {
    const day = await NoTradeDay.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
      account: req.account._id,
    });
    if (!day) return res.status(404).json({ error: "No-trade day not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE NO-TRADE DAY ERROR:", err);
    res.status(500).json({ error: "Failed to delete no-trade day" });
  }
};
