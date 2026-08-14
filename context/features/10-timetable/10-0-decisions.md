# Feature 10 — Timetable — Decisions

Status: **DONE — fully tested 2026-08-14** (build clean, all flows verified live).
Branch: built on `small-turn`. Read this before touching timetables, the
`timetable_*` tables, the `/timetable/*` routes, or the teacher marks flow.

If anything here conflicts with `10-TIMETABLE-master-prompts (1).md`, THIS
FILE WINS — every rule below was locked with the product owner.

---

## 1. Database — NO migration needed

All three tables (`timetable_templates`, `timetables`, `timetable_slots`)
already existed in the frozen schema, with everything the feature needs: the
partial unique index `uq_timetable_live` (one published timetable per
class-year) and `idx_slots_teacher` (the conflict check's index). **Zero DDL
was written for this feature.**

The master file's SQL predates the schema and was ignored where it drifted
(contract wins): slots store `subject_id` (never free text), and "one
published per class-year" is a PARTIAL unique index, not a plain UNIQUE (a
plain one would have wrongly limited archived history too).

**Seed reality:** 1 template (older structure shape) + 16 published
timetables (6 days × 8 periods). The reader normalizes the old shape
(`{labels, periods, lunch_after}` → the builder's `{timeLabels,
periodsPerDay, breaks, ...}`), so the seeded template keeps working with no
data change.

## 2. ⚠️ THE MARKS SUBJECT LOCK IS REVOKED (owner decision, 2026-08-14)

During planning, the owner ruled: **"any teacher can enter marks for any
class; there is no relational logic."** This replaces feature 07's decision
10 ("teachers write only their assigned subject").

What changed in the marks feature (same day, before any timetable code):
- `app/api/marks/context/route.js` — class list is now EVERY class of the
  branch (`coreRepo.listClassesByBranch`); added `view=subjects` (the exam's
  scheme for that class); the sheet takes `subjectId` as a parameter.
- `app/api/marks/submit/route.js` — accepts `subjectId` in the body. The
  assignment 403 is gone. What still holds: the subject must be in the
  exam's scheme for that class (repo 404s otherwise), scores are
  range-checked, students must belong to the class, and **every change is
  audited per student (previous → new, with the actor)** — the audit trail,
  not a write-lock, is now the control.
- `app/marks/teacher/page.js` — four steps now: class → exam → **subject
  picker** → grid. `MarksEntryTable` drafts key on exam+class+subject.
- `lib/repos/marksRepo.js` — `getTeacherClasses`,
  `getTeacherSubjectInClass`, `teacherTeachesSubject` removed (dead);
  `getExamSubjectsForClass` added.

Verified live: a teacher saved marks for a class they are NOT assigned to
(previously 403, now a clean audited 200).

## 3. Timetable decisions (locked with the owner)

| Question | Decision |
| --- | --- |
| Drag & drop library | `@dnd-kit/core` + `@dnd-kit/utilities` installed (approved; client-only). |
| Builder roster | **ALL teachers of the branch** (no assignment relation). |
| Subject on a slot | The placed teacher's **core subject** (`staff_details.core_subject_id`), derived SERVER-side at publish (never trusted from the client). A teacher without a core subject cannot be placed (publish 400s with a clear message). |
| Free periods | **Strict full grid.** Publish requires every cell filled AND every quota exactly consumed. |
| Days per week | **Configurable per template: 5 (Mon–Fri), 6 (Mon–Sat) or 7 (Mon–Sun).** |
| Templates | **Named and reusable.** Saving one stores structure + time labels only — NEVER teacher placements. Reusing one always yields an EMPTY grid (owner: "all classes start with empty grid"). Max 20 per branch, enforced server-side (409). |
| Editing | No in-place editing and no prefill-from-current (owner). Publishing always archive-and-replaces, so history survives as 'archived' rows and a "previous timetables" view can be added later with zero schema change. |
| Conflicts | Delegated to the implementation: server-side cross-class check before publish (409 with plain-English details: "Aruna Mehta already teaches 8 A on Monday, period 7"), and the UI can paint the offending cells red. |
| Notifications | On publish: parents of the class + every teacher on the grid, `source: 'timetable'`, `kind: 'notice'`, priority **important** (bell + phone buzz — the standing owner rule that every event buzzes). |
| Bus role | No timetable functionality (consistent with marks). |

## 4. Architecture notes

- `lib/timetableConstants.js` — zero imports (same rule as the other
  `*Constants.js` files): day names, 5/6/7-day options, `normalizeTemplate`,
  `generateTimeLabels`, `validateStructure`, `gridCapacity`,
  `todayDayOfWeek` (IST). Browser and server share all of it.
- `lib/repos/timetableRepo.js` — every SQL statement. Publish is ONE
  transaction (archive old → insert timetable → bulk-insert slots via
  unnest). The conflict check is one indexed query against published slots of
  OTHER classes in the same branch+year.
- The publish route validates in the order: shape → full-grid → quota recount
  → subject derivation → conflict check → write. Cheap failures first, the
  write absolutely last, notifications after the commit.
- Read views: `GET /api/timetable/teacher` (teacher's whole week across
  classes, with each class's own time labels) and
  `GET /api/timetable/class/[classId]` (branch-scoped; parents pass the
  same "my child is in this class" ownership wall as marks).
- Pages read via repos directly (server components); writes only through
  `/api/timetable/*`.
- One shared `components/timetable/TimetableView.js` serves the teacher and
  parent pages: today-first card list (gaps shown as "Free"), one tap to the
  horizontally scrolling week grid. `highlightTeacherId` is wired for
  Feature 11's profile views.
- The wizard (`components/timetable/TimetableWizard.js`) owns ALL builder
  state; the page is a server shell that fetches classes + roster + templates.

## 5. Packages

Added (owner-approved): `@dnd-kit/core` ^6.3.1, `@dnd-kit/utilities` ^3.2.2.
Client-only; they never touch the server bundle. PointerSensor (mouse) +
TouchSensor (150 ms press) so phones drag too.

## 6. What this feature owes later features

1. **Feature 11 (profiles):** the teacher schedule widget should call
   `getTeacherWeek(teacherId)` from `timetableRepo.js` — do not rewrite it.
   `TimetableView`'s `highlightTeacherId` prop exists for it.
2. **Feature 14 (promotions):** timetables are per class + academic year.
   After promotions, new year classes have no published timetable until the
   admin rebuilds them — verify then.
3. **A "previous timetables" admin view** is possible anytime (archived rows
   are kept); not built, not requested.
4. **Feature 01 (attendance):** a teacher's daily classes could prefill from
   the timetable someday; deliberately NOT coupled in v1.

## 7. Test evidence (all live, 2026-08-14)

- Templates: seeded template normalized on read; save OK; duplicate name →
  409; bad structure → 400; 20-limit → 409 (seeded 18 fillers to prove it,
  then cleaned up).
- Publish: happy path for Class 1 A → 200, new row id 17 published, the
  seeded row (id 1) archived with its 48 slots intact (history kept); 25
  parents + 6 teachers notified (bell rows, priority important, source
  'timetable').
- Publish guards: partial grid → 400 "3 of 48 slots filled"; quota mismatch
  → 400 with per-teacher detail; duplicate cell → 400; invalid day/count/
  labels → 400; conflict → 409 with 48 plain-English rows (verified against
  the seeded 8 A grid).
- Reads: teacher week spans classes with per-class labels; parent class grid
  48 slots; a 1 A parent reading 8 A → 403; teacher on `/timetable/admin`
  bounces to `/teacher`; parent on `/timetable/teacher` bounces to `/parent`.
- Marks rework regression: 16 classes listed, subject picker, cross-class
  submit 200, unchanged-value re-save writes no audit row.
- Regression: `/api/health` → 400 students; leaves intact; `npm run build`
  clean (7 timetable routes).
- Testing lesson worth keeping: PowerShell 5.1's `ConvertFrom-Json` emits a
  top-level JSON array as ONE pipeline object (assign first, then pipe the
  variable), and `Group-Object` needs a script block for hashtables. The
  reusable publish tester lives at the temp folder in
  `tt-publish-test.ps1` (not part of the repo).
