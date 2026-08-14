// lib/leaveConstants.js
// -----------------------------------------------------------------------------
// SHARED BY THE BROWSER AND THE SERVER. This file must NEVER import anything -
// no database, no pg, no Node modules. The apply form runs in the browser and
// the leaves repo runs on the server, but both must count leave days and label
// the options in exactly the same way. Two copies would eventually drift.
// Same reason lib/notificationConstants.js exists.
// -----------------------------------------------------------------------------

// WHICH BUCKET PAYS. staff_details has one total + one used counter per bucket.
//   casual - resets to 0 when the admin runs the year reset
//   earned - never reset; the remaining balance carries forward into next year
export const LEAVE_TYPES = ["casual", "earned"];

export const LEAVE_TYPE_OPTIONS = [
  { value: "casual", label: "Casual Leave", hint: "Resets every year" },
  { value: "earned", label: "Earned Leave", hint: "Carries forward next year" },
];

// WHY the request is being made. Purely a label for the reviewer - it does not
// decide the bucket. Mirrors the CHECK constraint on leave_requests.reason_type.
export const REASON_TYPES = ["casual", "health", "emergency"];

export const REASON_TYPE_OPTIONS = [
  { value: "casual", label: "Casual" },
  { value: "health", label: "Health" },
  { value: "emergency", label: "Emergency" },
];

// Half-day requests are one calendar day worth 0.5, first or second half.
// A full-day request stores NULL in leave_requests.half_day.
export const HALF_DAY_OPTIONS = [
  { value: "first", label: "First half" },
  { value: "second", label: "Second half" },
];

export const DESCRIPTION_MAX = 500;

// Pill colours per request status. Shared by the "My Leaves" history table
// and the admin screens, so a palette change happens in exactly one place.
// (The .pill class carries only the SHAPE - callers supply the colour.)
export const LEAVE_STATUS_STYLES = {
  approved: "bg-ok-soft text-ok",
  rejected: "bg-danger-soft text-danger",
  pending: "bg-warn-soft text-warn",
  cancelled: "bg-raised text-muted",
};

// Admin "Assign Leaves" credit limits: whole days only, per assignment.
export const ASSIGN_MIN = 1;
export const ASSIGN_MAX = 30;

/**
 * Today's date as a "YYYY-MM-DD" string, in IST. The school runs on Indian
 * time no matter where the server clock sits, and every "is this date in the
 * past?" check in this feature compares against this value.
 */
export function todayIst() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** True for a well-formed "YYYY-MM-DD" string (the <input type="date"> shape). */
export function isDateString(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * How many leave days a request consumes.
 *
 * THE COUNTING RULE (locked with the product owner):
 *   - both the start and the end date count (inclusive)
 *   - SUNDAYS are never counted
 *   - every other day counts, holidays included - a teacher who wants a
 *     Saturday holiday off applies around it (Friday once, Monday once)
 *   - a half day is one single day worth 0.5
 *
 * school_calendar is deliberately NOT consulted. It stays an attendance-only
 * table for now; coupling leaves to it was rejected to keep this feature small.
 *
 * @param {string} startDate  "YYYY-MM-DD"
 * @param {string} endDate    "YYYY-MM-DD"
 * @param {string|null} halfDay  "first" | "second" | null
 * @returns {number} 0 means "nothing chargeable here" (e.g. a Sunday-only range)
 */
export function countLeaveDays(startDate, endDate, halfDay = null) {
  if (!isDateString(startDate) || !isDateString(endDate)) return 0;
  if (endDate < startDate) return 0;

  if (halfDay) {
    if (startDate !== endDate) return 0;
    return dayOfWeek(startDate) === 0 ? 0 : 0.5;
  }

  let days = 0;
  const cursor = parseDate(startDate);
  const end = parseDate(endDate);
  while (cursor <= end) {
    if (cursor.getDay() !== 0) days += 1; // 0 = Sunday
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function parseDate(dateString) {
  // Noon anchor: midnight parsing can drift a day behind on some clocks.
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

function dayOfWeek(dateString) {
  return parseDate(dateString).getDay();
}

/**
 * Display helper. "2.5" stays "2.5", but "2.0" shows as "2" - leave counts are
 * not money, so a trailing ".0" is noise.
 */
export function formatDays(value) {
  const number = Number(value);
  if (Number.isNaN(number)) return "0";
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

/** "2026-08-20" -> "20 Aug 2026" (the project's date style). */
export function formatDate(dateString) {
  if (!isDateString(dateString)) return String(dateString ?? "");
  const [, month, day] = dateString.split("-");
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${Number(day)} ${months[Number(month) - 1]} ${dateString.slice(0, 4)}`;
}

/** One day shows as a single date; a span shows as "20 Aug 2026 - 22 Aug 2026". */
export function formatDateRange(startDate, endDate) {
  if (startDate === endDate) return formatDate(startDate);
  return `${formatDate(startDate)} - ${formatDate(endDate)}`;
}
