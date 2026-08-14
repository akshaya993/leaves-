# Feature 07 — Exams & Marks — Decisions

> **⚠️ AMENDMENT (2026-08-14, during Feature 10 planning):** the owner
> REVOKED the teacher subject lock (section 3, "Read-all, write-own").
> Rule now: **any teacher may enter marks for any class and any subject in
> the exam's scheme.** The assignment 403s are gone; the per-student audit
> trail (section 4) is the control. The full revocation record lives in
> `context/features/10-timetable/10-0-decisions.md` section 2. Everything
> else in this document still stands.

Status: **DONE — fully tested 2026-08-13** (build clean, all flows verified live).
Branch: built on `small-turn`. Read this before touching marks, exams, the
`marks`/`exam_subjects`/`exams` tables, or any `/marks/*` route.

If anything here conflicts with `07-MARKS-master-prompts (1).md`, THIS FILE
WINS — every rule below was locked with the product owner.

---

## 1. Database — migration 005, the only DDL

`db/schema.sql` stayed frozen. One approved migration:
**`db/migrations/005_marks_absent.sql`** — adds
`marks.is_absent BOOLEAN NOT NULL DEFAULT false`.

Why it exists (owner's rule): an absent student and a genuine zero both store
`score = 0` but are different things. The three display states of a marks
cell are derived, never stored:

| Data | Parent UI / PDF |
| --- | --- |
| no marks row | "Not updated yet" |
| row, `is_absent = true` | "Absent" (counts as 0 in totals) |
| row, `is_absent = false` | the real score (a genuine 0 shows as 0) |

The 2400 seeded rows became `is_absent = false` (verified).

**No other schema change was needed.** Exam→class applicability rides the
existing `exam_subjects` rows: an exam created for Class 10 has no rows for
Class 9, so it physically cannot appear to Class 9 teachers or parents.
Verified live both directions.

## 2. The prompt file's drifts (contract won, as designed)

- Its Prompt 0 (create exam tables) was **obsolete** — the tables already
  existed. Skipped.
- It referenced `score_achieved`, `entered_by`, `updated_at`, `exam_date` —
  none exist in the frozen schema. The real column is `score`; who/when is
  answered by the **audit trail** instead (richer than a column); the report
  card shows the academic year, not a date.
- Its "teacher's subject auto-locked from their profile" survived a data
  check: every teacher teaches multiple subjects across the school, but never
  two subjects in the same class — so picking a class uniquely determines the
  subject, resolved server-side from `teacher_class_assignments`.

## 3. Marks entry rules (locked)

- Teacher flow: class → exam → grid. The subject is resolved from the
  assignment table on the server; the client never sends a subject id.
- ~~**Read-all, write-own**~~ **REVOKED 2026-08-14 (owner, see the banner
  above):** teachers may now enter marks for ANY class and ANY subject in the
  exam's scheme; there is no assignment check. The class overview (teachers
  view every subject) still exists and is unchanged.
- Scores: 0 ≤ score ≤ max_marks, ≤ 2 decimals — validated in the browser
  (shared `scoreError` from `lib/marksConstants.js`) and re-validated inside
  the repo transaction.
- Blank rows = "not entered": skipped on submit, never become 0 or absent,
  and never overwrite an existing value. Corrections use a real value or the
  Absent toggle.
- Retakes: the teacher re-enters the value any time (upsert rides
  `UNIQUE(exam_id, student_id, subject_id)`), e.g. Absent → 75.
- Anti-data-loss: the grid mirrors every keystroke into localStorage keyed by
  exam+class, restores after mount (never during render — hydration), shows
  "Saved temporarily ✓" on dirty rows, and clears the draft on successful
  submit.
- Immediate visibility: there is NO publish step. Saved marks are visible to
  parents at once (owner's decision).

## 4. Audit trail (locked: per student per change)

Every actual change writes ONE `audit_logs` row, inside the same transaction
as the upsert (a failed audit rolls the marks back):

`action: 'marks.save'` · `entity_type: 'student'` · `entity_id: studentId` ·
`details: { examId, subjectId, previous: {score, isAbsent} | null, next: {...} }`

Unchanged rows write nothing (verified: an 86→86 row produced no row). The
owner's example (Rahul: Absent → 75) is exactly one such row. A student's
full marks history is one query on `entity_type='student' AND entity_id=…`.

`'marks.override'` stays in `AUDIT_ACTIONS`, reserved: admins have NO
marks-editing UI (locked), but a data-level admin correction, if it ever
happens, must be logged with that action, same previous→new shape.

## 5. GPA — the exact formula (owner chose continuous)

**Implemented:** the continuous 10-point scale.

```
per subject:  point = (score ÷ max_marks) × 10        (absent counts as 0)
exam GPA:     average of the per-subject points        (one decimal)
```

Worked example (verified live, student 408, FA1): 59%, 46%, 72%, 85%, 98%,
33% → points 5.9, 4.6, 7.2, 8.5, 9.8, 3.3 → GPA = 39.3 ÷ 6 = **6.6**.

**Alternatives documented for the future:**
- *CBSE 9-band* (A1=10 for 91–100% … E2=1, fail=E): the familiar Indian
  letter-grade system; chunkier (91% and 99% both score 10).
- *Weighted by max marks*: totalScore ÷ totalMax × 10 — weights big subjects
  more; equals our method when all max marks are equal (true today).

Chosen continuous because: exact (no banding jumps), equal subject weight,
no letter-grade table to maintain, one-line math anyone can verify.

**How to swap later without breaking anything:** the formula lives in exactly
one function — `gpa10()` in `lib/marksConstants.js`, shared by the scorecard
page and the PDF route. Add a banded variant beside it, switch the call, and
every screen follows. Persisted GPA is never stored, so no data migration is
ever needed.

## 6. Exams — creation and edit safety (locked)

- Admin creates exams: name, applicable classes (individual or "All
  Classes"), uniform max + pass marks (applied to every subject of every
  selected class), main-exam flag. The academic year is derived server-side
  (June start). New in this feature — the old manifest never said who creates
  exams. Routes: `POST/GET /api/marks/exams`, `PUT/GET /api/marks/exams/[id]`.
- **Exams are never deletable.** There is no DELETE anywhere by design.
- Edit safety (enforced in the repo transaction): name and the main flag are
  always editable; pass marks are always editable (pass/fail re-derives on
  read); **max marks can never go below the highest score already entered**
  (verified live: 400 "Max marks cannot go below 98"); **a class with marks
  entered can never be removed** (verified: 400); a class with no marks can
  be removed; classes can be added any time (they inherit the exam's current
  scheme).
- Score validation the owner asked to confirm: negative and over-max marks
  are rejected server-side (verified: both 400).

## 7. Notifications (locked: "notify parents on every marks save")

Reuses feature 09's engine — no new machinery:

| Aspect | Value |
| --- | --- |
| Trigger | `POST /api/marks/submit` succeeds (first entry AND every update) |
| Recipients | parents of students in that class (reuses `findAudienceProfileIds` with the classes audience — no new query) |
| Source / kind | `exams` (already in the DB CHECK from migration 003) / `notice` |
| Priority | `important` — bell row AND phone push (same rule as leaves) |
| Text | "Mathematics marks updated - Formative Assessment 1 / Class 8 A: …" |
| Link | `/marks/parent` |
| Re-update behaviour | every save notifies again ("marks were just saved") |

Verified: one submit fanned out to the 25 parents of class 8 A.

## 8. Charts — the recharts decision (documented as required)

**Considered:** `recharts` (suggested by the prompt file).
**Decided (owner): NOT installed.** All charts are pure CSS bars.
**Why:** the project's hard rules are minimal dependencies, minimal client
JavaScript, smooth-on-cheap-phones. A chart library costs ~100 KB+ of client
JS for what twelve styled `<div>`s do for free. CSS bars also match the "no
animation libraries, CSS transitions only" rule.
**Where the CSS implementation lives:** `components/marks/SubjectBarChart.js`
(pure server component; label + track + fill width from the value). Used by
`components/marks/PerformanceCards.js` (parent view) and
`app/marks/admin/page.js` (subject analysis).

**How to introduce recharts safely in a future feature:**
1. `npm install recharts` (ask the owner first — iron rule 4).
2. Only ever import it inside `"use client"` components (it is browser-only);
   keep it out of server components and anything that reaches `lib/db.js`.
3. The only files that would change: `SubjectBarChart.js` (swap the divs for
   the chart component — same `{label, value}[]` props) and any future chart
   component. No repo, route, or page changes: the data shape is the
   contract, not the renderer.
4. Bundle consideration: recharts ships a large client bundle — code-split it
   behind the component that needs it (`next/dynamic` with `ssr: false`).
5. Until then, nothing in this section requires action.

## 9. Packages

`pdfkit` (^0.19.1) — installed with the owner's approval (it was already on
the architecture doc's approved list). **Required config:** pdfkit reads font
metric files from disk, so `next.config.mjs` now sets
`serverExternalPackages: ["pdfkit"]` — bundling it 500s every PDF with ENOENT
(found and fixed live; a valid 84 KB `%PDF-` download verified afterwards).
The report card uses `public/icon-512.png` as the logo placeholder (the final
logo replaces it everywhere at once).

## 10. What this feature owes later features

1. **Ask AI** on the admin dashboard is a disabled placeholder — feature 03
   builds `lib/ai.js`; wire it there.
2. **Feature 11 (profiles)**: the parent's simple child selector is a local
   stand-in for the global Child Switcher; both read the same repo functions,
   so swapping is a presentation change only.
3. **Feature 14 (promotions)**: marks are read per student's CURRENT class via
   exam applicability; after a promotion run, old exams stay attached to the
   old class (correct history) — verify then.
4. **Feature 01 (attendance)**: nothing shared, but the absent flag here is
   about exams, not school days — do not conflate them.

## 11. Test evidence (all live, 2026-08-13)

- Migration 005: applied, re-runnable, 2400 rows became normal entries.
- Teacher: classes carry their assigned subject; sheet prefilled; subject
  lock 403s a foreign class; over-max and negative 400; wrong-class student
  400; blank rows skipped; unchanged rows unaudited (`savedCount 3,
  changedCount 2`); Absent stored as 0+flag; retake Absent/31→75 persisted;
  audit rows carry previous→new per student.
- Parent: overview 65.5% hand-verified against SQL; GPA 6.6 hand-verified;
  subject averages correct; other-parent access 403 (API) and bounce (page);
  PDF downloads as a valid 84 KB file.
- Admin: summary (64% / 400 students / 16 classes), per-class table, failures
  (13/25 in 8A with per-student failed subjects — after fixing a JSON
  fan-out bug that duplicated students), subject analysis, class drill-down
  with pass/fail filter.
- Exams: created "Unit Test 1" for the three Class-10 sections only; hidden
  from 8A, visible to 10A; rename OK; max-lowering blocked at the highest
  score; removing a class with marks blocked.
- Regression: `/api/health` → 400 students; leaves account/history intact;
  notification bell counting; `npm run build` clean (13 marks routes).
- Infra note: a stale dev server on port 3000 caused phantom 404s during
  testing; killed by port and restarted clean. When in doubt, kill by port
  (`Get-NetTCPConnection -LocalPort 3000`), not by process name.
