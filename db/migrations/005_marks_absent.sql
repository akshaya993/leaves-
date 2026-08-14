-- db/migrations/005_marks_absent.sql
-- Feature 07 (Exams & Marks). The ONLY DDL in this feature.
-- Run once:
--   psql -U school_app -d school -f db/migrations/005_marks_absent.sql
-- Safe to re-run: IF NOT EXISTS guards the statement.
--
-- WHY THIS FILE EXISTS
--   The owner ruled that an absent student and a genuine zero are different
--   things that must both be stored as score = 0 yet stay distinguishable:
--     - no marks row at all        -> "Not updated yet"
--     - row with is_absent = true  -> "Absent" (score 0, counts as 0 in
--                                     totals/percentage/GPA)
--     - row with is_absent = false -> the real score, which may be 0
--   The frozen v1.1 marks table (score only) cannot express the middle case,
--   so one boolean column is added. Nothing else changes: exams, exam_subjects
--   and the UNIQUE(exam_id, student_id, subject_id) upsert key are untouched,
--   and the 2400 seeded rows simply become "entered, not absent".
--
-- db/schema.sql stays frozen. `git diff db/schema.sql` must come back empty.

BEGIN;

ALTER TABLE marks
  ADD COLUMN IF NOT EXISTS is_absent BOOLEAN NOT NULL DEFAULT false;

COMMIT;
