// lib/repos/marksRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR EXAMS & MARKS LIVES IN THIS FILE.
//
// API routes do session + role + input validation and call these functions;
// pages may READ through here (server components only). All WRITES happen in
// app/api/marks/*.
//
// DB CONTRACT: exams, exam_subjects and marks already exist in db/schema.sql.
// db/migrations/005_marks_absent.sql added marks.is_absent (absent vs genuine
// zero). NO DDL IN THIS FILE.
//
// THE INVARIANTS (locked with the owner):
//   - percentages / GPA / pass-fail are DERIVED at read time from
//     marks JOIN exam_subjects - never stored
//   - saving marks is an UPSERT riding UNIQUE(exam_id, student_id, subject_id)
//   - every actual change writes ONE audit row per student (marks.save),
//     inside the SAME transaction as the upsert
//   - absent is a flag on the row; its stored 0 counts in totals and GPA
// -----------------------------------------------------------------------------

import { logAudit } from "@/lib/audit";
import { query, withTransaction } from "@/lib/db";
import { gpa10, percentage } from "@/lib/marksConstants";

/**
 * Shaped like AuthError/NotifyError/LeaveError so routes catch all of them in
 * one branch and answer with the right HTTP status.
 */
export class MarksError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "MarksError";
    this.status = status;
  }
}

// pg returns BIGINT and NUMERIC as strings - normalise once, here.
function toNumber(value) {
  return Number(value);
}

// =============================================================================
// TEACHER - context and sheets
// =============================================================================

/**
 * The classes this teacher teaches, with the ONE subject they teach in each.
 * (Verified against the seed: no teacher has two subjects in the same class,
 * so a class pick uniquely locks the subject.) Drives step 1 of the UI.
 */
export async function getTeacherClasses(teacherId) {
  const { rows } = await query(
    `SELECT c.id              AS "classId",
            c.class_number    AS "classNumber",
            c.section,
            sj.id             AS "subjectId",
            sj.subject_name   AS "subjectName",
            tca.is_class_teacher AS "isClassTeacher"
       FROM teacher_class_assignments tca
       JOIN classes  c  ON c.id  = tca.class_id
       JOIN subjects sj ON sj.id = tca.subject_id
      WHERE tca.teacher_id = $1
      ORDER BY c.class_number, c.section`,
    [teacherId]
  );
  return rows.map((row) => ({
    ...row,
    classId: toNumber(row.classId),
    subjectId: toNumber(row.subjectId),
  }));
}

/**
 * The exams that APPLY to one class - an exam exists for a class only when
 * exam_subjects rows link them, so a Class-10-only exam can never appear for
 * a Class 9 teacher. Newest first (identity id order).
 */
export async function getExamsForClass(branchId, classId) {
  const { rows } = await query(
    `SELECT DISTINCT e.id          AS "examId",
            e.exam_name            AS "examName",
            e.academic_year        AS "academicYear",
            e.is_main_exam         AS "isMainExam"
       FROM exams e
       JOIN exam_subjects es ON es.exam_id = e.id
      WHERE e.branch_id = $1
        AND es.class_id = $2
      ORDER BY e.id DESC`,
    [branchId, classId]
  );
  return rows.map((row) => ({ ...row, examId: toNumber(row.examId) }));
}

/**
 * The entry sheet for one exam + class + subject: every active student with
 * their existing mark (if any), plus the scheme (max/pass). The LEFT JOIN is
 * what makes "not entered yet" possible - missing rows stay NULL.
 */
export async function getMarksSheet(examId, classId, subjectId) {
  const scheme = await query(
    `SELECT max_marks AS "maxMarks", pass_marks AS "passMarks"
       FROM exam_subjects
      WHERE exam_id = $1 AND class_id = $2 AND subject_id = $3`,
    [examId, classId, subjectId]
  );
  if (!scheme.rows[0]) {
    throw new MarksError("This exam does not apply to that class and subject", 404);
  }

  const { rows } = await query(
    `SELECT s.id           AS "studentId",
            s.full_name    AS "fullName",
            s.roll_number  AS "rollNumber",
            m.score        AS "score",
            m.is_absent    AS "isAbsent"
       FROM students s
       LEFT JOIN marks m
         ON m.student_id = s.id
        AND m.exam_id = $1
        AND m.subject_id = $3
      WHERE s.class_id = $2
        AND s.is_active = true
      ORDER BY s.roll_number`,
    [examId, classId, subjectId]
  );

  return {
    maxMarks: toNumber(scheme.rows[0].maxMarks),
    passMarks: toNumber(scheme.rows[0].passMarks),
    students: rows.map((row) => ({
      studentId: toNumber(row.studentId),
      fullName: row.fullName,
      rollNumber: toNumber(row.rollNumber),
      score: row.score === null ? null : toNumber(row.score),
      isAbsent: row.isAbsent === null ? false : row.isAbsent,
      entered: row.score !== null,
    })),
  };
}

/**
 * READ-ONLY full class sheet (decision: teachers VIEW every subject of a
 * class they teach, but ENTER only their own). One row per student, subjects
 * nested as an array - built with one JSON aggregation, no per-student loops.
 */
export async function getClassSheet(examId, classId) {
  const { rows } = await query(
    `SELECT s.id          AS "studentId",
            s.full_name   AS "fullName",
            s.roll_number AS "rollNumber",
            (
              SELECT json_agg(subj ORDER BY subj."subjectName")
              FROM (
                SELECT sj.subject_name AS "subjectName",
                       es.max_marks    AS "maxMarks",
                       es.pass_marks   AS "passMarks",
                       m.score         AS "score",
                       m.is_absent     AS "isAbsent"
                  FROM exam_subjects es
                  JOIN subjects sj ON sj.id = es.subject_id
                  LEFT JOIN marks m
                    ON m.exam_id = es.exam_id
                   AND m.subject_id = es.subject_id
                   AND m.student_id = s.id
                 WHERE es.exam_id = $1
                   AND es.class_id = $2
              ) subj
            ) AS subjects
       FROM students s
      WHERE s.class_id = $2
        AND s.is_active = true
      ORDER BY s.roll_number`,
    [examId, classId]
  );
  return rows.map((row) => ({
    studentId: toNumber(row.studentId),
    fullName: row.fullName,
    rollNumber: toNumber(row.rollNumber),
    subjects: (row.subjects ?? []).map((subject) => ({
      subjectName: subject.subjectName,
      maxMarks: toNumber(subject.maxMarks),
      passMarks: toNumber(subject.passMarks),
      score: subject.score === null ? null : toNumber(subject.score),
      isAbsent: subject.isAbsent ?? false,
    })),
  }));
}

/** The assignment check behind the submit 403. Tiny, indexed, always fresh. */
export async function teacherTeachesSubject(teacherId, classId, subjectId) {
  const { rows } = await query(
    `SELECT 1 FROM teacher_class_assignments
      WHERE teacher_id = $1 AND class_id = $2 AND subject_id = $3`,
    [teacherId, classId, subjectId]
  );
  return rows.length > 0;
}

/**
 * The ONE subject this teacher teaches in this class, or null. This is the
 * subject lock: the browser never sends a subject id - the assignment table
 * decides, so a teacher physically cannot submit for another subject.
 * (Seed-verified: no teacher has two subjects in the same class.)
 */
export async function getTeacherSubjectInClass(teacherId, classId) {
  const { rows } = await query(
    `SELECT subject_id AS "subjectId"
       FROM teacher_class_assignments
      WHERE teacher_id = $1 AND class_id = $2
      LIMIT 1`,
    [teacherId, classId]
  );
  return rows[0] ? toNumber(rows[0].subjectId) : null;
}

/** Names for notification text: exam, class and subject in one round trip. */
export async function getMarksNotifyContext(examId, classId, subjectId) {
  const { rows } = await query(
    `SELECT (SELECT exam_name FROM exams WHERE id = $1) AS "examName",
            (SELECT class_number || ' ' || section FROM classes WHERE id = $2) AS "className",
            (SELECT subject_name FROM subjects WHERE id = $3) AS "subjectName"`,
    [examId, classId, subjectId]
  );
  return rows[0] ?? null;
}

/**
 * Save one subject's sheet for one exam + class. ONE transaction:
 *   1. lock the exam_subjects scheme row (serialises two teachers of the same
 *      subject - possible in future data - and pins max_marks for the check)
 *   2. read the CURRENT values of the students being saved (for the audit's
 *      previous -> new, and to skip unchanged rows entirely)
 *   3. one multi-row UPSERT (blank rows never reach us - the route filters)
 *   4. one audit row per CHANGED student, inside the same transaction
 * Returns { savedCount, changedCount }.
 */
export async function upsertMarks({
  branchId,
  examId,
  classId,
  subjectId,
  teacherId,
  rows,
}) {
  return withTransaction(async (client) => {
    const scheme = await client.query(
      `SELECT max_marks AS "maxMarks"
         FROM exam_subjects
        WHERE exam_id = $1 AND class_id = $2 AND subject_id = $3
        FOR UPDATE`,
      [examId, classId, subjectId]
    );
    if (!scheme.rows[0]) {
      throw new MarksError("This exam does not apply to that class and subject", 404);
    }
    const maxMarks = toNumber(scheme.rows[0].maxMarks);

    const studentIds = rows.map((row) => row.studentId);

    // Every student must really belong to this class - ids from the browser
    // are claims, not facts.
    const membership = await client.query(
      `SELECT id FROM students
        WHERE id = ANY($1::bigint[]) AND class_id = $2 AND is_active = true`,
      [studentIds, classId]
    );
    const validIds = new Set(membership.rows.map((row) => toNumber(row.id)));
    const validRows = rows.filter((row) => validIds.has(toNumber(row.studentId)));
    if (validRows.length === 0) {
      throw new MarksError("None of those students belong to this class", 400);
    }
    for (const row of validRows) {
      if (!row.isAbsent && (Number(row.score) < 0 || Number(row.score) > maxMarks)) {
        throw new MarksError(`Marks must be between 0 and ${maxMarks}`, 400);
      }
    }

    const existing = await client.query(
      `SELECT student_id AS "studentId", score, is_absent AS "isAbsent"
         FROM marks
        WHERE exam_id = $1 AND subject_id = $2 AND student_id = ANY($3::bigint[])`,
      [examId, subjectId, [...validIds]]
    );
    const before = new Map(
      existing.rows.map((row) => [
        toNumber(row.studentId),
        { score: toNumber(row.score), isAbsent: row.isAbsent },
      ])
    );

    // The UPSERT: UNIQUE(exam_id, student_id, subject_id) makes re-saving an
    // update by construction - one statement for the whole sheet.
    const ids = [];
    const scores = [];
    const absents = [];
    for (const row of validRows) {
      ids.push(row.studentId);
      scores.push(row.isAbsent ? 0 : Number(row.score));
      absents.push(Boolean(row.isAbsent));
    }
    await client.query(
      `INSERT INTO marks (exam_id, student_id, subject_id, score, is_absent)
       SELECT $1, student_id, $2, score, is_absent
         FROM unnest($3::bigint[], $4::numeric[], $5::boolean[])
             AS t(student_id, score, is_absent)
       ON CONFLICT (exam_id, student_id, subject_id)
       DO UPDATE SET score = EXCLUDED.score, is_absent = EXCLUDED.is_absent`,
      [examId, subjectId, ids, scores, absents]
    );

    // Per-student audit rows - only where the value actually changed.
    let changedCount = 0;
    for (const row of validRows) {
      const studentId = toNumber(row.studentId);
      const previous = before.get(studentId) ?? null;
      const next = row.isAbsent
        ? { score: 0, isAbsent: true }
        : { score: Number(row.score), isAbsent: false };
      const unchanged =
        previous !== null &&
        previous.score === next.score &&
        previous.isAbsent === next.isAbsent;
      if (unchanged) continue;

      changedCount += 1;
      await logAudit(
        {
          branchId,
          actorId: teacherId,
          action: "marks.save",
          entityType: "student",
          entityId: studentId,
          details: { examId, subjectId, previous, next },
        },
        client
      );
    }

    return { savedCount: validRows.length, changedCount };
  });
}

// =============================================================================
// PARENT - overview and per-exam scorecard
// =============================================================================

/** Ownership check: this student belongs to this parent? */
export async function parentOwnsStudent(parentProfileId, studentId) {
  const { rows } = await query(
    `SELECT 1 FROM students
      WHERE id = $1 AND parent_profile_id = $2 AND is_active = true`,
    [studentId, parentProfileId]
  );
  return rows.length > 0;
}

/** A parent's children (id, name, class) - drives the child selector. */
export async function listMyChildren(parentProfileId) {
  const { rows } = await query(
    `SELECT s.id          AS "studentId",
            s.full_name   AS "fullName",
            s.roll_number AS "rollNumber",
            c.class_number || ' ' || c.section AS "className",
            s.class_id    AS "classId"
       FROM students s
       JOIN classes c ON c.id = s.class_id
      WHERE s.parent_profile_id = $1
        AND s.is_active = true
      ORDER BY s.full_name`,
    [parentProfileId]
  );
  return rows.map((row) => ({
    ...row,
    studentId: toNumber(row.studentId),
    classId: toNumber(row.classId),
  }));
}

/**
 * One child's marks home: every exam that applies to their class, with the
 * subjects' current state (entered / absent / not entered) rolled up into a
 * per-exam percentage (over entered subjects only; absent contributes 0), and
 * the per-subject averages across exams for the bar chart.
 */
export async function getStudentOverview(studentId) {
  const student = await query(
    `SELECT s.id AS "studentId", s.full_name AS "fullName",
            s.roll_number AS "rollNumber", s.class_id AS "classId",
            c.class_number || ' ' || c.section AS "className"
       FROM students s JOIN classes c ON c.id = s.class_id
      WHERE s.id = $1 AND s.is_active = true`,
    [studentId]
  );
  if (!student.rows[0]) throw new MarksError("Student not found", 404);
  const stu = student.rows[0];

  const exams = await query(
    `SELECT e.id AS "examId", e.exam_name AS "examName", e.is_main_exam AS "isMainExam",
            subj.subject_id AS "subjectId", subj.subject_name AS "subjectName",
            subj.max_marks AS "maxMarks", subj.pass_marks AS "passMarks",
            m.score, m.is_absent AS "isAbsent"
       FROM exam_subjects es
       JOIN exams e ON e.id = es.exam_id
       JOIN (
         SELECT es2.exam_id, es2.subject_id, sj.subject_name, es2.max_marks, es2.pass_marks
           FROM exam_subjects es2 JOIN subjects sj ON sj.id = es2.subject_id
          WHERE es2.class_id = $2
       ) subj ON subj.exam_id = es.exam_id AND subj.subject_id = es.subject_id
       LEFT JOIN marks m
         ON m.exam_id = es.exam_id AND m.subject_id = subj.subject_id AND m.student_id = $1
      WHERE es.class_id = $2
      ORDER BY e.id DESC, subj.subject_name`,
    [studentId, stu.classId]
  );

  // Roll the flat rows into exams -> subjects, computing per-exam and overall
  // numbers over ENTERED rows only (absent rows are entered rows worth 0).
  const examMap = new Map();
  const subjectTotals = new Map();
  let overallScore = 0;
  let overallMax = 0;

  for (const row of exams.rows) {
    const examId = toNumber(row.examId);
    if (!examMap.has(examId)) {
      examMap.set(examId, {
        examId,
        examName: row.examName,
        isMainExam: row.isMainExam,
        subjects: [],
        enteredScore: 0,
        enteredMax: 0,
        enteredCount: 0,
      });
    }
    const exam = examMap.get(examId);
    const hasRow = row.score !== null;
    const score = hasRow ? toNumber(row.score) : null;
    const maxMarks = toNumber(row.maxMarks);

    exam.subjects.push({
      subjectId: toNumber(row.subjectId),
      subjectName: row.subjectName,
      score,
      isAbsent: hasRow ? row.isAbsent : false,
      maxMarks,
      passMarks: toNumber(row.passMarks),
      entered: hasRow,
    });
    if (hasRow) {
      exam.enteredScore += score;
      exam.enteredMax += maxMarks;
      exam.enteredCount += 1;
      overallScore += score;
      overallMax += maxMarks;

      const subjectId = toNumber(row.subjectId);
      const total = subjectTotals.get(subjectId) ?? {
        subjectName: row.subjectName,
        score: 0,
        max: 0,
      };
      total.score += score;
      total.max += maxMarks;
      subjectTotals.set(subjectId, total);
    }
  }

  const examList = [...examMap.values()].map((exam) => ({
    examId: exam.examId,
    examName: exam.examName,
    isMainExam: exam.isMainExam,
    subjectCount: exam.subjects.length,
    enteredCount: exam.enteredCount,
    percentage: exam.enteredCount > 0
      ? percentage(exam.enteredScore, exam.enteredMax)
      : null,
  }));

  const subjectAverages = [...subjectTotals.values()].map((subject) => ({
    subjectName: subject.subjectName,
    percentage: percentage(subject.score, subject.max),
  }));

  return {
    student: {
      studentId: toNumber(stu.studentId),
      fullName: stu.fullName,
      rollNumber: toNumber(stu.rollNumber),
      className: stu.className,
    },
    overallPercentage: overallMax > 0 ? percentage(overallScore, overallMax) : null,
    subjectAverages,
    exams: examList,
  };
}

/**
 * The per-exam scorecard: every subject with score/Absent/Not-updated, plus
 * totals, percentage and GPA (absent counts as 0; not-entered subjects are
 * excluded from the maths and shown as "Not updated yet").
 */
export async function getExamScorecard(studentId, examId) {
  const { rows } = await query(
    `SELECT sj.subject_name AS "subjectName",
            es.max_marks    AS "maxMarks",
            es.pass_marks   AS "passMarks",
            m.score,
            m.is_absent     AS "isAbsent"
       FROM exam_subjects es
       JOIN subjects sj ON sj.id = es.subject_id
       JOIN students s  ON s.class_id = es.class_id
       LEFT JOIN marks m
         ON m.exam_id = es.exam_id AND m.subject_id = es.subject_id
        AND m.student_id = s.id
      WHERE es.exam_id = $2
        AND s.id = $1
        AND s.is_active = true
      ORDER BY sj.subject_name`,
    [studentId, examId]
  );
  if (rows.length === 0) {
    throw new MarksError("That exam does not apply to this student's class", 404);
  }

  const exam = await query(
    `SELECT exam_name AS "examName", academic_year AS "academicYear",
            is_main_exam AS "isMainExam"
       FROM exams WHERE id = $1`,
    [examId]
  );

  const subjects = rows.map((row) => ({
    subjectName: row.subjectName,
    maxMarks: toNumber(row.maxMarks),
    passMarks: toNumber(row.passMarks),
    score: row.score === null ? null : toNumber(row.score),
    isAbsent: row.score === null ? false : row.isAbsent,
    entered: row.score !== null,
  }));

  const entered = subjects.filter((subject) => subject.entered);
  const totalScore = entered.reduce((sum, subject) => sum + subject.score, 0);
  const totalMax = entered.reduce((sum, subject) => sum + subject.maxMarks, 0);

  return {
    exam: exam.rows[0] ?? null,
    subjects,
    totalScore,
    totalMax,
    enteredCount: entered.length,
    percentage: entered.length > 0 ? percentage(totalScore, totalMax) : null,
    gpa: entered.length > 0
      ? gpa10(entered.map((subject) => ({ score: subject.score, maxMarks: subject.maxMarks })))
      : null,
  };
}

/** Student + exam bundle for the PDF report (ownership already checked). */
export async function getReportCardData(studentId, examId) {
  const overview = await query(
    `SELECT s.full_name AS "fullName", s.roll_number AS "rollNumber",
            c.class_number || ' ' || c.section AS "className",
            b.name AS "branchName", b.address AS "branchAddress"
       FROM students s
       JOIN classes c ON c.id = s.class_id
       JOIN branches b ON b.id = s.branch_id
      WHERE s.id = $1 AND s.is_active = true`,
    [studentId]
  );
  if (!overview.rows[0]) throw new MarksError("Student not found", 404);

  const scorecard = await getExamScorecard(studentId, examId);
  return { student: overview.rows[0], scorecard };
}

// =============================================================================
// ADMIN - analytics (all aggregation happens in SQL, never in JS loops)
// =============================================================================

/** Every exam in the branch, newest first - the filter dropdown source. */
export async function listExams(branchId) {
  const { rows } = await query(
    `SELECT e.id AS "examId", e.exam_name AS "examName",
            e.academic_year AS "academicYear", e.is_main_exam AS "isMainExam",
            (SELECT count(DISTINCT es.class_id) FROM exam_subjects es
              WHERE es.exam_id = e.id)::int AS "classCount",
            EXISTS(SELECT 1 FROM marks m WHERE m.exam_id = e.id) AS "hasMarks"
       FROM exams e
      WHERE e.branch_id = $1
      ORDER BY e.id DESC`,
    [branchId]
  );
  return rows.map((row) => ({ ...row, examId: toNumber(row.examId) }));
}

/**
 * School-level summary for one exam: overall percentage (entered rows only),
 * students covered, and per-class averages with strengths.
 */
export async function getSchoolAnalytics(branchId, examId) {
  const overall = await query(
    `SELECT COALESCE(sum(m.score), 0) AS "totalScore",
            COALESCE(sum(es.max_marks)
              FILTER (WHERE m.id IS NOT NULL), 0) AS "totalMax",
            count(DISTINCT m.student_id)::int AS "studentsWithMarks"
       FROM exam_subjects es
       JOIN classes c ON c.id = es.class_id AND c.branch_id = $1
       LEFT JOIN marks m ON m.exam_id = es.exam_id AND m.subject_id = es.subject_id
      WHERE es.exam_id = $2`,
    [branchId, examId]
  );

  const perClass = await query(
    `SELECT c.id AS "classId",
            c.class_number || ' ' || c.section AS "className",
            count(DISTINCT s.id)::int AS "strength",
            COALESCE(sum(m.score), 0) AS "totalScore",
            COALESCE(sum(es.max_marks) FILTER (WHERE m.id IS NOT NULL), 0) AS "totalMax",
            count(DISTINCT m.student_id)::int AS "studentsWithMarks"
       FROM exam_subjects es
       JOIN classes c ON c.id = es.class_id
       JOIN students s ON s.class_id = c.id AND s.is_active = true
       LEFT JOIN marks m
         ON m.exam_id = es.exam_id AND m.subject_id = es.subject_id
        AND m.student_id = s.id
      WHERE es.exam_id = $2 AND c.branch_id = $1
      GROUP BY c.id, c.class_number, c.section
      ORDER BY c.class_number DESC, c.section`,
    [branchId, examId]
  );

  const row = overall.rows[0];
  return {
    overallPercentage:
      toNumber(row.totalMax) > 0 ? percentage(row.totalScore, row.totalMax) : null,
    studentsWithMarks: row.studentsWithMarks,
    classes: perClass.rows.map((classRow) => ({
      classId: toNumber(classRow.classId),
      className: classRow.className,
      strength: classRow.strength,
      studentsWithMarks: classRow.studentsWithMarks,
      percentage:
        toNumber(classRow.totalMax) > 0
          ? percentage(classRow.totalScore, classRow.totalMax)
          : null,
    })),
  };
}

/**
 * The students of one class for one exam: totals, percentage, pass/fail.
 * Fail = scored below pass_marks in EVEN ONE entered subject (absent's stored
 * 0 fails any positive pass mark - the locked rule).
 */
export async function getClassStudents(classId, examId) {
  const { rows } = await query(
    `SELECT s.id AS "studentId", s.full_name AS "fullName",
            s.roll_number AS "rollNumber",
            COALESCE(sum(m.score), 0) AS "totalScore",
            COALESCE(sum(es.max_marks) FILTER (WHERE m.id IS NOT NULL), 0) AS "totalMax",
            count(m.id)::int AS "enteredCount",
            bool_or(m.id IS NOT NULL AND m.score < es.pass_marks) AS "hasFailure",
            count(es.id)::int AS "subjectCount"
       FROM students s
       JOIN exam_subjects es ON es.class_id = s.class_id AND es.exam_id = $2
       LEFT JOIN marks m
         ON m.exam_id = es.exam_id AND m.subject_id = es.subject_id
        AND m.student_id = s.id
      WHERE s.class_id = $1 AND s.is_active = true
      GROUP BY s.id, s.full_name, s.roll_number
      ORDER BY s.roll_number`,
    [classId, examId]
  );

  return rows.map((row) => {
    const failed = row.hasFailure === true;
    const totalMax = toNumber(row.totalMax);
    return {
      studentId: toNumber(row.studentId),
      fullName: row.fullName,
      rollNumber: toNumber(row.rollNumber),
      totalScore: toNumber(row.totalScore),
      totalMax,
      enteredCount: row.enteredCount,
      subjectCount: row.subjectCount,
      percentage: row.enteredCount > 0 ? percentage(row.totalScore, totalMax) : null,
      // A student with NOTHING entered yet is neither passed nor failed.
      status: row.enteredCount === 0 ? "not_entered" : failed ? "failed" : "passed",
    };
  });
}

/**
 * Failure lists for the whole branch, one query per level, descending by
 * class. Failed = below pass_marks in at least one entered subject. The
 * per-student detail (which subjects failed) rides a JSON aggregation.
 */
export async function getFailureLists(branchId, examId) {
  // NOTE: no direct exam_subjects join at the class level - it would fan the
  // outer query out to one row per subject and json_agg would then list every
  // failed student six times. The EXISTS semi-join restricts classes to the
  // exam's coverage WITHOUT multiplying rows.
  const { rows } = await query(
    `SELECT c.id AS "classId",
            c.class_number || ' ' || c.section AS "className",
            count(s.id)::int AS "strength",
            count(failed.failed_subjects)::int AS "failedCount",
            json_agg(
              json_build_object(
                'studentId', s.id,
                'fullName', s.full_name,
                'rollNumber', s.roll_number,
                'failedSubjects', failed.failed_subjects
              ) ORDER BY s.roll_number
            ) FILTER (WHERE failed.failed_subjects IS NOT NULL) AS "failedStudents"
       FROM classes c
       JOIN students s ON s.class_id = c.id AND s.is_active = true
       LEFT JOIN LATERAL (
         SELECT json_agg(sj.subject_name ORDER BY sj.subject_name) AS failed_subjects
           FROM exam_subjects es2
           JOIN marks m
             ON m.exam_id = es2.exam_id AND m.subject_id = es2.subject_id
            AND m.student_id = s.id AND m.score < es2.pass_marks
           JOIN subjects sj ON sj.id = es2.subject_id
          WHERE es2.exam_id = $2 AND es2.class_id = s.class_id
       ) failed ON true
      WHERE c.branch_id = $1
        AND EXISTS (
          SELECT 1 FROM exam_subjects es
           WHERE es.class_id = c.id AND es.exam_id = $2
        )
      GROUP BY c.id, c.class_number, c.section
      ORDER BY c.class_number DESC, c.section`,
    [branchId, examId]
  );

  return rows.map((row) => ({
    classId: toNumber(row.classId),
    className: row.className,
    strength: row.strength,
    failedCount: row.failedCount,
    failurePercentage:
      row.strength > 0 ? percentage(row.failedCount, row.strength) : 0,
    failedStudents: row.failedStudents ?? [],
  }));
}

/** Average percentage per subject for one class in one exam - the bar chart. */
export async function getSubjectAnalysis(classId, examId) {
  const { rows } = await query(
    `SELECT sj.subject_name AS "subjectName",
            count(m.id)::int AS "enteredCount",
            COALESCE(sum(m.score), 0) AS "totalScore",
            es.max_marks AS "maxMarks"
       FROM exam_subjects es
       JOIN subjects sj ON sj.id = es.subject_id
       JOIN students s ON s.class_id = es.class_id AND s.is_active = true
       LEFT JOIN marks m
         ON m.exam_id = es.exam_id AND m.subject_id = es.subject_id
        AND m.student_id = s.id
      WHERE es.class_id = $1 AND es.exam_id = $2
      GROUP BY sj.subject_name, es.max_marks
      ORDER BY sj.subject_name`,
    [classId, examId]
  );

  return rows.map((row) => {
    const enteredCount = row.enteredCount;
    const maxMarks = toNumber(row.maxMarks);
    return {
      subjectName: row.subjectName,
      enteredCount,
      // Average over the marks actually entered: sum of scores divided by
      // (max marks x number of entered rows). A subject nobody has entered
      // yet reports null instead of a misleading 0.
      percentage:
        enteredCount > 0 && maxMarks > 0
          ? percentage(row.totalScore, maxMarks * enteredCount)
          : null,
    };
  });
}

// =============================================================================
// ADMIN - exam management (create + edit; exams are NEVER deleted)
// =============================================================================

/**
 * Create an exam and its marking scheme in one transaction: one exams row
 * plus one exam_subjects row per (selected class x every branch subject),
 * with the uniform max/pass the admin entered.
 */
export async function createExam({
  branchId,
  examName,
  academicYear,
  isMainExam,
  classIds,
  maxMarks,
  passMarks,
}) {
  return withTransaction(async (client) => {
    // Only classes of THIS branch may be attached - ids from the browser are
    // claims until the database agrees.
    const classes = await client.query(
      `SELECT id FROM classes WHERE branch_id = $1 AND id = ANY($2::bigint[])`,
      [branchId, classIds]
    );
    const validClassIds = classes.rows.map((row) => toNumber(row.id));
    if (validClassIds.length === 0) {
      throw new MarksError("None of those classes belong to this branch", 400);
    }

    const subjects = await client.query(
      `SELECT id FROM subjects WHERE branch_id = $1`,
      [branchId]
    );
    if (subjects.rows.length === 0) {
      throw new MarksError("This branch has no subjects configured", 400);
    }

    const inserted = await client.query(
      `INSERT INTO exams (branch_id, exam_name, academic_year, is_main_exam)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [branchId, examName, academicYear, isMainExam]
    );
    const examId = toNumber(inserted.rows[0].id);

    await client.query(
      `INSERT INTO exam_subjects (exam_id, class_id, subject_id, max_marks, pass_marks)
       SELECT $1, c.class_id, s.subject_id, $2, $3
         FROM unnest($4::bigint[]) AS c(class_id)
         CROSS JOIN unnest($5::bigint[]) AS s(subject_id)`,
      [examId, maxMarks, passMarks, validClassIds, subjects.rows.map((row) => toNumber(row.id))]
    );

    return { examId, classCount: validClassIds.length, subjectCount: subjects.rows.length };
  });
}

/**
 * One exam with its scheme and applicability for the edit form, plus whether
 * marks already exist (drives which edits the safety rules allow).
 */
export async function getExamDetail(branchId, examId) {
  const exam = await query(
    `SELECT id AS "examId", exam_name AS "examName",
            academic_year AS "academicYear", is_main_exam AS "isMainExam"
       FROM exams WHERE id = $1 AND branch_id = $2`,
    [examId, branchId]
  );
  if (!exam.rows[0]) throw new MarksError("Exam not found", 404);

  const scheme = await query(
    `SELECT es.class_id AS "classId",
            c.class_number || ' ' || c.section AS "className",
            es.max_marks AS "maxMarks", es.pass_marks AS "passMarks",
            EXISTS(
              SELECT 1 FROM marks m
               WHERE m.exam_id = es.exam_id
                 AND m.subject_id = es.subject_id
                 AND m.student_id IN (SELECT id FROM students WHERE class_id = es.class_id)
            ) AS "classHasMarks",
            (SELECT COALESCE(max(m2.score), 0) FROM marks m2
              WHERE m2.exam_id = es.exam_id AND m2.subject_id = es.subject_id
                AND m2.student_id IN (SELECT id FROM students WHERE class_id = es.class_id)
            ) AS "highestScore"
       FROM exam_subjects es
       JOIN classes c ON c.id = es.class_id
      WHERE es.exam_id = $1
      ORDER BY c.class_number, c.section`,
    [examId]
  );

  return {
    ...exam.rows[0],
    examId: toNumber(exam.rows[0].examId),
    classes: scheme.rows.map((row) => ({
      classId: toNumber(row.classId),
      className: row.className,
      maxMarks: toNumber(row.maxMarks),
      passMarks: toNumber(row.passMarks),
      classHasMarks: row.classHasMarks,
      highestScore: toNumber(row.highestScore),
    })),
  };
}

/**
 * Edit an exam under the locked safety rules:
 *   - name / is_main_exam: always editable
 *   - pass_marks: always editable (pass/fail is derived, so it re-derives)
 *   - max_marks: can never go below the highest score already entered
 *   - classes: can be ADDED anytime; a class with marks can never be removed;
 *     removing a class with NO marks is allowed
 * All inside one transaction; a rejected rule rolls everything back.
 */
export async function updateExam({
  branchId,
  examId,
  examName,
  isMainExam,
  maxMarks,
  passMarks,
  addClassIds = [],
  removeClassIds = [],
}) {
  return withTransaction(async (client) => {
    const exam = await client.query(
      `SELECT id FROM exams WHERE id = $1 AND branch_id = $2 FOR UPDATE`,
      [examId, branchId]
    );
    if (!exam.rows[0]) throw new MarksError("Exam not found", 404);

    if (examName !== undefined) {
      if (!examName || !String(examName).trim()) {
        throw new MarksError("Exam name is required", 400);
      }
      await client.query(
        `UPDATE exams SET exam_name = $2, is_main_exam = $3 WHERE id = $1`,
        [examId, String(examName).trim(), Boolean(isMainExam)]
      );
    }

    if (maxMarks !== undefined || passMarks !== undefined) {
      const scheme = await client.query(
        `SELECT DISTINCT max_marks AS "maxMarks", pass_marks AS "passMarks"
           FROM exam_subjects WHERE exam_id = $1`,
        [examId]
      );
      const currentMax = toNumber(scheme.rows[0]?.maxMarks ?? 0);
      const nextMax = maxMarks === undefined ? currentMax : Number(maxMarks);

      if (maxMarks !== undefined) {
        const highest = await client.query(
          `SELECT COALESCE(max(m.score), 0) AS "highest"
             FROM marks m
             JOIN exam_subjects es
               ON es.exam_id = m.exam_id AND es.subject_id = m.subject_id
            WHERE m.exam_id = $1`,
          [examId]
        );
        const highestScore = toNumber(highest.rows[0].highest);
        if (Number(maxMarks) < highestScore) {
          throw new MarksError(
            `Max marks cannot go below ${highestScore} - a student already has that score`,
            400
          );
        }
      }

      const nextPass =
        passMarks === undefined
          ? toNumber(scheme.rows[0]?.passMarks ?? 0)
          : Number(passMarks);
      if (nextPass > nextMax) {
        throw new MarksError("Pass marks cannot exceed max marks", 400);
      }
      if (Number(nextMax) <= 0) {
        throw new MarksError("Max marks must be greater than 0", 400);
      }

      await client.query(
        `UPDATE exam_subjects SET max_marks = $2, pass_marks = $3 WHERE exam_id = $1`,
        [examId, nextMax, nextPass]
      );
    }

    // Removals: a class with marks entered can never be detached.
    if (removeClassIds.length > 0) {
      const blocked = await client.query(
        `SELECT DISTINCT es.class_id AS "classId"
           FROM exam_subjects es
          WHERE es.exam_id = $1 AND es.class_id = ANY($2::bigint[])
            AND EXISTS (
              SELECT 1 FROM marks m
                JOIN students s ON s.id = m.student_id AND s.class_id = es.class_id
               WHERE m.exam_id = es.exam_id AND m.subject_id = es.subject_id
            )`,
        [examId, removeClassIds]
      );
      if (blocked.rows.length > 0) {
        throw new MarksError(
          "Cannot remove a class that already has marks entered",
          400
        );
      }
      await client.query(
        `DELETE FROM exam_subjects WHERE exam_id = $1 AND class_id = ANY($2::bigint[])`,
        [examId, removeClassIds]
      );
    }

    // Additions: attach new classes with the exam's CURRENT scheme.
    if (addClassIds.length > 0) {
      const valid = await client.query(
        `SELECT id FROM classes WHERE branch_id = $1 AND id = ANY($2::bigint[])`,
        [branchId, addClassIds]
      );
      const validIds = valid.rows.map((row) => toNumber(row.id));
      if (validIds.length > 0) {
        const scheme = await client.query(
          `SELECT DISTINCT max_marks AS "maxMarks", pass_marks AS "passMarks"
             FROM exam_subjects WHERE exam_id = $1`,
          [examId]
        );
        if (scheme.rows.length === 0) {
          throw new MarksError("The exam has no classes left to copy the scheme from", 400);
        }
        const subjects = await client.query(
          `SELECT id FROM subjects WHERE branch_id = $1`,
          [branchId]
        );
        await client.query(
          `INSERT INTO exam_subjects (exam_id, class_id, subject_id, max_marks, pass_marks)
           SELECT $1, c.class_id, s.subject_id, $2, $3
             FROM unnest($4::bigint[]) AS c(class_id)
             CROSS JOIN unnest($5::bigint[]) AS s(subject_id)
           ON CONFLICT (exam_id, class_id, subject_id) DO NOTHING`,
          [
            examId,
            scheme.rows[0].maxMarks,
            scheme.rows[0].passMarks,
            validIds,
            subjects.rows.map((row) => toNumber(row.id)),
          ]
        );
      }
    }

    return { examId: toNumber(examId) };
  });
}
