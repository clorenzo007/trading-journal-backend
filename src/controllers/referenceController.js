import cloudinary from "../config/cloudinary.js";
import ReferenceItem, { REFERENCE_CATEGORIES } from "../models/ReferenceItem.js";
import { parseEnglishVersion, REFERENCE_EN_FIELDS } from "../utils/englishVersion.js";

// Material inicial (lo que estaba en el journal). Se carga sólo a pedido, desde Setup.
const DEFAULT_ITEMS = {
  book: [
    { title: "Hábitos Atómicos", author: "James Clear", en: { title: "Atomic Habits" } },
    { title: "Trading al Día", author: "Emilio Ruiz" },
    { title: "El poder del ahora", author: "Eckhart Tolle", en: { title: "The Power of Now" } },
    { title: "El monje que vendió su Ferrari", author: "Robin Sharma", en: { title: "The Monk Who Sold His Ferrari" } },
    { title: "Despierta tu Héroe Interior", author: "Víctor Hugo Manzanilla" },
    { title: "Piense y hágase Rico", author: "Napoleon Hill", en: { title: "Think and Grow Rich" } },
    { title: "Deja de ser tú", author: "Joe Dispenza", en: { title: "Breaking the Habit of Being Yourself" } },
  ],
  site: [
    {
      title: "Forex Factory",
      description: "Calendario económico",
      en: { description: "Economic calendar" },
      url: "https://www.forexfactory.com/calendar",
    },
    {
      title: "Myfxbook",
      description: "Calculadora del tamaño de la posición",
      en: { description: "Position size calculator" },
      url: "https://www.myfxbook.com/es/forex-calculators/position-size",
    },
  ],
  media: [],
};

const EDITABLE_FIELDS = ["title", "author", "description", "url", "order"];

// =========================
// HELPERS
// =========================
function uploadToCloudinary(file, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) reject(error);
      else resolve({ url: result.secure_url, public_id: result.public_id, name: file.originalname });
    });
    stream.end(file.buffer);
  });
}

async function destroyFromCloudinary(asset, resourceType) {
  if (!asset?.public_id) return;
  try {
    await cloudinary.uploader.destroy(asset.public_id, { resource_type: resourceType });
  } catch (err) {
    console.error("REFERENCE ASSET DELETE ERROR:", err);
  }
}

const uploadCover = (file) =>
  uploadToCloudinary(file, { folder: "references/covers", resource_type: "image" });

// Los documentos (PDF, EPUB...) se suben como "raw" para que se puedan descargar tal cual.
const uploadDocument = (file) =>
  uploadToCloudinary(file, {
    folder: "references/files",
    resource_type: "raw",
    use_filename: true,
    unique_filename: true,
  });

function pickFields(body) {
  const data = {};
  for (const key of EDITABLE_FIELDS) {
    if (body[key] !== undefined) data[key] = body[key];
  }
  if (data.order !== undefined) data.order = Number(data.order) || 0;
  if (body.en !== undefined) data.en = parseEnglishVersion(body.en, REFERENCE_EN_FIELDS);
  return data;
}

function validate(data, { partial = false } = {}) {
  if (!partial || data.title !== undefined) {
    if (!data.title || !String(data.title).trim()) return "Title is required";
  }
  if (data.url && !/^https?:\/\//i.test(data.url)) {
    return "The link must start with http:// or https://";
  }
  return null;
}

function firstFile(req, field) {
  return req.files?.[field]?.[0];
}

function isTrue(value) {
  return value === true || value === "true";
}

// =========================
// GET ALL (any authenticated user)
// =========================
export const getReferences = async (req, res) => {
  try {
    const filter = REFERENCE_CATEGORIES.includes(req.query.category) ? { category: req.query.category } : {};
    const items = await ReferenceItem.find(filter).sort({ order: 1, createdAt: 1 });
    res.json(items);
  } catch (err) {
    console.error("GET REFERENCES ERROR:", err);
    res.status(500).json({ error: "Failed to fetch reference material" });
  }
};

// =========================
// CREATE (admin)
// =========================
export const createReference = async (req, res) => {
  try {
    const { category } = req.body;
    if (!REFERENCE_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: "Invalid category" });
    }

    const data = pickFields(req.body);
    const error = validate(data);
    if (error) return res.status(400).json({ error });

    const coverFile = firstFile(req, "cover");
    const docFile = firstFile(req, "file");
    if (coverFile) data.cover = await uploadCover(coverFile);
    if (docFile) data.file = await uploadDocument(docFile);

    if (data.order === undefined) {
      const last = await ReferenceItem.findOne({ category }).sort({ order: -1 });
      data.order = last ? last.order + 1 : 0;
    }

    const item = await ReferenceItem.create({ ...data, category, createdBy: req.user._id });
    res.status(201).json(item);
  } catch (err) {
    console.error("CREATE REFERENCE ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// =========================
// UPDATE (admin)
// Acepta archivos nuevos (reemplazan a los anteriores) y los flags
// removeCover / removeFile para quitarlos.
// =========================
export const updateReference = async (req, res) => {
  try {
    const item = await ReferenceItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: "Item not found" });

    const data = pickFields(req.body);
    const error = validate(data, { partial: true });
    if (error) return res.status(400).json({ error });

    const coverFile = firstFile(req, "cover");
    const docFile = firstFile(req, "file");

    if (coverFile || isTrue(req.body.removeCover)) {
      await destroyFromCloudinary(item.cover, "image");
      item.cover = coverFile ? await uploadCover(coverFile) : undefined;
    }
    if (docFile || isTrue(req.body.removeFile)) {
      await destroyFromCloudinary(item.file, "raw");
      item.file = docFile ? await uploadDocument(docFile) : undefined;
    }

    Object.assign(item, data);
    await item.save();
    res.json(item);
  } catch (err) {
    console.error("UPDATE REFERENCE ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// =========================
// DELETE (admin)
// =========================
export const deleteReference = async (req, res) => {
  try {
    const item = await ReferenceItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: "Item not found" });

    await destroyFromCloudinary(item.cover, "image");
    await destroyFromCloudinary(item.file, "raw");
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE REFERENCE ERROR:", err);
    res.status(500).json({ error: "Failed to delete item" });
  }
};

// =========================
// REORDER (admin) — body: { orders: [{ id, order }] }
// =========================
export const updateReferencesOrder = async (req, res) => {
  try {
    const orders = Array.isArray(req.body.orders) ? req.body.orders : [];
    await Promise.all(orders.map(({ id, order }) => ReferenceItem.updateOne({ _id: id }, { order })));
    res.json({ success: true });
  } catch (err) {
    console.error("UPDATE REFERENCES ORDER ERROR:", err);
    res.status(500).json({ error: "Failed to update order" });
  }
};

// =========================
// LOAD DEFAULTS (admin) — sólo si esa categoría está vacía
// =========================
export const seedReferences = async (req, res) => {
  try {
    const { category } = req.body;
    if (!REFERENCE_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: "Invalid category" });
    }
    const existing = await ReferenceItem.countDocuments({ category });
    if (existing > 0) return res.status(409).json({ error: "This list already has items" });

    const defaults = DEFAULT_ITEMS[category] || [];
    const items = await ReferenceItem.insertMany(
      defaults.map((d, i) => ({ ...d, category, order: i, createdBy: req.user._id })),
    );
    res.status(201).json(items);
  } catch (err) {
    console.error("SEED REFERENCES ERROR:", err);
    res.status(500).json({ error: "Failed to load default items" });
  }
};
