// lib/marksConstants.js
// -----------------------------------------------------------------------------
// SHARED BY THE BROWSER AND THE SERVER. This file must NEVER import anything -
// no database, no pg, no Node modules. The marks entry grid (browser) and the
// submit route / report card (server) must compute marks, percentages and GPA
// identically. Two copies would eventually drift - the same reason
// lib/leaveConstants.js and lib/notificationConstants.js exist.
//
// THE RULES IN THIS FILE WERE LOCKED WITH THE PRODUCT OWNER (see the feature 07
// decisions doc in context/):
//   - scores are 0..max_marks, up to 2 decimals
//   - absent is a FLAG (is_absent), stored with score 0 - and it counts as 0
//     in totals, percentage and GPA
//   - GPA is the CONTINUOUS 10-point scale (per subject: score/max * 10,
//     averaged over subjects) - NOT the CBSE letter bands
// -----------------------------------------------------------------------------

// The three display states of one student's marks cell. Derived, never stored:
//   not_entered -> no marks row exists        -> "Not updated yet"
//   absent      -> row exists, is_absent=true -> "Absent"
//   entered     -> row exists, is_absent=false -> the real score (0 is genuine)
export const CELL_STATES = ["entered", "absent", "not_entered"];

// Score precision mirrors NUMERIC(6,2) in the database.
export const SCORE_MAX_DECIMALS = 2;

/**
 * Validates one score against the exam's maximum. Returns an error string or
 * null. Used by the entry grid (instant red input) AND the submit route
 * (authoritative) - identical rules on both sides by construction.
 */
export function scoreError(score, maxMarks) {
  const value = Number(score);
  if (Number.isNaN(value)) return "Enter a number";
  if (value < 0) return "Marks cannot be negative";
  if (value > Number(maxMarks)) return `Cannot exceed ${maxMarks}`;
  const decimals = (String(score).split(".")[1] || "").length;
  if (decimals > SCORE_MAX_DECIMALS) return "At most 2 decimal places";
  return null;
}

/**
 * Percentage out of 100, one decimal. Absent contributes its stored 0 (the
 * locked rule: absent counts as zero). Subjects with no row are simply not in
 * the lists the repo hands us, so they never drag an average down.
 */
export function percentage(totalScore, totalMax) {
  const max = Number(totalMax);
  if (!max || max <= 0) return 0;
  return Math.round((Number(totalScore) / max) * 1000) / 10;
}

/**
 * The GPA formula (locked): the CONTINUOUS 10-point scale.
 *   per subject:  point = (score / max_marks) * 10
 *   GPA:          average of the per-subject points, one decimal
 * Absent counts as 0 for that subject. Rows are plain objects with
 * { score, maxMarks } so this works on both sides of the wire.
 */
export function gpa10(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const points = rows.map((row) => {
    const max = Number(row.maxMarks);
    if (!max || max <= 0) return 0;
    return (Number(row.score) / max) * 10;
  });
  const average = points.reduce((sum, point) => sum + point, 0) / points.length;
  return Math.round(average * 10) / 10;
}

/**
 * The school's academic year string, e.g. "2026-27". The year starts in June
 * (the seeded calendar runs Jun 2026 - Apr 2027). Used when an admin creates
 * an exam, so the year is never typed by hand.
 */
export function currentAcademicYear() {
  const now = new Date();
  const istNow = new Date(
    now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  const year = istNow.getFullYear();
  const month = istNow.getMonth() + 1; // 1-12
  const start = month >= 6 ? year : year - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}

/** "98.5" stays "98.5", "75.0" shows as "75" - marks are not money. */
export function formatScore(value) {
  const number = Number(value);
  if (Number.isNaN(number)) return "0";
  return Number.isInteger(number) ? String(number) : String(number);
}

/** Pass/fail for one subject row. Absent (score 0) fails a positive pass mark. */
export function isFail(score, passMarks) {
  return Number(score) < Number(passMarks);
}
