import mongoose from "mongoose";
import { buildAccountFolder, createAccountFolders } from "../services/accountFolders.js";
import { deleteAccountsCascade } from "../services/cleanup.js";
import TradingAccount from "../models/TradingAccount.js";

// =========================
// GET ACCOUNTS
// Fetches all trading accounts for the authenticated user.
// Ordered by creation date (newest first).
// =========================
export const getAccounts = async (req, res) => {
  try {
    const accounts = await TradingAccount.find({ userId: req.user.id }).sort({
      createdAt: -1,
    });
    return res.json(accounts);
  } catch (err) {
    console.error("GET ACCOUNTS ERROR:", err);
    return res.status(500).json({ error: "Error fetching accounts" });
  }
};

// =========================
// CREATE ACCOUNT
// =========================
export const createAccount = async (req, res) => {
  try {
    const name = (req.body.name || "").trim();
    if (!name) return res.status(400).json({ error: "Name required" });

    const creationDate = req.body.creationDate ? new Date(req.body.creationDate) : undefined;
    const meltingDate = req.body.meltingDate ? new Date(req.body.meltingDate) : undefined;

    const _id = new mongoose.Types.ObjectId();
    const account = await TradingAccount.create({
      _id,
      imageFolder: buildAccountFolder({ _id, name }),
      userId: req.user.id,
      name,
      accountType: req.body.accountType || "real",
      provider: req.body.provider,
      currency: req.body.currency || "USD",
      accountNumber: req.body.accountNumber,
      initialBalance: req.body.initialBalance || 0,
      creationDate,
      meltingDate,
      status: "active", // las cuentas nuevas arrancan activas; puede haber varias
    });

    createAccountFolders(account); // in the background: it doesn't delay or block the new account

    return res.json(account);
  } catch (err) {
    console.error("CREATE ACCOUNT ERROR:", err);
    if (err?.code === 11000) {
      return res.status(400).json({ error: "Account already exists" });
    }
    return res.status(500).json({ error: err.message || "Error creating account" });
  }
};

// =========================
// CAMBIAR ESTADO DE UNA CUENTA
// Un usuario puede tener varias cuentas activas a la vez (demo, real, fondeada,
// backtesting...). Cambiar el estado de una cuenta NO toca las demás.
// Cuál cuenta está "en uso" lo decide el frontend (header x-account-id).
// =========================
const setStatus = (status, errorMsg) => async (req, res) => {
  try {
    const updated = await TradingAccount.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { $set: { status } },
      { new: true, runValidators: true },
    );
    if (!updated) return res.status(404).json({ error: "Account not found" });
    return res.json(updated);
  } catch (err) {
    console.error(`SET STATUS ${status} ERROR:`, err);
    if (err?.code === 11000) {
      // ya hay otra cuenta no archivada con el mismo nombre
      return res.status(400).json({ error: "Account already exists" });
    }
    return res.status(500).json({ error: errorMsg });
  }
};

export const activateAccount = setStatus("active", "Error activating account");
export const deactivateAccount = setStatus("inactive", "Error deactivating account");

// =========================
// UPDATE ACCOUNT
// =========================
export const updateAccount = async (req, res) => {
  try {
    const { id } = req.params;

    const updates = { ...req.body };
    delete updates.imageFolder; // only the server decides where images go
    if (typeof updates.name === "string") updates.name = updates.name.trim();

    if (updates.creationDate === "") updates.creationDate = null;
    if (updates.meltingDate === "") updates.meltingDate = null;

    const updated = await TradingAccount.findOneAndUpdate(
      { _id: id, userId: req.user.id },
      { $set: updates },
      { new: true },
    );

    if (!updated) return res.status(404).json({ error: "Account not found" });

    return res.json(updated);
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(400).json({ error: "Account already exists" });
    }
    console.error("UPDATE ACCOUNT ERROR:", err);
    return res.status(500).json({ error: "Error updating account" });
  }
};

// =========================
// ARCHIVE ACCOUNT
// =========================
export const archiveAccount = setStatus("archived", "Error archiving account");

// =========================
// DELETE ACCOUNTS (una o varias, con sus trades)
// DELETE /accounts/:id   o   POST /accounts/delete { ids: [...] }
// =========================
export const deleteAccounts = async (req, res) => {
  try {
    const ids = req.params.id ? [req.params.id] : req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "No IDs provided" });
    }
    if (!ids.every((id) => mongoose.Types.ObjectId.isValid(String(id)))) {
      return res.status(400).json({ error: "Invalid account id" });
    }

    const result = await deleteAccountsCascade(req.user._id, ids);
    if (result.accounts.length === 0) {
      return res.status(404).json({ error: "Account not found" });
    }

    return res.json({ deleted: result.accounts.length, accounts: result.accounts, trades: result.trades });
  } catch (err) {
    console.error("DELETE ACCOUNTS ERROR:", err);
    return res.status(500).json({ error: "Error deleting accounts" });
  }
};
