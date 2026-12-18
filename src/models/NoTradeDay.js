import mongoose from "mongoose";

/**
 * A session the trader watched but did NOT trade.
 *
 * Logging these days matters as much as logging trades: it shows how often the
 * model gives no entry, why, and whether the daily bias played out anyway.
 * One record per account and date.
 */
const NoTradeDaySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TradingAccount",
      required: true,
      index: true,
    },

    // Session date as "YYYY-MM-DD" (string, to keep the local calendar day)
    date: { type: String, required: true },

    symbol: { type: String, trim: true },

    stage: {
      type: String,
      enum: ["Evaluación", "Express", "Fondeada", "Personal", "Backtest"],
    },

    // Daily bias of the day and where it came from
    daily_bias: {
      type: String,
      enum: ["Up", "Down", "Neutral"],
    },
    bias_source: {
      type: String,
      enum: ["crt", "trend", "none"],
    },

    // Why there was no trade (keys of NO_TRADE_REASONS in the frontend)
    reason: { type: String, required: true },

    // Model confluences that DID appear during the session (keys of MODEL_CHECKLIST)
    confluences: {
      type: [String],
      default: undefined,
    },

    // Did price do what the bias said? ("yes" | "no" | "partial")
    bias_played_out: {
      type: String,
      enum: ["yes", "no", "partial"],
    },

    notes: { type: String, trim: true },

    // Optional market screenshots (stored in Cloudinary)
    images: {
      type: [
        {
          _id: false,
          url: { type: String, required: true },
          public_id: { type: String, required: true },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

NoTradeDaySchema.index({ account: 1, date: 1 }, { unique: true });

export default mongoose.model("NoTradeDay", NoTradeDaySchema);
