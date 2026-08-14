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
CREATE TABLE timetable_templates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  structure JSONB NOT NULL,                 -- periods/breaks/durations/labels
  created_by BIGINT NOT NULL REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (branch_id, name)
);

-- Archive-and-replace: publishing a new timetable archives the old one.
-- Only ONE 'published' row per class per academic year.
CREATE TABLE timetables (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  class_id BIGINT NOT NULL REFERENCES classes(id),
  academic_year TEXT NOT NULL,              -- format '2026-27'
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','archived')),
  time_labels JSONB NOT NULL,
  published_by BIGINT NOT NULL REFERENCES profiles(id),
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE timetable_slots (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  timetable_id BIGINT NOT NULL REFERENCES timetables(id),
  day_of_week SMALLINT NOT NULL,            -- 1 = Monday ... 7 = Sunday (NEVER a string)
  period_index SMALLINT NOT NULL,
  teacher_id BIGINT NOT NULL REFERENCES profiles(id),
  subject_id BIGINT NOT NULL REFERENCES subjects(id),
  UNIQUE (timetable_id, day_of_week, period_index)
);
```

Invariants: teacher conflict check is CROSS-CLASS — one indexed query on
timetable_slots by teacher_id across all published timetables of the branch for
the same day/period, run BEFORE publish inside the publish transaction.

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `classes(id, branch_id, class_number, section)`
- `subjects(id, branch_id, subject_name)`
- `profiles(id, branch_id, role, full_name, ...)`
- `teacher_class_assignments(id, teacher_id, class_id, subject_id, is_class_teacher)`

---

# FEATURE 10 — ADVANCED TIMETABLE BUILDER (Master Prompt File)

**How to use this file:** Copy ONE prompt at a time, in order, into your AI coding tool. Wait for it to finish and confirm before moving on.

**Stack (never let the AI change this):** Next.js App Router (JavaScript), PostgreSQL with raw `pg` (NO Prisma, NO Supabase). Reuses `lib/db.js`, `lib/auth.js`, the `lib/repos/` pattern from Feature 01 Prompt 0, `@dnd-kit` for drag & drop (already in the stack), and `lib/notify.js` from Feature 09 (build 09 first).

**Files this feature creates:**

```
school-app/
├── app/
│   ├── timetable/
│   │   ├── admin/page.js               # Multi-step builder
│   │   ├── teacher/page.js             # Teacher: my weekly schedule
│   │   └── parent/page.js              # Parent: child's class timetable
│   └── api/
│       └── timetable/
│           ├── templates/route.js      # GET list / POST save (max 20 per branch)
│           ├── publish/route.js        # POST validate + publish + notify
│           ├── teacher/route.js        # GET logged-in teacher's slots
│           └── class/[classId]/route.js# GET published timetable for a class
├── components/
│   └── timetable/
│       ├── SetupStep.js                # Step 1: class + teacher quotas
│       ├── TemplateStep.js             # Step 2: pick or create template
│       ├── BuilderGrid.js              # Step 3: drag & drop workspace
│       ├── TeacherCard.js              # Draggable roster card with counter
│       └── TimetableView.js            # Read-only grid (teacher + parent reuse)
├── lib/repos/timetableRepo.js
└── db/schema.sql                       # (append tables below)
```

---

## PROMPT 1 — Database schema + repository

> You are an expert PostgreSQL engineer on my school app (raw `pg`, pool in `lib/db.js`; existing tables `branches`, `profiles`, `classes`, `students`, `teacher_class_assignments(teacher_id, class_id, subject)`).
>
> **Task 1 — Append to `db/schema.sql`:**
>
> ```sql
> CREATE TABLE timetable_templates (
>   id BIGSERIAL PRIMARY KEY,
>   branch_id BIGINT NOT NULL REFERENCES branches(id),
>   name TEXT NOT NULL,
>   structure JSONB NOT NULL,     -- { periodsPerDay, breaks:[{afterPeriod,label,minutes}], defaultDurationMins, dayLabels:[...], timeLabels:["09:00 - 09:50", ...] }
>   created_by BIGINT NOT NULL REFERENCES profiles(id),
>   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
>   UNIQUE (branch_id, name)
> );
>
> CREATE TABLE timetables (
>   id BIGSERIAL PRIMARY KEY,
>   branch_id BIGINT NOT NULL REFERENCES branches(id),
>   class_id BIGINT NOT NULL REFERENCES classes(id),
>   academic_year TEXT NOT NULL,
>   status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','archived')),
>   time_labels JSONB NOT NULL,   -- editable labels per period, e.g. ["09:00 - 09:50", ...]
>   published_by BIGINT NOT NULL REFERENCES profiles(id),
>   published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
>   UNIQUE (class_id, academic_year, status) -- only one published timetable per class per year
> );
>
> CREATE TABLE timetable_slots (
>   id BIGSERIAL PRIMARY KEY,
>   timetable_id BIGINT NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
>   day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7), -- 1 = Monday
>   period_index SMALLINT NOT NULL,
>   teacher_id BIGINT NOT NULL REFERENCES profiles(id),
>   subject TEXT NOT NULL,
>   UNIQUE (timetable_id, day_of_week, period_index)
> );
> CREATE INDEX idx_slots_teacher ON timetable_slots(teacher_id);
> ```
>
> Slots are RELATIONAL rows (not one big JSONB blob) on purpose: it lets us query "where is teacher X on Monday period 3" for cross-class conflict detection and the availability view in Profiles (Feature 11).
>
> **Task 2 — Create `lib/repos/timetableRepo.js`** (parameterized queries only):
> 1. `listTemplates(branchId)` and `countTemplates(branchId)`.
> 2. `saveTemplate(branchId, name, structure, createdBy)`.
> 3. `publishTimetable({ branchId, classId, academicYear, timeLabels, slots, publishedBy })` — one transaction: archive any currently published timetable for that class+year (set status `'archived'`; drop the old UNIQUE row conflict by updating status first), insert the new `timetables` row, bulk-insert all slots in ONE multi-row INSERT, return the new timetable id.
> 4. `findTeacherConflicts(branchId, academicYear, slots, excludeClassId)` — for the incoming slot list, query existing PUBLISHED slots of OTHER classes in the same branch+year where the same `teacher_id` occupies the same `(day_of_week, period_index)`. Return conflicts as `{ teacherId, teacherName, dayOfWeek, periodIndex, otherClassName }`.
> 5. `getTeacherWeek(teacherId)` — all published slots for a teacher joined with class name, ordered by day then period.
> 6. `getClassTimetable(classId)` — the published timetable + slots joined with teacher names.
>
> *Confirmation: show me the repo, and confirm publish is atomic and conflict detection compares against other classes' published slots.*

---

## PROMPT 2 — Builder UI, Steps 1 & 2 (setup + template)

> You are an expert frontend developer on my Next.js school app. Build the admin "Advanced Timetable Builder" page shell at `app/timetable/admin/page.js` as a 4-step wizard with a progress indicator (Setup → Template → Build → Publish). Build Steps 1–2 now as `components/timetable/SetupStep.js` and `TemplateStep.js`. All wizard state lives in one top-level React state object passed down (no external state library).
>
> **Step 1 — Class & Teacher Quota Setup (`SetupStep.js`):**
> 1. "Target Class" dropdown (classes of the admin's branch from `/api/classes`).
> 2. "Assign Teachers" multi-select, listing the branch's teachers with their subject (from `teacher_class_assignments` via a small API). Selected teachers appear in a list below showing Name + Subject.
> 3. Next to each selected teacher: a number input "Total Classes Required" (min 1, max 40). Show a live footer: "Total periods allocated: N / grid capacity: M" once a template is chosen, and warn in amber if they don't match.
>
> **Step 2 — Template Selection or Creation (`TemplateStep.js`):**
> 1. Toggle: "Use Existing Template" / "Create New Template".
> 2. Existing: dropdown of saved templates from `GET /api/timetable/templates` (server enforces max 20). Selecting one shows a small preview of its structure (periods/day, breaks, duration) and pre-fills the grid time labels.
> 3. New: inputs for "Classes per Day" (periods, 1–12), "Breaks per Day" (with which period each break follows + label like "Lunch"), and "Default Class Duration" (minutes). A "Generate" button builds the empty grid structure in state and auto-computes suggested time labels from a "Day starts at" time input.
> 4. "Next" is disabled until a class, at least one teacher with a quota, and a grid structure exist.
>
> *Confirmation: a clean 2-step setup that produces in state: target class, teacher quota list, and grid structure with editable time labels.*

---

## PROMPT 3 — Builder UI, Steps 3 & 4 (drag & drop + publish)

> You are an expert frontend developer. Build the drag-and-drop workspace with `@dnd-kit` in `components/timetable/BuilderGrid.js` and `TeacherCard.js`, plus the publish bar (Step 4), inside the existing wizard.
>
> **Left sidebar — Teacher Roster:** each selected teacher is a draggable card (`TeacherCard.js`) showing Name, Subject, and a live counter "Classes Remaining: X" (starts at their quota). When X reaches 0, gray the card out and make it non-draggable.
>
> **Main grid:** weekly grid — columns are days (Mon–Sat, from the template's dayLabels), rows are periods; break rows render as full-width gray bars with their label and are not droppable. Each period row's time label is click-to-edit text (e.g. "09:00 - 09:50"). Each cell is a droppable slot.
>
> **Drag & drop logic:**
> 1. Dropping a teacher card into an empty slot fills it with the teacher's name + subject chip and decreases their "Classes Remaining" by 1.
> 2. Each filled slot has a small "×" — removing it increases the counter by 1.
> 3. Dropping onto an occupied slot swaps nothing — flash the slot red briefly (no silent overwrite).
> 4. Dragging is prevented when the counter is 0 (already grayed).
> 5. Also allow dragging a filled chip from one slot to another empty slot (move without touching the counter).
>
> **Step 4 — Save & Publish bar (sticky bottom):**
> 1. Text input "Name this Template" + "Save as Template" button → `POST /api/timetable/templates` (saves ONLY the structure/labels, not the teacher placements). Handle the 409 "limit 20" error by showing "Template limit reached (20). Delete one first."
> 2. Prominent "Publish & Sync Timetable" button → disabled until every teacher's counter is exactly 0 AND every non-break slot is filled; a helper line explains what's missing ("3 slots empty · Ravi has 2 classes remaining"). On click, `POST /api/timetable/publish` with `{ classId, academicYear, timeLabels, slots }`.
> 3. If the server returns **409 teacher conflicts**, show a modal listing each conflict in plain words: "Ravi is already teaching Class 9-B on Monday, Period 3" — with a button that highlights those slots in red on the grid.
> 4. On success: green toast "Timetable published — teachers and parents notified", then reset the wizard.
>
> *Confirmation: fluid drag & drop where quotas update instantly, publish is blocked until the grid is complete, and server-side conflicts are shown clearly on the grid.*

---

## PROMPT 4 — Backend: templates, validation, publish & sync

> You are an expert backend developer on my Next.js App Router app. `lib/repos/timetableRepo.js` and `lib/notify.js` (Feature 09) exist. Build:
>
> 1. **GET/POST /api/timetable/templates** (admin only): GET lists the branch's templates. POST validates the structure JSON (periods 1–12, sensible breaks, name non-empty), then checks `countTemplates(branchId)` — if already 20, return 409 `{ error: "template_limit", message: "Maximum 20 templates. Delete an old one first." }`. Also support DELETE by id (own branch only).
> 2. **POST /api/timetable/publish** (admin only), in this exact order:
>    a. Validate shape: every slot has day_of_week 1–7, a period_index inside the template range, a teacher_id from the submitted quota list, and no duplicate (day, period) pairs.
>    b. **Quota check:** recount each teacher's occurrences in the submitted grid and compare to the submitted "Total Classes Required" quotas — mismatch → 400 with per-teacher details. Never trust the frontend counters.
>    c. **Cross-class conflict check:** call `findTeacherConflicts` — any hits → 409 with the conflict list (this is the check that stops one teacher being scheduled in two classrooms at the same time; the frontend cannot know this).
>    d. Call `publishTimetable` (atomic archive-and-replace).
>    e. **Sync:** build the recipient list — parents of the class's students + teachers appearing in the grid — and call `createNotification({ source: 'timetable', title: "New timetable published", body: "<Class name> timetable was updated.", linkUrl: '/timetable/teacher' or '/timetable/parent', ... })`. The read APIs below serve the actual grid; no WebSocket needed.
> 3. **GET /api/timetable/teacher** (teacher only): `getTeacherWeek(sessionProfileId)` — powers the teacher page and the Profiles feature's schedule widget.
> 4. **GET /api/timetable/class/[classId]**: published timetable for that class. Parents may only request a class one of THEIR children belongs to (verify via `students.parent_profile_id`); teachers/admin of the branch may request any class. 403 otherwise.
>
> *Confirmation: quotas revalidated server-side, cross-class double-booking is impossible, publish is atomic with archive history, and recipients get a normal notification through the shared notify service.*

---

## PROMPT 5 — Teacher & parent read-only views

> You are an expert frontend developer. Build the read-only timetable views reusing one component, `components/timetable/TimetableView.js` (props: `slots`, `timeLabels`, `highlightTeacherId?`).
>
> 1. **`app/timetable/teacher/page.js`:** loads `GET /api/timetable/teacher`. Default view = TODAY only (a clean vertical list of the teacher's periods today: time, class, subject, with free periods shown as "Free"). An "Expand week" toggle switches to the full weekly grid with the teacher's own slots highlighted. Show "No timetable published yet" as the empty state.
> 2. **`app/timetable/parent/page.js`:** loads the active child's class timetable via `GET /api/timetable/class/[classId]` (the child comes from the global Child Switcher context built in Feature 11 — until then, use the parent's first child). Same today-first + expand-week pattern, showing subject + teacher name per period.
> 3. Both pages are mobile-first: today view is a card list; the week grid scrolls horizontally with sticky day headers.
>
> *Confirmation: one reusable grid component, today-first mobile design, week on demand — matching the day/week behavior the Profiles feature expects.*

---

## NOTES — decisions & corrections I made (read this!)

1. **Added cross-class teacher conflict detection — your requirements missed this completely.** Your quota check only verifies counts. Nothing stopped you from publishing 10-A with Ravi on Monday-Period-3 AND 9-B with Ravi on Monday-Period-3. That's the #1 real-world timetable bug and it can only be caught server-side against other classes' published slots. It's now a hard 409 with a human-readable conflict list.
2. **Slots are relational rows, not one JSONB blob.** Your prompts said "format the grid into a read-only JSON structure". Storing the grid as one JSON blob would make teacher availability (Feature 11 profile views) and conflict checks impossible without scanning every timetable. Rows + `idx_slots_teacher` make both a single indexed query.
3. **Replaced the WebSocket `TIMETABLE_UPDATED` event with the shared notification service (Feature 09).** A timetable changes a few times a YEAR — a persistent socket infrastructure for that is pure waste. Recipients get a push + bell notification and the app fetches the fresh grid on open.
4. **Publish is archive-and-replace, not delete.** Old timetables get status `'archived'`, so you keep history for free and can add a "view previous timetable" feature later with zero schema changes.
5. **Templates store only the structure** (periods, breaks, durations, labels) — not teacher placements. That matches your "Use Existing Template → empty grid with pre-filled time slots" requirement exactly and keeps templates reusable across classes.
6. **The 20-template limit is enforced in the API** (your requirement), with a clean 409 the UI turns into a friendly message.
7. **Kept `@dnd-kit`** — it's already in the stack (from Feature 05 planning), free, and much lighter than react-beautiful-dnd (which is deprecated anyway).
