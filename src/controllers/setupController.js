import { parseEnglishVersion, SETUP_EN_FIELDS } from "../utils/englishVersion.js";
import Setup from "../models/Setup.js";
import cloudinary from "../config/cloudinary.js";

// ================= GET ALL SETUPS (GLOBAL) =================
export const getSetups = async (req, res) => {
  try {
    const setups = await Setup.find({}).sort({ order: 1, createdAt: -1 });
    res.json(setups);
  } catch (err) {
    console.error("GET SETUPS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch setups" });
  }
};

// ================= CREATE SETUP =================
// Creates a new trading setup definition.
// Handles optional image uploads for theory and example.
export const createSetup = async (req, res) => {
  try {
    const setup = new Setup({
      ...req.body,
      ...(req.body.en !== undefined && { en: parseEnglishVersion(req.body.en, SETUP_EN_FIELDS) }),
      user: req.user._id,
    });

    // Handle files if provided during creation (theoryImage, exampleImage)
    if (req.files) {
      const uploadPromises = [];

      if (req.files.theoryImage) {
        uploadPromises.push(new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "trading-journal/setups/theory" },
            (err, res) => err ? reject(err) : resolve({ field: 'theoryImage', ...res })
          );
          stream.end(req.files.theoryImage[0].buffer);
        }));
      }

      if (req.files.exampleImage) {
        uploadPromises.push(new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "trading-journal/setups/example" },
            (err, res) => err ? reject(err) : resolve({ field: 'exampleImage', ...res })
          );
          stream.end(req.files.exampleImage[0].buffer);
        }));
      }

      const results = await Promise.all(uploadPromises);
      results.forEach(res => {
        setup[res.field] = {
          url: res.secure_url,
          public_id: res.public_id
        };
      });
    }

    await setup.save();
    res.status(201).json(setup);
  } catch (err) {
    console.error("CREATE SETUP ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// ================= UPDATE SETUP =================
export const updateSetup = async (req, res) => {
  try {
    const data = { ...req.body };
    if (data.en !== undefined) data.en = parseEnglishVersion(data.en, SETUP_EN_FIELDS);
    const setup = await Setup.findOneAndUpdate({ _id: req.params.id }, data, { new: true });
    if (!setup) return res.status(404).json({ error: "Setup not found" });
    res.json(setup);
  } catch (err) {
    console.error("UPDATE SETUP ERROR:", err);
    res.status(400).json({ error: err.message });
  }
};

// ================= DELETE SETUP =================
export const deleteSetup = async (req, res) => {
  try {
    const setup = await Setup.findOne({ _id: req.params.id });
    if (!setup) return res.status(404).json({ error: "Setup not found" });

    // Delete images from Cloudinary if they exist
    if (setup.theoryImage?.public_id) {
      await cloudinary.uploader.destroy(setup.theoryImage.public_id);
    }
    if (setup.exampleImage?.public_id) {
      await cloudinary.uploader.destroy(setup.exampleImage.public_id);
    }

    await Setup.deleteOne({ _id: setup._id });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE SETUP ERROR:", err);
    res.status(500).json({ error: "Failed to delete setup" });
  }
};

// ================= UPLOAD SETUP IMAGE =================
export const uploadSetupImage = async (req, res) => {
  const { field } = req.params; // 'theory' or 'example'
  if (!["theory", "example"].includes(field)) {
    return res.status(400).json({ error: "Invalid field" });
  }

  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const result = await cloudinary.uploader.upload_stream(
      { folder: `trading-journal/setups/${field}` },
      async (error, uploaded) => {
        if (error) return res.status(500).json({ error: "Cloudinary error" });

        const setup = await Setup.findOne({ _id: req.params.id });
        if (!setup) return res.status(404).json({ error: "Setup not found" });

        const imageField = field === "theory" ? "theoryImage" : "exampleImage";

        // Delete old image if it exists
        if (setup[imageField]?.public_id) {
          try {
            await cloudinary.uploader.destroy(setup[imageField].public_id);
          } catch (err) {
            console.error("OLD SETUP IMAGE DELETE ERROR:", err);
          }
        }

        setup[imageField] = {
          url: uploaded.secure_url,
          public_id: uploaded.public_id,
        };

        await setup.save();
        res.json(setup);
      },
    );

    result.end(req.file.buffer);
  } catch (err) {
    console.error("SETUP IMAGE UPLOAD ERROR:", err);
    res.status(500).json({ error: "Upload failed" });
  }
};

// ================= UPDATE SETUPS ORDER =================
export const updateSetupsOrder = async (req, res) => {
  try {
    const { orders } = req.body; // Array of { id, order }
    const promises = orders.map(({ id, order }) =>
      Setup.findOneAndUpdate({ _id: id }, { order })
    );
    await Promise.all(promises);
    res.json({ success: true });
  } catch (err) {
    console.error("UPDATE SETUPS ORDER ERROR:", err);
    res.status(500).json({ error: "Failed to update order" });
  }
};
