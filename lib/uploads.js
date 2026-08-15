// lib/uploads.js
// -----------------------------------------------------------------------------
// THE ONLY FILE THAT WRITES POST IMAGES TO DISK. Feature 12 owns it.
//
// SERVER ONLY (node:fs + sharp - a client component must never import this).
//
// THE STORAGE MODEL (locked with the owner; the full standalone guide lives
// in the storage guide in context/):
//   - bytes live on DISK, never in the database (the DB stores only the path)
//   - the root is the project-root images-storage/ folder - NOT public/, so
//     nothing is ever served without a signed-in session check
//   - every image is resized to max 1600px wide and re-encoded as WebP q80
//     (sharp): a 3-8 MB phone photo becomes ~150-300 KB with no visible loss
//   - filenames are random 16-hex; the original name never becomes a path part
//
// WANT TO MOVE STORAGE LATER (another disk, S3, a mounted volume)? The root
// is exactly one constant below, and serving is exactly one route
// (app/api/posts/image). The guide in context/ walks the move step by step.
// -----------------------------------------------------------------------------

import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import sharpImport from "sharp";

// Same interop guard as the web-push import in lib/push.js: accept both the
// module and its .default shape so a bundler surprise can never 500 a post.
const sharp = sharpImport?.default ?? sharpImport;

/** Same shape as the other features' errors - routes catch by name. */
export class UploadError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

// THE ONE CONSTANT THAT DECIDES WHERE IMAGES LIVE. Everything else flows
// from it. See the storage guide in context/ before changing it.
const STORAGE_ROOT = path.join(process.cwd(), "images-storage", "posts");

const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

// The shape every stored path takes: <year>/<month>/<16-hex>.webp.
const STORED_PATH_RE = /^(\d{4})\/(\d{2})\/([0-9a-f]{16})\.webp$/;

/**
 * Validate + compress + store one uploaded image.
 *   buffer   - the raw upload bytes (the route checked the size already;
 *              we re-check, because a route is a caller, not a guarantee)
 *   mimeType - the browser's declared type (validated against the allowlist)
 * Returns the STORED PATH ("2026/08/a1b2c3d4e5f60718.webp") - never a URL.
 */
export async function savePostImage(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new UploadError("No image received", 400);
  }
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
    throw new UploadError("Only JPEG, PNG or WebP images are allowed", 400);
  }

  let webp;
  try {
    webp = await sharp(buffer)
      .rotate() // phone photos carry their rotation in EXIF - honour it
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    // sharp rejects a corrupt or mislabelled file - one clean error either way.
    throw new UploadError("That file is not a readable image", 400);
  }

  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const dir = path.join(STORAGE_ROOT, year, month);
  await mkdir(dir, { recursive: true });

  const filename = `${randomBytes(8).toString("hex")}.webp`;
  await writeFile(path.join(dir, filename), webp);

  return `${year}/${month}/${filename}`;
}

/**
 * Validate a stored path and read the file for the serving route. The regex
 * pins the exact shape savePostImage writes; path.resolve + startsWith proves
 * the result never escapes the storage root.
 */
export async function readPostImage(storedPath) {
  if (!STORED_PATH_RE.test(String(storedPath ?? ""))) {
    throw new UploadError("Invalid image reference", 400);
  }
  const absolute = path.resolve(STORAGE_ROOT, storedPath);
  if (!absolute.startsWith(STORAGE_ROOT)) {
    throw new UploadError("Invalid image reference", 400);
  }
  try {
    const buffer = await readFile(absolute);
    return { buffer, contentType: "image/webp" };
  } catch {
    throw new UploadError("Image not found", 404);
  }
}

/** Hard-delete a post's image file. A missing file is NOT an error (the DB
 *  row is already gone - leftover files are the harmless direction). */
export async function deletePostImage(storedPath) {
  if (!STORED_PATH_RE.test(String(storedPath ?? ""))) return;
  const absolute = path.resolve(STORAGE_ROOT, storedPath);
  if (!absolute.startsWith(STORAGE_ROOT)) return;
  try {
    await unlink(absolute);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      // Housekeeping only: never surface a disk hiccup as an API failure.
      console.error("[uploads] could not delete image file:", err.message);
    }
  }
}
