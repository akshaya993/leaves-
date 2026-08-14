// lib/timetableConstants.js
// -----------------------------------------------------------------------------
// SHARED BY THE BROWSER AND THE SERVER. This file must NEVER import anything -
// same hard rule as lib/leaveConstants.js / lib/marksConstants.js. The builder
// (browser) and the publish route (server) must agree on template structure,
// day counts and capacity math, and this file is why they cannot drift.
// -----------------------------------------------------------------------------

// Days per week is an admin choice at template creation (owner decision):
// 5 = Mon-Fri, 6 = Mon-Sat (the school's seeded pattern), 7 = Mon-Sun.
export const DAY_COUNT_OPTIONS = [5, 6, 7];

export const DAY_NAMES = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
];
export const DAY_NAMES_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const PERIODS_MIN = 1;
export const PERIODS_MAX = 12;
export const TEMPLATE_LIMIT = 20; // per branch, enforced server-side
export const TEMPLATE_NAME_MAX = 60;
export const QUOTA_MIN = 1;
export const QUOTA_MAX = 60;
export const BREAK_MINUTES_MIN = 5;
export const BREAK_MINUTES_MAX = 90;

export const DEFAULT_DAY_START = "09:00";
export const DEFAULT_PERIOD_MINUTES = 45;

/**
 * Today's day_of_week (1 = Monday ... 7 = Sunday) in IST - drives the
 * today-first view on the teacher and parent screens.
 */
export function todayDayOfWeek() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
  }).format(new Date());
  const index = DAY_NAMES_SHORT.indexOf(parts);
  return index === -1 ? 1 : index + 1;
}

/**
 * Normalise a stored template structure into ONE canonical shape.
 *
 * The seeded template predates the builder and uses an older shape
 * ({ labels, periods, lunch_after }); the builder writes
 * { periodsPerDay, dayCount, breaks, timeLabels, defaultDurationMins }.
 * Reading both shapes here means old templates keep working with zero data
 * migration.
 */
export function normalizeTemplate(structure) {
  const s = structure && typeof structure === "object" ? structure : {};
  const periodsPerDay = Number(s.periodsPerDay ?? s.periods ?? 0);
  const dayCount = Number(s.dayCount ?? 6);
  const breaks = Array.isArray(s.breaks)
    ? s.breaks
    : s.lunch_after
      ? [{ afterPeriod: Number(s.lunch_after), label: "Lunch", minutes: 60 }]
      : [];
  const timeLabels = Array.isArray(s.timeLabels)
    ? s.timeLabels
    : Array.isArray(s.labels)
      ? s.labels
      : [];
  return {
    periodsPerDay,
    dayCount: DAY_COUNT_OPTIONS.includes(dayCount) ? dayCount : 6,
    breaks,
    timeLabels,
    defaultDurationMins: Number(s.defaultDurationMins ?? DEFAULT_PERIOD_MINUTES),
  };
}

/** The number of fillable slots: every period of every day (breaks are
 *  dividers between period rows, never slots themselves). */
export function gridCapacity(periodsPerDay, dayCount) {
  return Number(periodsPerDay) * Number(dayCount);
}

/**
 * Build the default "HH:MM - HH:MM" labels from a day-start time: each period
 * lasts durationMins, and a break pushes the clock forward by its minutes
 * right after its period.
 */
export function generateTimeLabels({ dayStart, periodsPerDay, durationMins, breaks = [] }) {
  const [startHour, startMinute] = String(dayStart || DEFAULT_DAY_START)
    .split(":")
    .map(Number);
  if (Number.isNaN(startHour) || Number.isNaN(startMinute)) return [];

  const breakAfter = new Map(breaks.map((b) => [Number(b.afterPeriod), Number(b.minutes) || 0]));
  const fmt = (totalMinutes) =>
    `${String(Math.floor(totalMinutes / 60) % 24).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;

  const labels = [];
  let cursor = startHour * 60 + startMinute;
  for (let period = 1; period <= periodsPerDay; period += 1) {
    const end = cursor + durationMins;
    labels.push(`${fmt(cursor)} - ${fmt(end)}`);
    cursor = end + (breakAfter.get(period) ?? 0);
  }
  return labels;
}

const TIME_LABEL_RE = /^([01]\d|2[0-3]):[0-5]\d( - ([01]\d|2[0-3]):[0-5]\d)?$/;

/**
 * Validate a template structure (shared: the builder checks before saving,
 * the API re-checks before writing). Returns an error string or null.
 * The time label regex accepts both "09:00 - 09:45" (builder-generated) and
 * plain "09:00" (the seeded template's older style).
 */
export function validateStructure(structure) {
  const s = normalizeTemplate(structure);

  if (!Number.isInteger(s.periodsPerDay) || s.periodsPerDay < PERIODS_MIN || s.periodsPerDay > PERIODS_MAX) {
    return `Periods per day must be a whole number between ${PERIODS_MIN} and ${PERIODS_MAX}`;
  }
  if (!DAY_COUNT_OPTIONS.includes(s.dayCount)) {
    return `Days per week must be one of ${DAY_COUNT_OPTIONS.join(", ")}`;
  }
  const seenBreaks = new Set();
  for (const brk of s.breaks) {
    const after = Number(brk?.afterPeriod);
    const minutes = Number(brk?.minutes);
    if (!Number.isInteger(after) || after < 1 || after >= s.periodsPerDay) {
      return "Each break must follow a period that is not the last one";
    }
    if (seenBreaks.has(after)) return "Two breaks cannot follow the same period";
    seenBreaks.add(after);
    if (!String(brk?.label ?? "").trim()) return "Each break needs a label";
    if (!Number.isFinite(minutes) || minutes < BREAK_MINUTES_MIN || minutes > BREAK_MINUTES_MAX) {
      return `Break length must be ${BREAK_MINUTES_MIN}-${BREAK_MINUTES_MAX} minutes`;
    }
  }
  if (s.timeLabels.length !== s.periodsPerDay) {
    return `Exactly ${s.periodsPerDay} time labels are required (one per period)`;
  }
  for (const label of s.timeLabels) {
    if (!TIME_LABEL_RE.test(String(label).trim())) {
      return `Invalid time label "${label}" - use "09:00 - 09:45"`;
    }
  }
  return null;
}
