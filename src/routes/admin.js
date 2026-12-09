import express from "express";
import User from "../models/User.js";
import TradingAccount from "../models/TradingAccount.js";
import { deleteUsersCascade } from "../services/cleanup.js";
import auth from "../middleware/authMiddleware.js";
import { requireAdmin } from "../middleware/admin.js";
import {
  getStrategies,
  createStrategy,
  deleteStrategy,
  getPatterns,
  createPattern,
  deletePattern,
  getListItems,
  createListItem,
  updateListItem,
  deleteListItem,
  updateStrategy,
  updatePattern,
} from "../controllers/adminController.js";

const router = express.Router();

// ===========================================
// GLOBAL MIDDLEWARE
// Todas las rutas requieren usuario autenticado.
// Solo la gestión de usuarios (/users) requiere rol admin; strategies, patterns
// y list-items son datos propios de cada usuario (filtrados por req.user._id).
// ===========================================
router.use(auth);
router.use("/users", requireAdmin);

// listar usuarios (cada uno con sus cuentas de trading y el estado de cada una)
router.get("/users", async (req, res) => {
  try {
    const users = await User.find().select("-password").sort({ createdAt: -1 }).lean();
    const accounts = await TradingAccount.find({ userId: { $in: users.map((u) => u._id) } })
      .select("userId name accountType provider status createdAt")
      .sort({ createdAt: 1 })
      .lean();

    const byUser = new Map();
    for (const a of accounts) {
      const key = String(a.userId);
      if (!byUser.has(key)) byUser.set(key, []);
      byUser.get(key).push({
        _id: a._id,
        name: a.name,
        accountType: a.accountType,
        provider: a.provider,
        status: a.status,
      });
    }

    res.json(users.map((u) => ({ ...u, accounts: byUser.get(String(u._id)) || [] })));
  } catch (err) {
    console.error("LIST USERS ERROR:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// eliminar todos los usuarios que no tienen ninguna cuenta de trading asociada
// (cuentas archivadas cuentan como asociadas). Nunca borra al admin que lo pide.
router.delete("/users/without-accounts", async (req, res) => {
  try {
    const withAccounts = await TradingAccount.distinct("userId");
    const filter = {
      _id: { $nin: [...withAccounts, req.user._id] },
    };
    const orphans = await User.find(filter).select("email").lean();
    if (orphans.length === 0) return res.json({ deleted: 0, emails: [] });

    const result = await deleteUsersCascade(orphans.map((u) => u._id));
    res.json({ deleted: result.users, emails: orphans.map((u) => u.email) });
  } catch (err) {
    console.error("DELETE USERS WITHOUT ACCOUNTS ERROR:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// crear usuario (admin)
router.post("/users", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = req.body.role || "user";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Invalid email" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    if (!["admin", "user"].includes(role)) {
      return res.status(400).json({ error: "Invalid role" });
    }

    const exists = await User.findOne({ email });
    if (exists) return res.status(409).json({ error: "User already exists" });

    const user = await User.create({ email, password, role }); // pre-save hook hashes password
    const { password: _omit, ...safe } = user.toObject();
    res.status(201).json(safe);
  } catch (err) {
    console.error("CREATE USER ERROR:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// activar / desactivar
router.patch("/users/:id/toggle", async (req, res) => {
  if (req.params.id === req.user._id.toString()) {
    return res.status(400).json({ error: "Cannot disable yourself" });
  }

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  user.active = !user.active;
  await user.save();
  res.json(user);
});

// cambiar rol
router.patch("/users/:id/role", async (req, res) => {
  const { role } = req.body;
  if (!["admin", "user"].includes(role)) {
    return res.status(400).json({ error: "Invalid role" });
  }

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  user.role = role;
  await user.save();
  res.json(user);
});

// resetear contraseña (admin)
router.patch("/users/:id/password", async (req, res) => {
  const { password } = req.body;
  if (!password || password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  user.password = password; // pre-save hook will hash it
  await user.save();
  res.json({ message: "Password updated successfully" });
});

// eliminar usuario
router.delete("/users/:id", async (req, res) => {
  if (req.params.id === req.user._id.toString()) {
    return res.status(400).json({ error: "Cannot delete yourself" });
  }

  try {
    const user = await User.findById(req.params.id).select("_id");
    if (!user) return res.status(404).json({ error: "User not found" });

    // borra también sus cuentas, trades, imágenes y listas
    await deleteUsersCascade([user._id]);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    console.error("DELETE USER ERROR:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ==========================
// STRATEGIES & PATTERNS
// ==========================
router.get("/strategies", getStrategies);
router.post("/strategies", createStrategy);
router.put("/strategies/:id", updateStrategy);
router.delete("/strategies/:id", deleteStrategy);

router.get("/patterns", getPatterns);
router.post("/patterns", createPattern);
router.put("/patterns/:id", updatePattern);
router.delete("/patterns/:id", deletePattern);

// ==========================
// LIST ITEMS (Emotions, Reasons)
// ==========================
router.get("/list-items/:type", getListItems);
router.post("/list-items", createListItem);
router.put("/list-items/:id", updateListItem);
router.delete("/list-items/:id", deleteListItem);

export default router;
