import NoTradeDay from "../models/NoTradeDay.js";
import cloudinary from "../config/cloudinary.js";
import { accountImageFolder } from "../services/accountFolders.js";

const MAX_IMAGES = 10;

function uploadBuffer(file, folder) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image" },
      (error, result) => {
        if (error) reject(error);
        else resolve({ url: result.secure_url, public_id: result.public_id });
      },
    );
    stream.end(file.buffer);
  });
}

async function destroyImages(images = []) {
  await Promise.all(
    images.map((img) =>
      cloudinary.uploader.destroy(img.public_id).catch((e) =>
        console.error("CLOUDINARY DESTROY ERROR:", img.public_id, e?.message),
      ),
    ),
  );
}

const findOwned = (req) =>
  NoTradeDay.findOne({ _id: req.params.id, user: req.user._id, account: req.account._id });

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
    await destroyImages(day.images);
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE NO-TRADE DAY ERROR:", err);
    res.status(500).json({ error: "Failed to delete no-trade day" });
  }
};

// =======================
// UPLOAD SCREENSHOTS (append)
// =======================
export const uploadNoTradeDayImages = async (req, res) => {
  try {
    const files = (req.files || []).filter((f) => f.mimetype?.startsWith("image/"));
    if (files.length === 0) return res.status(400).json({ error: "No images uploaded" });

    const day = await findOwned(req);
    if (!day) return res.status(404).json({ error: "No-trade day not found" });

    if ((day.images?.length || 0) + files.length > MAX_IMAGES) {
      return res.status(400).json({ error: `Maximum ${MAX_IMAGES} images per day` });
    }

    const folder = await accountImageFolder(req.account, "no-trade-days");
    const uploaded = await Promise.all(files.map((file) => uploadBuffer(file, folder)));
    day.images = [...(day.images || []), ...uploaded];
    await day.save();
    res.json(day);
  } catch (err) {
    console.error("UPLOAD NO-TRADE DAY IMAGES ERROR:", err);
    res.status(500).json({ error: "Failed to upload images" });
  }
};

// =======================
// DELETE ONE SCREENSHOT
// =======================
export const deleteNoTradeDayImage = async (req, res) => {
  try {
    const publicId = req.query.public_id;
    if (!publicId) return res.status(400).json({ error: "Missing public_id" });

    const day = await findOwned(req);
    if (!day) return res.status(404).json({ error: "No-trade day not found" });

    const img = (day.images || []).find((i) => i.public_id === publicId);
    if (!img) return res.status(404).json({ error: "Image not found" });

    await destroyImages([img]);
    day.images = day.images.filter((i) => i.public_id !== publicId);
    await day.save();
    res.json(day);
  } catch (err) {
    console.error("DELETE NO-TRADE DAY IMAGE ERROR:", err);
    res.status(500).json({ error: "Failed to delete image" });
  }
};
