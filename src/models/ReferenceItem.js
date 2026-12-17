import mongoose from "mongoose";

/**
 * Material de referencia: libros, sitios de interés y podcasts/videos.
 * Es global (lo ven todos los usuarios); sólo los administradores lo editan.
 */
export const REFERENCE_CATEGORIES = ["book", "site", "media"];

const FileSchema = new mongoose.Schema(
  {
    url: String,
    public_id: String,
    name: String,
  },
  { _id: false },
);

const ReferenceItemSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: REFERENCE_CATEGORIES,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    // Autor del libro, o canal / plataforma de un podcast o video
    author: {
      type: String,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    // Link para abrirlo (sitio, video, podcast o libro online)
    url: {
      type: String,
      trim: true,
    },
    // Versión en inglés (se muestra con la app en inglés); los archivos no se traducen
    en: {
      title: { type: String, trim: true },
      author: { type: String, trim: true },
      description: { type: String, trim: true },
    },
    // Portada o miniatura
    cover: FileSchema,
    // Archivo adjunto (por ejemplo el PDF de un libro)
    file: FileSchema,
    order: {
      type: Number,
      default: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

export default mongoose.model("ReferenceItem", ReferenceItemSchema);
