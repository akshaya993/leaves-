// lib/groupConstants.js
// -----------------------------------------------------------------------------
// SHARED BY THE BROWSER AND THE SERVER. This file must NEVER import anything -
// same hard rule as the other *Constants.js files (the chat window runs in the
// browser, the routes run on the server, and both must agree on limits and
// the emoji set).
// -----------------------------------------------------------------------------

// The reaction picker set. message_reactions allows ONE emoji per member per
// message (its PRIMARY KEY), and tapping the same emoji again removes it.
export const EMOJI_OPTIONS = ["👍", "❤️", "🙏", "😮", "😂"];

export const MESSAGE_MAX = 2000;         // characters, per message
export const MESSAGES_PAGE = 50;         // per fetch / per history page
export const POLL_MS = 5000;             // chat polling cadence while open

// Attachments (owner's rule: text + images + PDFs; no new packages - uploads
// ride Next's native multipart parsing, files land on our own disk).
export const FILE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_UPLOADS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export const GROUP_TYPES = ["class", "staff", "direct"];

export const GROUP_NAME_MAX = 60;

/** One-line label under a sender's name: teachers carry their core subject,
 *  parents and admins carry their role. */
export function senderRoleLabel(role, subjectName) {
  if (role === "teacher") return subjectName ? `Teacher · ${subjectName}` : "Teacher";
  if (role === "admin") return "Admin";
  if (role === "parent") return "Parent";
  return role;
}
