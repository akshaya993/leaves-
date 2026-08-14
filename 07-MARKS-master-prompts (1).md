# ⚠️ DB CONTRACT (SCHEMA v1.1 FINAL) — READ BEFORE ANY PROMPT BELOW

The database schema is FINALIZED in `00-FINAL-DB-SCHEMA.md` (Part A =
`db/schema.sql`) and already exists before this feature is built. Rules for the
AI coding tool — repeat them in every generated file's header comment:

1. NEVER run CREATE TABLE / ALTER TABLE / DROP in this feature.
2. NEVER invent tables or columns. Use ONLY the exact names below.
3. If a column you need seems missing, STOP and report it — do not add it.
4. If any SQL inside the prompts below differs from this contract, THE
   CONTRACT WINS (some prompts predate schema v1.1).
5. All indexes already exist in db/schema.sql — do not create or drop indexes.

## Database connection (identical in every feature)

`.env.local`: `DATABASE_URL=postgres://school_app:<password>@localhost:5432/school`

All queries go through the existing `lib/db.js` (pg Pool, max 15) — import
`query(text, params)` and `withTransaction(fn)`. No ORM, no `new Pool` anywhere
else, parameterized queries only ($1, $2).

## Tables this feature OWNS (reads + writes)

```sql
CREATE TABLE exams (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  exam_name TEXT NOT NULL,
  academic_year TEXT NOT NULL,              -- format '2026-27'
  is_main_exam BOOLEAN NOT NULL DEFAULT false
);

-- Per-class, per-subject marking scheme. Without this, percentages,
-- GPA and failure lists are mathematically impossible.
CREATE TABLE exam_subjects (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id),
  class_id BIGINT NOT NULL REFERENCES classes(id),
  subject_id BIGINT NOT NULL REFERENCES subjects(id),
  max_marks NUMERIC(6,2) NOT NULL,
  pass_marks NUMERIC(6,2) NOT NULL,
  UNIQUE (exam_id, class_id, subject_id)
);

CREATE TABLE marks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id),
  student_id BIGINT NOT NULL REFERENCES students(id),
  subject_id BIGINT NOT NULL REFERENCES subjects(id),
  score NUMERIC(6,2) NOT NULL DEFAULT 0,
  UNIQUE (exam_id, student_id, subject_id)  -- duplicate entry is IMPOSSIBLE;
);                                          -- saving twice = UPSERT, not insert
```

Invariants: percentages/averages/GPA are DERIVED at read time from marks JOIN
exam_subjects — never stored. Bulk save = single multi-row UPSERT
(INSERT ... ON CONFLICT (exam_id, student_id, subject_id) DO UPDATE). Mark
overrides are audited via `lib/audit.js` ('marks.override') in the same
transaction (see file 14, Prompt 6).

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `students(id, branch_id, class_id, parent_profile_id, full_name, roll_number, ..., is_active, ...)`
- `classes(id, branch_id, class_number, section)`
- `subjects(id, branch_id, subject_name)`
- `teacher_class_assignments(id, teacher_id, class_id, subject_id, is_class_teacher)`
- `profiles(id, branch_id, role, full_name, ...)`

---

# FEATURE 07 — EXAMS & MARKS (Master Prompt File)

**How to use:** Copy ONE prompt at a time, in order (0 → 6). Same stack: Next.js + PostgreSQL + raw `pg`. Reuses `lib/db.js`, `lib/auth.js`, `pdfkit` (from Feature 03), and `teacher_class_assignments` (Feature 01).

**Files this feature will create:**

```
school-app/
├── db/schema.sql                             (Prompt 0 — adds exam tables)
├── lib/repos/marksRepo.js                    (Prompts 2, 4, 6)
├── components/marks/MarksEntryTable.js       (Prompt 1)
├── components/marks/PerformanceCards.js      (Prompt 3)
├── app/marks/teacher/page.js                 (Prompt 1)
├── app/marks/parent/page.js                  (Prompt 3)
├── app/marks/parent/exam/[examId]/page.js    (Prompt 3)
├── app/marks/admin/page.js                   (Prompt 5)
├── app/marks/admin/class/[classId]/page.js   (Prompt 5)
└── app/api/marks/
    ├── context/route.js                      (Prompt 2)
    ├── submit/route.js                       (Prompt 2)
    ├── parent-summary/route.js               (Prompt 4)
    ├── report-pdf/route.js                   (Prompt 4)
    └── admin-analytics/route.js              (Prompt 6)
```

---

## PROMPT 0 — Exams & Marks Schema

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js + PostgreSQL school app (`lib/db.js`, `lib/auth.js`, `db/schema.sql` exist — including `subjects` and `teacher_class_assignments`). Append to `db/schema.sql`:
>
> - `exams(id, branch_id → branches, exam_name VARCHAR(100), academic_year VARCHAR(9), exam_date DATE, is_main_exam BOOLEAN DEFAULT true, created_at)`
> - `exam_subjects(id, exam_id → exams, class_id → classes, subject_id → subjects, max_marks NUMERIC(6,2) NOT NULL, pass_marks NUMERIC(6,2) NOT NULL, UNIQUE(exam_id, class_id, subject_id))` — **without max_marks no percentage can ever be computed, and without pass_marks no failure list can exist.**
> - `marks(id, exam_id → exams, student_id → students, subject_id → subjects, score_achieved NUMERIC(6,2), entered_by → profiles, updated_at, UNIQUE(exam_id, student_id, subject_id))` — the UNIQUE constraint makes re-submission an UPSERT (update flow), never duplicates.
>
> Indexes on all FKs plus `marks(exam_id, subject_id)`.
>
> *Confirmation: Percentages, GPA, and failure lists are all derivable on the fly from three compact tables — nothing precomputed or stored twice.*

---

## PROMPT 1 — Teacher Marks Entry UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. Build ONLY the UI (mock data). Teacher lands here from the "Marks" widget on the teacher dashboard; include a back button on every screen.
>
> **Create `app/marks/teacher/page.js`** as a 3-step flow:
> 1. **Step 1 — Class list:** the teacher's assigned classes, sections shown as children under each class.
> 2. **Step 2 — Exam list:** exams for that class, most recent first.
> 3. **Step 3 — Marks entry:** render `components/marks/MarksEntryTable.js` (create it): students sorted by roll number (Name, Roll No) with a numeric "Marks Obtained" input per row. The teacher's subject is auto-locked from their profile — no subject picker. Show "out of [max marks]" next to the header. If marks already exist, prefill saved values (update mode); otherwise default 0.
> 4. **Anti-data-loss:** auto-save every keystroke to `localStorage` keyed by class+exam; show a tiny "Saved temporarily ✓" tick beside a row the moment a value is typed. On reload, repopulate from localStorage. On successful submit, clear that localStorage key.
> 5. Validation per input: 0 ≤ marks ≤ max_marks; out-of-range turns the input red and blocks submit.
> 6. Sticky "Submit Marks" / "Update Marks" button with a confirmation pop-up.
>
> *Confirmation: Teachers can't lose a half-entered sheet, can't exceed max marks, and can't touch another subject.*

---

## PROMPT 2 — Teacher Marks Backend

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** teacher marks UI, exam tables.
>
> 1. **Create `lib/repos/marksRepo.js`:** `getTeacherContext(teacherId)` (assigned classes + subject), `getExamsForClass(classId)`, `getMarksSheet(examId, classId, subjectId)` (students + existing marks + max_marks), `upsertMarks(examId, subjectId, teacherId, rows)` — ONE multi-row `INSERT … ON CONFLICT (exam_id, student_id, subject_id) DO UPDATE SET score_achieved = EXCLUDED.score_achieved, entered_by = EXCLUDED.entered_by, updated_at = now()`.
> 2. **Create `app/api/marks/context/route.js`** — GET, teacher: classes, exams (`?classId=`), and the marks sheet (`?examId=&classId=`).
> 3. **Create `app/api/marks/submit/route.js`** — POST `{examId, classId, rows:[{studentId, score}]}`. **Security middleware:** verify via `teacher_class_assignments` that this teacher teaches this subject for this class — otherwise 403 (a teacher must never edit another teacher's subject). Server-side validate every score against `exam_subjects.max_marks`.
>
> *Confirmation: One UPSERT statement handles both first entry and updates; authorization is enforced against the assignment table, not the client.*

---

## PROMPT 3 — Parent Marks UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. **Exists:** teacher marks flow. Build ONLY the UI (mock data). Uses the global Child Switcher context (multi-child parents).
>
> 1. **Create `components/marks/PerformanceCards.js`:** stat cards + a simple bar chart (lightweight, e.g. recharts) — reused by parent and admin pages.
> 2. **Create `app/marks/parent/page.js`:**
>    - Top: "Overall Percentage" card (all subjects, all conducted exams).
>    - "Subject-wise Performance" bar chart — average per subject across conducted exams (1 exam = that exam; 2 = average of both, and so on).
>    - "Exams" widget: list of all defined exams for the child's class — conducted exams show their percentage; not-yet-conducted show "0/0 — Not conducted".
> 3. **Create `app/marks/parent/exam/[examId]/page.js`** (opens when an exam is tapped):
>    - Scorecard table: Subject | Marks Obtained | Max Marks, then Total, Percentage, and GPA (10-point scale).
>    - A "Download Report" button that downloads the PDF report card to the device — after download the phone's native open/share sheet handles "open with PDF/Drive" and "share to WhatsApp" (use a normal file download + the Web Share API where available).
>
> *Confirmation: Parents see live stats that update automatically as each exam's marks are entered, and can download/share the report card.*

---

## PROMPT 4 — Parent Marks Backend + PDF Report Card

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** `lib/repos/marksRepo.js`, parent marks UI, `pdfkit` (from the Feedback feature).
>
> 1. **Add to `lib/repos/marksRepo.js`:**
>    - `getStudentOverview(studentId)` — ONE query set returning: overall percentage (SUM(score)/SUM(max_marks) across conducted exams), per-subject averages, and the exam list with per-exam percentage or null when not conducted.
>    - `getExamScorecard(studentId, examId)` — subjects, scores, max marks, totals, percentage, GPA.
> 2. **Create `app/api/marks/parent-summary/route.js`** — GET `?studentId=[&examId=]`, parent only, **verify `students.parent_id` = caller, else 403**.
> 3. **Create `app/api/marks/report-pdf/route.js`** — GET `?studentId=&examId=`, parent only (same ownership check): generate the report card PDF with `pdfkit` — school name + logo placeholder, student name/class/roll, subject-wise marks table, total, percentage, GPA, exam name + date — streamed as a download.
>
> *Confirmation: All statistics are computed on the fly from the `marks` table — they update automatically the moment a teacher submits marks; no cached numbers to go stale.*

---

## PROMPT 5 — Admin Marks Analytics UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. **Exists:** `components/marks/PerformanceCards.js`. Build ONLY the UI (mock data). Strictly analytics — no individual marks editing here.
>
> 1. **Create `app/marks/admin/page.js`:**
>    - Filter header: "Select Exam" (all exams incl. minor ones) and "Select Class".
>    - Summary cards: "Overall School Percentage" (with student count on the widget), "Class Average %", "Section-wise Average %".
>    - **Failures list tab:** every class, descending (10th → 1st): number of failed students + failure percentage (failed ÷ class strength). Zero failures shows "0 (0%)". A student counts as failed if they scored below pass_marks in even ONE subject. Clicking a class shows its failed students and which subjects they failed.
>    - **Subject-wise analysis tab:** pick class + section → bar chart of average percentage per subject.
>    - A small "Ask AI" placeholder input box (disabled, tooltip: "Coming soon") — UI only for now.
> 2. **Create `app/marks/admin/class/[classId]/page.js]`:** student list for the chosen class + exam with each student's percentage and a Passed/Failed chip, plus a filter toggle: All | Passed | Failed.
>
> *Confirmation: Admin gets institutional health metrics — school → class → section → subject → failed student — without ever editing marks.*

---

## PROMPT 6 — Admin Marks Analytics Backend

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** `lib/repos/marksRepo.js`, admin marks UI.
>
> **Add to `lib/repos/marksRepo.js`** (all single grouped SQL queries — no per-student loops in JS):
> 1. `getSchoolAnalytics(branchId, examId)` — overall %, per-class %, per-section %, with student counts.
> 2. `getClassStudents(classId, examId, filter)` — per-student totals + percentage + pass/fail (fail = EXISTS a mark below its subject's pass_marks), filterable All/Passed/Failed.
> 3. `getFailureLists(branchId, examId)` — per class: failed count + failure percentage, descending by class; and per class the failed students with their failed subjects (use a lateral join or JSON aggregation — still one query).
> 4. `getSubjectAnalysis(classId, examId)` — average percentage per subject for the class/section.
>
> **Create `app/api/marks/admin-analytics/route.js`** — GET with `view=summary|class|failures|subjects` + params. Admin only, branch scoped.
>
> *Confirmation: Four grouped queries power the entire analytics dashboard — fast even with thousands of students because everything aggregates in the database, not in JavaScript.*

---

## NOTES — decisions & corrections

1. **Critical addition: `exam_subjects` with `max_marks` + `pass_marks`.** Your original schema stored only `score_achieved` — percentages, GPA, and failure lists were mathematically impossible without knowing the maximum and pass thresholds.
2. **Update flow = UPSERT** via the UNIQUE constraint — one code path for "enter new" and "update existing", exactly matching your "same procedure, prefilled values" requirement.
3. **Teacher subject lock kept** (from your master file) — the teacher's subject comes from `teacher_class_assignments`, enforced server-side with 403s.
4. **localStorage auto-save kept** — your anti-data-loss idea is excellent for long entry sessions.
5. **"AI widget" parked as a placeholder** — wire it to `lib/ai.js` (Feature 03) later; don't block the marks launch on it.
6. **Exams must be created by admin** — your files never said who creates exams/max marks. I assumed an admin "Create Exam" step; tell me if teachers should do it and I'll add a small prompt for that screen.
