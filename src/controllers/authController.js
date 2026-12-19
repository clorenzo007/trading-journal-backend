import User from "../models/User.js";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import {
  generateVerificationCode,
  sendVerificationCodeEmail,
  sendPasswordResetEmail,
} from "../utils/sendEmail.js";

const CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const RESET_MAX_ATTEMPTS = 5;
const RESET_RESEND_COOLDOWN_MS = 60 * 1000; // 1 minute
const MIN_PASSWORD_LENGTH = 6;

function hashCode(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

function codeMatches(code, storedHash) {
  const a = Buffer.from(hashCode(code), "hex");
  const b = Buffer.from(storedHash || "", "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Generates a JWT token for the authenticated user.
 * Verified by `authMiddleware`.
 * @param {string} id - User ID
 */
function generateToken(id) {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "30d" });
}

async function issueAndSendCode(user) {
  const code = generateVerificationCode();
  user.verificationCode = code;
  user.verificationCodeExpires = new Date(Date.now() + CODE_TTL_MS);
  await user.save();
  await sendVerificationCodeEmail(user.email, code);
}

// =========================
// REGISTER
// =========================
export const register = async (req, res) => {
  try {
    let { email, password } = req.body;

    email = (email || "").trim().toLowerCase();
    password = password || "";

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ error: "User already exists" });

    // 🔥 NO hashear acá (el model pre('save') lo hace)
    const user = await User.create({
      email,
      password,
      emailVerified: false,
      // role will default to "user" per the model definition
    });

    try {
      await issueAndSendCode(user);
    } catch (mailErr) {
      console.error("REGISTER: could not send verification email:", mailErr.message);
      // El usuario ya existe en la base; no lo dejamos colgado sin forma de
      // seguir — puede pedir que le reenvíen el código más tarde.
    }

    return res.json({
      needsVerification: true,
      email: user.email,
    });
  } catch (err) {
    console.error("REGISTER ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// VERIFY EMAIL
// =========================
export const verifyEmail = async (req, res) => {
  try {
    let { email, code } = req.body;
    email = (email || "").trim().toLowerCase();
    code = (code || "").trim();

    if (!email || !code) {
      return res.status(400).json({ error: "Email and code are required" });
    }

    const user = await User.findOne({ email }).select("+verificationCode +verificationCodeExpires");
    if (!user) return res.status(400).json({ error: "Invalid credentials" });

    if (user.emailVerified) {
      return res.json({
        token: generateToken(user._id),
        user: { _id: user._id, email: user.email, role: user.role },
      });
    }

    if (
      !user.verificationCode ||
      !user.verificationCodeExpires ||
      user.verificationCodeExpires.getTime() < Date.now()
    ) {
      return res.status(400).json({ error: "Code expired, request a new one" });
    }

    if (user.verificationCode !== code) {
      return res.status(400).json({ error: "Invalid code" });
    }

    user.emailVerified = true;
    user.verificationCode = null;
    user.verificationCodeExpires = null;
    await user.save();

    return res.json({
      token: generateToken(user._id),
      user: { _id: user._id, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error("VERIFY EMAIL ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// RESEND VERIFICATION CODE
// =========================
export const resendVerificationCode = async (req, res) => {
  try {
    let { email } = req.body;
    email = (email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "Email is required" });

    const user = await User.findOne({ email });
    // No revelamos si el email existe o no.
    if (!user || user.emailVerified) {
      return res.json({ ok: true });
    }

    await issueAndSendCode(user);
    return res.json({ ok: true });
  } catch (err) {
    console.error("RESEND CODE ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// LOGIN
// =========================
export const login = async (req, res) => {
  try {
    let { email, password } = req.body;

    email = (email || "").trim().toLowerCase();
    password = password || "";

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ error: "Invalid credentials" });

    const ok = await user.comparePassword(password);
    if (!ok) return res.status(400).json({ error: "Invalid credentials" });

    if (user.active === false) {
      return res.status(403).json({ error: "Tu usuario está desactivado. Contactá al administrador." });
    }

    if (!user.emailVerified) {
      return res.status(403).json({ error: "Email not verified", needsVerification: true, email: user.email });
    }

    return res.json({
      token: generateToken(user._id),
      user: { _id: user._id, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error("LOGIN ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// FORGOT PASSWORD
// Emails a 6-digit code. Always answers ok so the endpoint does not reveal
// which emails have an account.
// =========================
export const forgotPassword = async (req, res) => {
  try {
    let { email } = req.body;
    email = (email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "Email is required" });

    const user = await User.findOne({ email }).select("+resetPasswordRequestedAt");
    if (!user || user.active === false) return res.json({ ok: true });

    const last = user.resetPasswordRequestedAt?.getTime() || 0;
    if (Date.now() - last < RESET_RESEND_COOLDOWN_MS) return res.json({ ok: true });

    const code = generateVerificationCode();
    user.resetPasswordCodeHash = hashCode(code);
    user.resetPasswordExpires = new Date(Date.now() + CODE_TTL_MS);
    user.resetPasswordAttempts = 0;
    user.resetPasswordRequestedAt = new Date();
    await user.save();

    try {
      await sendPasswordResetEmail(user.email, code);
    } catch (mailErr) {
      console.error("FORGOT PASSWORD: could not send email:", mailErr.message);
      return res.status(500).json({ error: "Could not send email, try again later" });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("FORGOT PASSWORD ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// RESET PASSWORD
// Checks the emailed code, sets the new password and logs the user in.
// =========================
export const resetPassword = async (req, res) => {
  try {
    let { email, code, password } = req.body;
    email = (email || "").trim().toLowerCase();
    code = (code || "").trim();
    password = password || "";

    if (!email || !code || !password) {
      return res.status(400).json({ error: "Email, code and new password are required" });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const user = await User.findOne({ email }).select(
      "+resetPasswordCodeHash +resetPasswordExpires +resetPasswordAttempts",
    );

    if (
      !user ||
      !user.resetPasswordCodeHash ||
      !user.resetPasswordExpires ||
      user.resetPasswordExpires.getTime() < Date.now() ||
      user.resetPasswordAttempts >= RESET_MAX_ATTEMPTS
    ) {
      return res.status(400).json({ error: "Code expired, request a new one" });
    }

    if (user.active === false) {
      return res.status(403).json({ error: "Tu usuario está desactivado. Contactá al administrador." });
    }

    if (!codeMatches(code, user.resetPasswordCodeHash)) {
      user.resetPasswordAttempts += 1;
      await user.save();
      return res.status(400).json({ error: "Invalid code" });
    }

    user.password = password;
    user.resetPasswordCodeHash = null;
    user.resetPasswordExpires = null;
    user.resetPasswordAttempts = 0;
    user.resetPasswordRequestedAt = null;
    // Receiving the code proves the user owns the email.
    user.emailVerified = true;
    user.verificationCode = null;
    user.verificationCodeExpires = null;
    await user.save();

    return res.json({
      token: generateToken(user._id),
      user: { _id: user._id, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error("RESET PASSWORD ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};

// =========================
// GET ME
// =========================
export const getMe = async (req, res) => {
  try {
    // 🔥 nuestro middleware setea req.user.id
    const user = await User.findById(req.user.id).select("-password");
    return res.json(user);
  } catch (err) {
    console.error("GETME ERROR:", err);
    return res.status(500).json({ error: "Server error" });
  }
};
