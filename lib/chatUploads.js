// lib/chatUploads.js
// -----------------------------------------------------------------------------
// THE ONLY WAY CHAT ATTACHMENTS REACH THE DISK. Feature 05 owns this file.
//
// SERVER ONLY (node:fs). NO new packages: Next route handlers already parse
// multipart with request.formData(), and we store the bytes as received
// (sharp-based image resizing belongs to Feature 12's lib/uploads.js - a
// different concern, deliberately not started early).
//
// SECURITY MODEL: files are written OUTSIDE public/ (to uploads/groups/) so
// nothing is ever served raw. Reading one goes through
// app/api/groups/file/route.js, which checks the requester's membership in
// the group that owns the file before a byte leaves the disk. Filenames are
// UUIDs - the original name is metadata, never a path component (no
// traversal, no overwrite-by-filename).
// -----------------------------------------------------------------------------

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { ALLOWED_UPLOADS, FILE_MAX_BYTES } from "@/lib/groupConstants";

/** Same shape as the other features' errors - routes catch by name. */
export class UploadError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

const UPLOAD_ROOT = path.join(process.cwd(), "uploads", "groups");

const EXT_TO_MIME = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

/**
 * Validate and store one uploaded File (from request.formData()).
 * Returns { storedPath: "<groupId>/<uuid>.<ext>", kind: "image"|"pdf",
 *           originalName } - only storedPath is ever written to the database.
 */
export async function saveChatAttachment(groupId, file) {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new UploadError("No file received", 400);
  }
  const ext = ALLOWED_UPLOADS[file.type];
  if (!ext) {
    throw new UploadError("Only images (jpg, png, webp) and PDFs are allowed", 400);
  }
  if (file.size <= 0) {
    throw new UploadError("The file is empty", 400);
  }
  if (file.size > FILE_MAX_BYTES) {
    throw new UploadError("The file is too large (5 MB maximum)", 400);
  }

  const dir = path.join(UPLOAD_ROOT, String(groupId));
  await mkdir(dir, { recursive: true });

  const filename = `${randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, filename), buffer);

  return {
    storedPath: `${groupId}/${filename}`,
    kind: ext === "pdf" ? "pdf" : "image",
    originalName: typeof file.name === "string" ? file.name.slice(0, 120) : "file",
  };
}

/**
 * Validate a stored path and read the file. The path shape is pinned to
 * exactly what saveChatAttachment writes - anything else (dots, slashes,
 * tricks) is a 400, and path.resolve + startsWith proves the result never
 * escapes the upload root.
 */
export async function readChatAttachment(storedPath) {
  const match = /^(\d+)\/([0-9a-f-]+)\.(jpg|jpeg|png|webp|pdf)$/.exec(
    String(storedPath ?? "")
  );
  if (!match) throw new UploadError("Invalid file reference", 400);

  const absolute = path.resolve(UPLOAD_ROOT, match[1], `${match[2]}.${match[3]}`);
  if (!absolute.startsWith(UPLOAD_ROOT)) {
    throw new UploadError("Invalid file reference", 400);
  }

  let buffer;
  try {
    buffer = await readFile(absolute);
  } catch {
    throw new UploadError("File not found", 404);
  }

  return { buffer, contentType: EXT_TO_MIME[match[3]] };
}
