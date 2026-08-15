// lib/repos/busRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR BUS TRACKING LIVES IN THIS FILE.
//
// DB CONTRACT: buses, bus_assignments and bus_alarms already exist in
// db/schema.sql (frozen). device_tokens is shared with feature 09 via its own
// repo. NO DDL IN THIS FILE.
//
// WORKER-SAFE ON PURPOSE: this file imports ../db.js with a RELATIVE path so
// workers/busAlarmWorker.js (plain Node, no bundler, no "@" alias) can call
// these functions directly. Next.js resolves relative and "@/" imports
// identically, so the app is unaffected.
//
// THE TELEMETRY INVARIANT: one UPDATE per ping on the bus's single row. A row
// per ping would be ~1,000 junk rows per bus per day - never do that.
// -----------------------------------------------------------------------------

import { query, withTransaction } from "../db.js";

/** Same shape as the other features' errors - routes catch by name. */
export class BusError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "BusError";
    this.status = status;
  }
}

function toNumber(value) {
  return Number(value);
}

// =============================================================================
// ADMIN - create a bus (+ its driver login) in ONE transaction
// =============================================================================

/**
 * Create a bus AND its driver login atomically: a profiles row (role 'bus',
 * must_change_password = true so the driver sets their own password at first
 * login) linked by buses.profile_id. The password hash arrives ready-made -
 * hashing happens in the ROUTE, never here (the authRepo pattern).
 * A duplicate phone number is a friendly 409, not a 500.
 */
export async function createBus({ branchId, busName, routeName, phoneNumber, passwordHash }) {
  try {
    return await withTransaction(async (client) => {
      const profile = await client.query(
        `INSERT INTO profiles (branch_id, role, full_name, phone_number, password_hash, must_change_password)
         VALUES ($1, 'bus', $2, $3, $4, true)
         RETURNING id`,
        [branchId, `Driver - ${busName}`, phoneNumber, passwordHash]
      );
      const profileId = toNumber(profile.rows[0].id);

      const bus = await client.query(
        `INSERT INTO buses (branch_id, profile_id, bus_name, route_name)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [branchId, profileId, busName, routeName]
      );

      return { busId: toNumber(bus.rows[0].id), profileId };
    });
  } catch (err) {
    if (err.code === "23505") {
      throw new BusError("That phone number is already in use", 409);
    }
    throw err;
  }
}

/**
 * The admin's fleet table: every bus of the branch with its driver login,
 * assigned-student count, and a COMPUTED live flag (a ping older than 3
 * minutes means the driver's phone died - never trust is_sharing alone).
 */
export async function listBuses(branchId) {
  const { rows } = await query(
    `SELECT b.id,
            b.bus_name     AS "busName",
            b.route_name   AS "routeName",
            b.last_ping_at AS "lastPingAt",
            p.phone_number AS "driverPhone",
            (SELECT count(*)::int FROM bus_assignments ba WHERE ba.bus_id = b.id) AS "assignedCount",
            (b.is_sharing AND b.last_ping_at > now() - interval '3 minutes') AS "isLive"
       FROM buses b
       LEFT JOIN profiles p ON p.id = b.profile_id
      WHERE b.branch_id = $1
      ORDER BY b.bus_name`,
    [branchId]
  );
  return rows.map((row) => ({ ...row, id: toNumber(row.id) }));
}

// =============================================================================
// DRIVER - the hot path (one UPDATE per ping, no joins, no logging)
// =============================================================================

/** The driver's own bus (one row - buses.profile_id is UNIQUE). */
export async function getBusByProfileId(profileId) {
  const { rows } = await query(
    `SELECT id, bus_name AS "busName", route_name AS "routeName",
            is_sharing AS "isSharing", last_ping_at AS "lastPingAt"
       FROM buses
      WHERE profile_id = $1`,
    [profileId]
  );
  if (!rows[0]) return null;
  return { ...rows[0], id: toNumber(rows[0].id) };
}

/**
 * THE hot path. Exactly one statement, per the DB contract:
 *   UPDATE buses SET ... WHERE profile_id = ...
 * Stopping keeps the last known coordinates (parents see "unavailable", not a
 * frozen map). Coords are COALESCE'd so a stop ping without a fresh fix never
 * blanks them.
 */
export async function updateLocation(profileId, { lat = null, lng = null, sharing }) {
  const result = await query(
    `UPDATE buses
        SET last_lat     = COALESCE($1, last_lat),
            last_lng     = COALESCE($2, last_lng),
            last_ping_at = CASE WHEN $1 IS NULL THEN last_ping_at ELSE now() END,
            is_sharing   = $3
      WHERE profile_id = $4`,
    [lat, lng, sharing, profileId]
  );
  if (result.rowCount === 0) {
    throw new BusError("No bus is linked to this account", 404);
  }
  return { updated: true };
}

// =============================================================================
// PARENT / ADMIN - live reads
// =============================================================================

/** Every bus of the branch for the picker (plain list - owner's choice). */
export async function listBusesForParent(branchId) {
  const { rows } = await query(
    `SELECT b.id, b.bus_name AS "busName", b.route_name AS "routeName",
            (b.is_sharing AND b.last_ping_at > now() - interval '3 minutes') AS "isLive"
       FROM buses b
      WHERE b.branch_id = $1
      ORDER BY b.bus_name`,
    [branchId]
  );
  return rows.map((row) => ({ ...row, id: toNumber(row.id) }));
}

/**
 * One bus's live position. The staleness rule is IN THE SQL: a ping older
 * than 3 minutes reports isSharing=false regardless of the stored flag, so a
 * dead phone can never draw a frozen "live" bus. Branch-scoped.
 */
export async function getLiveLocation(busId, branchId) {
  const { rows } = await query(
    `SELECT b.id,
            b.bus_name AS "busName",
            b.route_name AS "routeName",
            b.last_lat   AS "lat",
            b.last_lng   AS "lng",
            b.last_ping_at AS "lastPingAt",
            (b.is_sharing AND b.last_ping_at > now() - interval '3 minutes') AS "isSharing"
       FROM buses b
      WHERE b.id = $1 AND b.branch_id = $2`,
    [busId, branchId]
  );
  if (!rows[0]) throw new BusError("Bus not found", 404);
  const row = rows[0];
  return {
    ...row,
    id: toNumber(row.id),
    lat: row.lat === null ? null : toNumber(row.lat),
    lng: row.lng === null ? null : toNumber(row.lng),
  };
}

/** The parent's current alarm for one bus (null when unset - drives "Off"). */
export async function getAlarm(busId, parentId) {
  const { rows } = await query(
    `SELECT threshold_minutes AS "thresholdMinutes", fired_on AS "firedOn"
       FROM bus_alarms
      WHERE bus_id = $1 AND parent_id = $2`,
    [busId, parentId]
  );
  return rows[0] ?? null;
}

/**
 * Set/replace the parent's arrival alarm for a bus. ONE upsert riding the
 * UNIQUE(bus_id, parent_id): the same parent's second save moves the
 * threshold and refreshes their home coordinates. Setting a NEW alarm clears
 * today's fired_on so a bus that is already close still alerts once.
 */
export async function setAlarm({ busId, parentId, thresholdMinutes, parentLat, parentLng }) {
  const { rows } = await query(
    `INSERT INTO bus_alarms (bus_id, parent_id, threshold_minutes, parent_lat, parent_lng)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (bus_id, parent_id)
     DO UPDATE SET threshold_minutes = EXCLUDED.threshold_minutes,
                   parent_lat = EXCLUDED.parent_lat,
                   parent_lng = EXCLUDED.parent_lng,
                   fired_on = NULL
     RETURNING id`,
    [busId, parentId, thresholdMinutes, parentLat, parentLng]
  );
  return { alarmId: toNumber(rows[0].id) };
}

/** "Off" - the parent cancelled the alarm for that bus. */
export async function removeAlarm(busId, parentId) {
  const result = await query(
    `DELETE FROM bus_alarms WHERE bus_id = $1 AND parent_id = $2`,
    [busId, parentId]
  );
  return { removed: result.rowCount > 0 };
}

// =============================================================================
// ADMIN - student <-> bus assignment
// =============================================================================

/** Students with their current bus, for the assignment picker. */
export async function listStudentsWithBus(branchId) {
  const { rows } = await query(
    `SELECT s.id AS "studentId", s.full_name AS "fullName", s.roll_number AS "rollNumber",
            c.class_number || ' ' || c.section AS "className",
            ba.bus_id AS "busId"
       FROM students s
       JOIN classes c ON c.id = s.class_id
       LEFT JOIN bus_assignments ba ON ba.student_id = s.id
      WHERE s.branch_id = $1 AND s.is_active = true
      ORDER BY c.class_number, c.section, s.roll_number`,
    [branchId]
  );
  return rows.map((row) => ({
    ...row,
    studentId: toNumber(row.studentId),
    busId: row.busId === null ? null : toNumber(row.busId),
  }));
}

/**
 * Assign a student to a bus. A student has exactly ONE bus (the PK), so this
 * is an upsert: re-assigning moves them. Both ids are verified against the
 * branch first.
 */
export async function assignStudentToBus({ branchId, studentId, busId }) {
  const check = await query(
    `SELECT
       (SELECT count(*)::int FROM students WHERE id = $1 AND branch_id = $3 AND is_active = true) AS "studentOk",
       (SELECT count(*)::int FROM buses WHERE id = $2 AND branch_id = $3) AS "busOk"`,
    [studentId, busId, branchId]
  );
  if (!check.rows[0].studentOk) throw new BusError("That student is not in this branch", 404);
  if (!check.rows[0].busOk) throw new BusError("That bus is not in this branch", 404);

  await query(
    `INSERT INTO bus_assignments (student_id, bus_id) VALUES ($1, $2)
     ON CONFLICT (student_id) DO UPDATE SET bus_id = EXCLUDED.bus_id`,
    [studentId, busId]
  );
  return { assigned: true };
}

export async function unassignStudent({ branchId, studentId }) {
  const result = await query(
    `DELETE FROM bus_assignments
      WHERE student_id = $1
        AND bus_id IN (SELECT id FROM buses WHERE branch_id = $2)`,
    [studentId, branchId]
  );
  if (result.rowCount === 0) throw new BusError("That student has no bus assignment", 404);
  return { removed: true };
}

// =============================================================================
// THE WORKER'S QUERIES (called from workers/busAlarmWorker.js via relative
// import - plain Node, no alias, no bundler)
// =============================================================================

/**
 * ONE query per worker tick: buses that are sharing AND fresh, crossed with
 * alarms that have not fired today. Zero rows outside school-run hours - the
 * worker costs ~nothing overnight.
 */
export async function getAlarmPairs() {
  const { rows } = await query(
    `SELECT a.id AS "alarmId",
            a.threshold_minutes AS "thresholdMinutes",
            a.parent_lat AS "parentLat",
            a.parent_lng AS "parentLng",
            a.parent_id AS "parentId",
            b.id AS "busId",
            b.bus_name AS "busName",
            b.last_lat AS "busLat",
            b.last_lng AS "busLng",
            b.branch_id AS "branchId"
       FROM bus_alarms a
       JOIN buses b ON b.id = a.bus_id
      WHERE b.is_sharing = true
        AND b.last_ping_at > now() - interval '3 minutes'
        AND (a.fired_on IS NULL OR a.fired_on < CURRENT_DATE)`,
    []
  );
  return rows.map((row) => ({
    ...row,
    alarmId: toNumber(row.alarmId),
    parentId: toNumber(row.parentId),
    busId: toNumber(row.busId),
    branchId: toNumber(row.branchId),
  }));
}

/** Anti-spam stamp: this alarm already fired today. */
export async function markAlarmFired(alarmId) {
  await query(
    `UPDATE bus_alarms SET fired_on = CURRENT_DATE WHERE id = $1`,
    [alarmId]
  );
}
