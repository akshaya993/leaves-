# Feature 07 — Exams & Marks — Deep Dive (file-by-file, flow-by-flow)

> **⚠️ AMENDMENT (2026-08-14):** the teacher subject lock described below was
> REVOKED by the owner during Feature 10 planning. Current behaviour: any
> teacher can enter marks for any class; the flow is class → exam → **subject
> picker** → grid; the submit route takes `subjectId` (validated against the
> exam's scheme, never against an assignment table). The audit trail (every
> change, per student, previous → new) is the control. Passages about the old
> lock below are kept for the record.

The LONG reference, same shape as the leaves deep dive. One section per file:
what it does in plain English, whether it serves **UI**, **logic** or
**data**, exactly what it imports and why, exactly which files import it
back, and its edge cases. Read `07-0-decisions.md` for WHY; this file is WHAT
exists and HOW it connects.

---

# PART A — THE BIG PICTURE

## A1. The five layers

```
BROWSER
   app/marks/*/page.js .............. screens, server-rendered, no SQL
   components/marks/*.js ............ entry grid, exam form, cards, CSS chart
        |  fetch("/api/marks/...")          (client components only)
        v
API ROUTES (the only write doors)
   app/api/marks/*/route.js ......... session -> role -> validate -> repo
        |
        v
LOGIC (shared brain)
   lib/marksConstants.js ............ scoring/GPA/percentage rules (no imports)
   lib/repos/marksRepo.js ........... every SQL statement
   lib/audit.js (feature 13) ........ the per-student change trail
   lib/notify.js (feature 09) ....... bell + phone push to parents
        |
        v
DATA (PostgreSQL)
   exams ............................ one row per exam (never deleted)
   exam_subjects .................... the marking scheme + which classes an
                                      exam applies to (the scoping mechanism)
   marks ............................ one row per student per subject per exam
                                      (+ is_absent flag from migration 005)
   audit_logs ....................... every change, previous -> new
```

## A2. The golden rules (one glance)

1. No row → "Not updated yet" · `is_absent=true` → "Absent" (counts as 0) ·
   `is_absent=false` → the real score (0 is genuine).
2. Teachers read all subjects of every class; since 2026-08-14 they may also
   WRITE any subject of any class (owner decision — the old assignment lock
   was revoked). What the server still enforces: the subject must belong to
   the exam's scheme for that class, scores must be in range, students must
   belong to the class, and every change is audited per student.
3. Every percentage, average and GPA is computed at read time. Nothing
   precomputed, nothing stored twice.
4. Every change writes one audit row per student (previous → new), inside the
   same transaction as the save.
5. Saving marks buzzes every parent of the class (priority `important`).
6. Exams are permanent: editable under safety rules, never deletable.

---

# PART B — THE FILES, ONE BY ONE

## B1. `db/migrations/005_marks_absent.sql` — DATA (structure)

**Plain English:** one column, `marks.is_absent`, so "absent" and "scored
zero" can never be confused again. Existing rows (2400) became normal
entries. Guarded, re-runnable, and the only DDL in the feature.
**Imported by:** nothing (applied with psql). Everything depends on it.

## B2. `lib/marksConstants.js` — LOGIC (shared rules)

**Imports:** nothing, ever (same hard rule as the other `*Constants.js` files
— a client component must be able to import it without touching the DB).
**Imported by:** the submit route, the PDF route, the entry grid, the parent
pages, the admin pages — anywhere a score is validated or a number derived.
**Serves:**
- `scoreError(score, maxMarks)` — the one validator (0..max, ≤2 decimals),
  used by the red-input UI AND re-checked inside the repo transaction.
- `percentage(score, max)` — one-decimal percentage over entered rows.
- `gpa10(rows)` — the continuous 10-point GPA (the full formula and its
  alternatives are documented in the decisions file, section 5).
- `currentAcademicYear()` — "2026-27", June start, derived server-side.
- `formatScore()` — 75.0 shows as "75", 72.5 stays "72.5".
- `isFail(score, passMarks)` — one comparison, one place.
**Edge cases:** NaN → error string; max 0 → 0% (never divides by zero);
empty rows → GPA 0; absent rows arrive with score 0 and count as 0.

## B3. `lib/repos/marksRepo.js` — DATA (every SQL statement)

**Imports:** `query`, `withTransaction` from `@/lib/db`; `logAudit` from
`@/lib/audit` (feature 13's writer, used with the transaction client);
`gpa10`/`percentage` from the shared constants.
**Imported by:** all seven `app/api/marks/*` routes, plus the marks pages
(server components read through repos).

**Teacher reads** (REVOKED 2026-08-14: `getTeacherClasses`,
`getTeacherSubjectInClass` and `teacherTeachesSubject` were removed when the
owner revoked the assignment lock; the class list now comes from
`coreRepo.listClassesByBranch` and the subject picker from
`getExamSubjectsForClass`)
- `getExamsForClass(branchId, classId)` — exams applying to the class (the
  exam_subjects link IS the applicability rule), newest first.
- `getExamSubjectsForClass(examId, classId)` — the scheme subjects for the
  picker (with max/pass and whether marks exist).
- `getMarksSheet(examId, classId, subjectId)` — the entry grid's data:
  scheme (max/pass) + every active student LEFT JOINed to their mark, so
  "not entered" rows arrive as NULL and stay distinguishable.
- `getClassSheet(examId, classId)` — the read-only all-subjects matrix (one
  JSON aggregation query; no per-student loops).
- `getMarksNotifyContext(examId, classId, subjectId)` — exam/class/subject
  names for the notification text in one round trip.

**The write**
- `upsertMarks({branchId, examId, classId, subjectId, teacherId, rows})` —
  ONE transaction: lock the scheme row `FOR UPDATE` → filter rows to real
  class members → range-check every score against max → read current values
  (for previous→new) → one multi-row `INSERT … ON CONFLICT … DO UPDATE`
  (unnest arrays) → one `marks.save` audit row per CHANGED student via
  `logAudit(entry, client)`. Returns `{ savedCount, changedCount }`.

**Parent reads**
- `parentOwnsStudent(parentProfileId, studentId)` — the ownership wall behind
  every parent route and page.
- `listMyChildren(parentProfileId)` — drives the child selector.
- `getStudentOverview(studentId)` — the child's exams (with per-exam
  percentage over entered subjects), per-subject averages for the bar chart,
  and the overall percentage.
- `getExamScorecard(studentId, examId)` — the per-exam table + totals +
  percentage + GPA. A student from a class the exam doesn't cover gets a 404
  MarksError.
- `getReportCardData(studentId, examId)` — student + branch + scorecard
  bundle for the PDF.

**Admin analytics (all aggregation in SQL)**
- `listExams(branchId)` — with class coverage count and has-marks flag.
- `getSchoolAnalytics(branchId, examId)` — overall %, students covered,
  per-class averages.
- `getClassStudents(classId, examId)` — per-student totals, percentage, and
  status (`failed` = below pass in ≥1 entered subject; absent's 0 fails;
  nothing entered = `not_entered`, neither pass nor fail).
- `getFailureLists(branchId, examId)` — per class: strength, failed count,
  failure %, and the failed students with their failed subjects. Uses a
  LATERAL join + an EXISTS semi-join; a direct exam_subjects join fanned the
  outer query out six-fold and listed every failed student six times (bug
  found and fixed during testing — the comment in the code explains it).
- `getSubjectAnalysis(classId, examId)` — average % per subject over entered
  rows (null when nobody entered — never a misleading 0).

**Exam management**
- `createExam({...})` — one transaction: verify classes belong to the branch,
  insert the exam, then one `INSERT … SELECT` creating the scheme rows
  (selected classes × all branch subjects) with the uniform max/pass.
- `getExamDetail(branchId, examId)` — the edit form's data: scheme, classes,
  per-class has-marks and highest-score (the edit floor).
- `updateExam({...})` — one transaction enforcing the locked safety rules:
  name/flag always editable; pass marks always editable; max never below the
  highest entered score; pass never above max; removals of marked classes
  rejected; additions inherit the current scheme (`ON CONFLICT DO NOTHING`).

**Errors:** `MarksError(message, status)` — same shape as AuthError/
LeaveError/NotifyError, so every route's catch block stays one branch.

## B4. The API routes — LOGIC (the write doors)

All routes: `requireActiveApiSession(request)` first line, `requireRole`
second, input validation, repo call, `{ok, data|error}`. Branch always from
the session.

| Route | Method + role | What it does |
| --- | --- | --- |
| `context/route.js` | GET — teacher | `view=classes` (every class of the branch) / `exams` / `subjects` (the scheme picker) / `sheet` / `classsheet`. The subject arrives as a query parameter and is validated against the exam's scheme — the repo 404s a combination the scheme doesn't cover |
| `submit/route.js` | POST — teacher | Validates rows (blank = skipped; absent flag; numeric scores) and the `subjectId` against the scheme, runs the upsert+audit transaction, then notifies the class's parents (bell + phone) |
| `parent-summary/route.js` | GET — parent | `view=children`, or `?studentId=` overview, or `+examId` scorecard. Ownership checked per call; a mismatch is 403 |
| `report-pdf/route.js` | GET — parent | Same ownership wall; streams a pdfkit report card (school header + logo, student line, subject table with Absent/Not-updated states, total, %, GPA) as a file download |
| `admin-analytics/route.js` | GET — admin | `view=summary` / `class` / `failures` / `subjects`, all branch-scoped, all aggregated in SQL |
| `exams/route.js` | GET + POST — admin | the exam registry; creates an exam + scheme atomically (uniform max/pass, server-derived academic year, `classIds` or `"all"`) |
| `exams/[id]/route.js` | GET + PUT — admin | one exam's detail for the edit form; edits under the safety rules. `params` is awaited (Next 16 Promise rule). No DELETE, by design |

## B5. The pages — UI (server-rendered)

| Page | Role gate (proxy.js) | What it renders |
| --- | --- | --- |
| `marks/teacher/page.js` | teacher | URL-driven 3 steps: class cards (with the locked subject) → exam list (only applicable exams) → the entry grid + a `<details>` read-only all-subjects overview |
| `marks/parent/page.js` | parent | child selector (only when >1 child), overall %, subject bars, the exam list with per-exam % or "Not updated yet" |
| `marks/parent/exam/[examId]/page.js` | parent | the scorecard table (Absent ≠ 0 ≠ not-entered), totals, percentage, GPA, and the PDF download link. Ownership re-checked server-side; strangers bounce to their own overview |
| `marks/admin/page.js` | admin | GET-form filters (exam, class), summary cards, per-class table, failures with expandable per-student detail, subject bar chart, disabled Ask AI |
| `marks/admin/exams/page.js` | admin | the exam registry + create/edit modal. No delete control exists |
| `marks/admin/class/[classId]/page.js` | admin | per-student totals/%/pass-fail chips with an All\|Passed\|Failed link toggle |

## B6. The components — UI (`components/marks/`)

| Component | Type | Job |
| --- | --- | --- |
| `MarksEntryTable.js` | client | the grid: roll-sorted rows, score inputs with live red-border validation (shared `scoreError`), per-row Mark-Absent toggles, localStorage draft autosave + "Saved temporarily ✓" on dirty rows, sticky submit with an exact confirm dialog, draft cleared on success |
| `PerformanceCards.js` | server | the parent's overall-% stat card + subject bars |
| `SubjectBarChart.js` | server | THE pure-CSS bar chart (the documented no-recharts implementation — see the decisions file section 8). Null values draw an empty track, never a fake zero |
| `ExamForm.js` | client | the create/edit exam modal: name, main-exam flag, class checklist with All-Classes toggle, uniform max/pass. In edit mode it loads the exam first, greys out classes that have marks, and shows the max-marks floor |

## B7. Existing files touched

- `proxy.js` — three new gates: `/marks/teacher`, `/marks/parent`,
  `/marks/admin`. (Bus has no marks functionality, per the owner.)
- `app/teacher/page.js`, `app/admin/page.js`, `app/parent/page.js` — one
  link card each.
- `next.config.mjs` — `serverExternalPackages: ["pdfkit"]` (the PDF 500 fix;
  the comment in the file says why).
- `package.json` / `package-lock.json` — pdfkit.

## B8. Reused, not rebuilt

`lib/guard.js` session checks · `lib/audit.js` (`marks.save` was already in
the action list) · `lib/notify.js` + `findAudienceProfileIds` (the
class-parents audience from feature 09) · `coreRepo.listClassesByBranch` ·
`BackLink`, `.card/.pill/.cta/.field/.label-micro`, status colour tokens.

---

# PART C — THE JOURNEYS

## C1. Teacher enters marks (and 25 phones buzz)

1. `/teacher` → MARKS card → `/marks/teacher` → picks "Class 8 A" (the card
   shows her subject, Mathematics) → picks "Formative Assessment 1".
2. The grid renders 25 roll-sorted students, prefilled where marks exist.
3. She types 75 for a retaken student, toggles Absent for one who sat out.
   Both rows tick "Saved temporarily ✓" and the draft lives in localStorage.
4. Submit → confirm ("Parents will be notified immediately") →
   `POST /api/marks/submit` → the server resolves Mathematics from her
   assignment, range-checks, upserts both rows, writes 2 audit rows
   (previous→new), all in one transaction.
5. Parents of 8 A get a bell row AND a phone buzz: "Mathematics marks
   updated - Formative Assessment 1".
6. The grid refreshes from the server; the draft is cleared.

## C2. A parent checks results

1. `/parent` → MARKS card → `/marks/parent`: the child's overall %, subject
   bars, and the exam list. (Two-child parents pick the child first.)
2. Tapping an exam opens the scorecard: Absent shows "Absent", a missing
   subject shows "Not updated yet", a genuine 0 shows "0".
3. "Download report card (PDF)" streams the pdfkit file to the device; the
   phone's share sheet takes it to WhatsApp.

## C3. The admin runs the numbers

1. `/admin` → MARKS card → `/marks/admin` → picks the exam → school %,
   per-class averages, failures per class (expandable to the exact students
   and subjects), subject bars for a chosen class.
2. "Manage exams" → create the next assessment (Class 10 only, if that's the
   plan) or edit an exam — inside the safety rails. The new exam appears for
   the selected classes' teachers and parents immediately; there is no
   publish step and no delete button.

---

# PART D — VERIFY ANY OF IT

- Health: `/api/health` → `{"ok":true,"students":400}`.
- Teacher: `9000000101` / `Pass@123` → `/marks/teacher`.
- Parent (child in 8 A): `9810000176` / `Pass@123` → `/marks/parent`.
- Admin: `9000000001` / `Pass@123` → `/marks/admin` and `/marks/admin/exams`.
- Audit: `SELECT * FROM audit_logs WHERE action='marks.save' ORDER BY id
  DESC;` shows previous→new per student.
- Isolation: a teacher opening `/marks/admin` lands back on `/teacher`; a
  parent reading another child's marks gets 403.
