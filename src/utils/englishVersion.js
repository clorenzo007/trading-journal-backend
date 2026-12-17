/**
 * English version of shared content (concepts, setups, reference material).
 * The Spanish text stays in the main fields; `en` holds the same fields in
 * English and the frontend shows it when the app is in English. Images and
 * files are not translated.
 */

/** Normalizes `en` from a JSON body or a multipart field (a JSON string). */
export function parseEnglishVersion(value, fields) {
  if (value === undefined) return undefined;
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  if (!v || typeof v !== "object") return undefined;
  const out = {};
  for (const f of fields) {
    if (v[f] === undefined) continue;
    if (Array.isArray(v[f])) out[f] = v[f].map((x) => String(x ?? "").trim()).filter(Boolean);
    else out[f] = String(v[f] ?? "").trim();
  }
  return out;
}

export const CONCEPT_EN_FIELDS = ["title", "subtitle", "description", "items", "note"];
export const SETUP_EN_FIELDS = ["title", "description"];
export const REFERENCE_EN_FIELDS = ["title", "author", "description"];
