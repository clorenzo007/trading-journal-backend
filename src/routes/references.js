import express from "express";
import auth from "../middleware/authMiddleware.js";
import { requireAdmin } from "../middleware/admin.js";
import upload from "../middleware/upload.js";
import {
  getReferences,
  createReference,
  updateReference,
  deleteReference,
  updateReferencesOrder,
  seedReferences,
} from "../controllers/referenceController.js";

const router = express.Router();

// ===========================================
// REFERENCE MATERIAL ROUTES
// Base Path: /references
// Todos los usuarios autenticados leen; sólo admins crean, editan y borran.
// ===========================================
router.use(auth);

router.get("/", getReferences);

const files = upload.fields([
  { name: "cover", maxCount: 1 },
  { name: "file", maxCount: 1 },
]);

router.post("/", requireAdmin, files, createReference);
router.post("/seed", requireAdmin, seedReferences);
router.put("/order", requireAdmin, updateReferencesOrder);
router.put("/:id", requireAdmin, files, updateReference);
router.delete("/:id", requireAdmin, deleteReference);

export default router;
