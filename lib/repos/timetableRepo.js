// lib/repos/timetableRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR TIMETABLES LIVES IN THIS FILE.
//
// DB CONTRACT: timetable_templates, timetables and timetable_slots already
// exist in db/schema.sql (frozen). NO DDL IN THIS FILE. Real-schema notes that
// matter here:
//   - slots carry subject_id (never free text)
//   - "one published timetable per class per year" is a PARTIAL unique index
//     (uq_timetable_live ... WHERE status='published') - so publish must
//     archive the old row BEFORE inserting the new one, in one transaction
//   - day_of_week is 1=Monday..7=Sunday, never a string
//
// Locked owner decisions implemented here:
//   - the roster is ALL teachers of the branch (no assignment relation)
//   - a slot's subject is the placed teacher's CORE subject
//     (staff_details.core_subject_id), derived server-side
//   - publish is strict: every quota used, every slot filled, and no teacher
//     double-booked across classes at the same day+period
// -----------------------------------------------------------------------------

import { query, withTransaction } from "@/lib/db";
import { normalizeTemplate } from "@/lib/timetableConstants";

/** Same shape as AuthError/LeaveError/MarksError - routes catch by name. */
export class TimetableError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "TimetableError";
    this.status = status;
  }
}

function toNumber(value) {
  return Number(value);
}

// =============================================================================
// TEMPLATES (named, reusable structures - never teacher placements)
// =============================================================================

export async function listTemplates(branchId) {
  const { rows } = await query(
    `SELECT id, name, structure, created_at AS "createdAt"
       FROM timetable_templates
      WHERE branch_id = $1
      ORDER BY name`,
    [branchId]
  );
  return rows.map((row) => ({
    id: toNumber(row.id),
    name: row.name,
    structure: normalizeTemplate(row.structure),
    createdAt: row.createdAt,
  }));
}

export async function countTemplates(branchId) {
  const { rows } = await query(
    `SELECT count(*)::int AS count FROM timetable_templates WHERE branch_id = $1`,
    [branchId]
  );
  return rows[0].count;
}

/** Save a named structure. A duplicate name is a friendly 409, not a 500. */
export async function saveTemplate(branchId, name, structure, createdBy) {
  try {
    const { rows } = await query(
      `INSERT INTO timetable_templates (branch_id, name, structure, created_by)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id`,
      [branchId, name, JSON.stringify(structure), createdBy]
    );
    return { id: toNumber(rows[0].id) };
  } catch (err) {
    if (err.code === "23505") {
      throw new TimetableError("A template with that name already exists", 409);
    }
    throw err;
  }
}

/** Branch-scoped delete - a template from another branch simply 404s. */
export async function deleteTemplate(branchId, templateId) {
  const result = await query(
    `DELETE FROM timetable_templates WHERE id = $1 AND branch_id = $2`,
    [templateId, branchId]
  );
  if (result.rowCount === 0) throw new TimetableError("Template not found", 404);
  return true;
}

// =============================================================================
// THE ROSTER - every teacher of the branch, with their core subject
// =============================================================================

export async function listTeacherRoster(branchId) {
  const { rows } = await query(
    `SELECT p.id           AS "teacherId",
            p.full_name    AS "fullName",
            sj.subject_name AS "subjectName",
            sd.core_subject_id AS "coreSubjectId"
       FROM profiles p
       LEFT JOIN staff_details sd ON sd.profile_id = p.id
       LEFT JOIN subjects sj ON sj.id = sd.core_subject_id
      WHERE p.branch_id = $1
        AND p.role = 'teacher'
      ORDER BY p.full_name`,
    [branchId]
  );
  return rows.map((row) => ({
    teacherId: toNumber(row.teacherId),
    fullName: row.fullName,
    subjectName: row.subjectName ?? "No subject",
    coreSubjectId: row.coreSubjectId === null ? null : toNumber(row.coreSubjectId),
  }));
}

/** teacherId -> coreSubjectId for a set of teachers (server-side slot fill). */
export async function getCoreSubjectIds(teacherIds) {
  const { rows } = await query(
    `SELECT profile_id AS "teacherId", core_subject_id AS "coreSubjectId"
       FROM staff_details
      WHERE profile_id = ANY($1::bigint[])`,
    [teacherIds]
  );
  return new Map(
    rows.map((row) => [
      toNumber(row.teacherId),
      row.coreSubjectId === null ? null : toNumber(row.coreSubjectId),
    ])
  );
}

// =============================================================================
// PUBLISH - atomic archive-and-replace
// =============================================================================

/**
 * Publish a class timetable in ONE transaction:
 *   1. archive the class+year's currently published timetable (this frees the
 *      partial unique index uq_timetable_live)
 *   2. insert the new published row
 *   3. bulk-insert every slot in ONE multi-row INSERT
 * History is kept forever as 'archived' rows - never deleted.
 */
export async function publishTimetable({
  branchId,
  classId,
  academicYear,
  timeLabels,
  slots, // [{dayOfWeek, periodIndex, teacherId, subjectId}]
  publishedBy,
}) {
  return withTransaction(async (client) => {
    const archived = await client.query(
      `UPDATE timetables
          SET status = 'archived'
        WHERE class_id = $1 AND academic_year = $2 AND status = 'published'
        RETURNING id`,
      [classId, academicYear]
    );

    const inserted = await client.query(
      `INSERT INTO timetables
         (branch_id, class_id, academic_year, status, time_labels, published_by)
       VALUES ($1, $2, $3, 'published', $4::jsonb, $5)
       RETURNING id`,
      [branchId, classId, academicYear, JSON.stringify(timeLabels), publishedBy]
    );
    const timetableId = toNumber(inserted.rows[0].id);

    const days = slots.map((slot) => slot.dayOfWeek);
    const periods = slots.map((slot) => slot.periodIndex);
    const teachers = slots.map((slot) => slot.teacherId);
    const subjects = slots.map((slot) => slot.subjectId);

    await client.query(
      `INSERT INTO timetable_slots (timetable_id, day_of_week, period_index, teacher_id, subject_id)
       SELECT $1, s.day, s.period, s.teacher, s.subject
         FROM unnest($2::smallint[], $3::smallint[], $4::bigint[], $5::bigint[])
             AS s(day, period, teacher, subject)`,
      [timetableId, days, periods, teachers, subjects]
    );

    return {
      timetableId,
      slotCount: slots.length,
      replacedTimetableId: archived.rows[0] ? toNumber(archived.rows[0].id) : null,
    };
  });
}

/**
 * Cross-class teacher conflict check - the rule that stops one teacher being
 * in two classrooms at the same time. Compares the incoming grid against the
 * PUBLISHED slots of every OTHER class in this branch+year, on the indexed
 * teacher column. Runs BEFORE any publish write.
 */
export async function findTeacherConflicts({
  branchId,
  academicYear,
  excludeClassId,
  slots, // [{dayOfWeek, periodIndex, teacherId}]
}) {
  if (slots.length === 0) return [];

  const days = slots.map((slot) => slot.dayOfWeek);
  const periods = slots.map((slot) => slot.periodIndex);
  const teachers = slots.map((slot) => slot.teacherId);

  const { rows } = await query(
    `SELECT DISTINCT
            s.teacher_id   AS "teacherId",
            p.full_name    AS "teacherName",
            s.day_of_week  AS "dayOfWeek",
            s.period_index AS "periodIndex",
            c.class_number || ' ' || c.section AS "otherClassName"
       FROM timetable_slots s
       JOIN timetables t
         ON t.id = s.timetable_id
        AND t.status = 'published'
        AND t.branch_id = $1
        AND t.academic_year = $2
        AND t.class_id <> $3
       JOIN profiles p ON p.id = s.teacher_id
       JOIN classes  c ON c.id = t.class_id
       JOIN (
         SELECT unnest($4::bigint[]) AS teacher_id,
                unnest($5::smallint[]) AS day_of_week,
                unnest($6::smallint[]) AS period_index
       ) incoming
         ON incoming.teacher_id = s.teacher_id
        AND incoming.day_of_week = s.day_of_week
        AND incoming.period_index = s.period_index
      ORDER BY p.full_name, s.day_of_week, s.period_index`,
    [branchId, academicYear, excludeClassId, teachers, days, periods]
  );

  return rows.map((row) => ({
    teacherId: toNumber(row.teacherId),
    teacherName: row.teacherName,
    dayOfWeek: toNumber(row.dayOfWeek),
    periodIndex: toNumber(row.periodIndex),
    otherClassName: row.otherClassName,
  }));
}

/** The ownership wall for parents: does this parent have an active child in
 *  this class? The class route 403s without it. */
export async function parentHasChildInClass(parentProfileId, classId) {
  const { rows } = await query(
    `SELECT 1 FROM students
      WHERE class_id = $1 AND parent_profile_id = $2 AND is_active = true`,
    [classId, parentProfileId]
  );
  return rows.length > 0;
}

// =============================================================================
// READ VIEWS - teacher week + class grid
// =============================================================================

/**
 * A teacher's whole week across every class they appear in (published
 * timetables only). Each row carries that CLASS's time labels - two classes
 * can label the same period differently.
 */
export async function getTeacherWeek(teacherId) {
  const { rows } = await query(
    `SELECT s.day_of_week  AS "dayOfWeek",
            s.period_index AS "periodIndex",
            c.id           AS "classId",
            c.class_number || ' ' || c.section AS "className",
            sj.subject_name AS "subjectName",
            t.time_labels  AS "timeLabels"
       FROM timetable_slots s
       JOIN timetables t ON t.id = s.timetable_id AND t.status = 'published'
       JOIN classes  c  ON c.id = t.class_id
       JOIN subjects sj ON sj.id = s.subject_id
      WHERE s.teacher_id = $1
      ORDER BY s.day_of_week, s.period_index`,
    [teacherId]
  );
  return rows.map((row) => ({
    dayOfWeek: toNumber(row.dayOfWeek),
    periodIndex: toNumber(row.periodIndex),
    classId: toNumber(row.classId),
    className: row.className,
    subjectName: row.subjectName,
    timeLabels: row.timeLabels ?? [],
  }));
}

/**
 * The published timetable for one class: its time labels plus every slot with
 * teacher and subject names. Returns null when nothing is published - the
 * pages render the "No timetable published yet" empty state. Branch-scoped: a
 * class id from another branch finds nothing, never data.
 */
export async function getClassTimetable(classId, branchId) {
  const timetable = await query(
    `SELECT t.id, t.time_labels AS "timeLabels", t.academic_year AS "academicYear",
            t.published_at AS "publishedAt",
            c.class_number || ' ' || c.section AS "className"
       FROM timetables t
       JOIN classes c ON c.id = t.class_id
      WHERE t.class_id = $1 AND t.status = 'published' AND t.branch_id = $2`,
    [classId, branchId]
  );
  if (!timetable.rows[0]) return null;

  const timetableId = timetable.rows[0].id;
  const slots = await query(
    `SELECT s.day_of_week  AS "dayOfWeek",
            s.period_index AS "periodIndex",
            s.teacher_id   AS "teacherId",
            p.full_name    AS "teacherName",
            sj.subject_name AS "subjectName"
       FROM timetable_slots s
       JOIN profiles p  ON p.id = s.teacher_id
       JOIN subjects sj ON sj.id = s.subject_id
      WHERE s.timetable_id = $1
      ORDER BY s.day_of_week, s.period_index`,
    [timetableId]
  );

  return {
    timetableId: toNumber(timetableId),
    className: timetable.rows[0].className,
    academicYear: timetable.rows[0].academicYear,
    publishedAt: timetable.rows[0].publishedAt,
    timeLabels: timetable.rows[0].timeLabels ?? [],
    slots: slots.rows.map((row) => ({
      dayOfWeek: toNumber(row.dayOfWeek),
      periodIndex: toNumber(row.periodIndex),
      teacherId: toNumber(row.teacherId),
      teacherName: row.teacherName,
      subjectName: row.subjectName,
    })),
  };
}
