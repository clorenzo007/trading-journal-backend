import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    // ===========================================
    // USER CREDENTIALS
    // ===========================================
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      minlength: 6,
    },

    // ===========================================
    // PERMISSIONS & STATUS
    // ===========================================
    role: {
      type: String,
      enum: ["admin", "user"],
      default: "user",
    },
    active: {
      type: Boolean,
      default: true,
    },

    // ===========================================
    // EMAIL VERIFICATION
    // Existing users (created before this field existed) read as verified
    // by default; only accounts created through register() are marked
    // unverified and must confirm the code sent to their email.
    // ===========================================
    emailVerified: {
      type: Boolean,
      default: true,
    },
    verificationCode: {
      type: String,
      default: null,
      select: false,
    },
    verificationCodeExpires: {
      type: Date,
      default: null,
      select: false,
    },

    // ===========================================
    // PASSWORD RECOVERY
    // The emailed code is stored only as a SHA-256 hash. Attempts are
    // counted so a 6-digit code cannot be brute-forced.
    // ===========================================
    resetPasswordCodeHash: {
      type: String,
      default: null,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      default: null,
      select: false,
    },
    resetPasswordAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    resetPasswordRequestedAt: {
      type: Date,
      default: null,
      select: false,
    },
    // Tokens issued before this moment are rejected by authMiddleware,
    // so changing the password signs out every other session.
    passwordChangedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

// =========================================================================
// MIDDLEWARE: HASH PASSWORD
// Automatically hashes the password before saving a new or modified user.
// =========================================================================
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  if (!this.isNew) {
    // 1s back so the token issued right after this save is still valid.
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }
  next();
});

// =========================================================================
// METHOD: COMPARE PASSWORD
// Compares a candidate password with the hashed password in the database.
// =========================================================================
userSchema.methods.comparePassword = function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

export default mongoose.model("User", userSchema);
