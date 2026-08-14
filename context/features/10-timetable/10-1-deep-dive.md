# Feature 10 — Timetable — Deep Dive (file-by-file, flow-by-flow)

The long reference, same shape as the leaves and marks deep dives. Per file:
plain-English purpose, whether it serves **UI** / **logic** / **data**, what
it imports and why, what imports it back, and its edge cases. WHY-lives in
`10-0-decisions.md`; this file is WHAT exists and HOW it connects.

---

# PART A — THE BIG PICTURE

## A1. The layers

```
BROWSER
   app/timetable/admin/page.js ...... server shell (fetches classes, roster,
                                      templates) -> hands them to the wizard
   components/timetable/*.js ........ the wizard (client), the DnD grid,
                                      the shared read-only view
   app/timetable/teacher/page.js .... server: reads the teacher's week
   app/timetable/parent/page.js ..... server: child selector + class grid
        |  fetch("/api/timetable/...")       (wizard + views, client side)
        v
API ROUTES (the only write doors)
   templates  GET/POST/DELETE (admin)
   publish    POST (admin: validate -> quotas -> conflicts -> atomic write)
   teacher    GET (teacher)  |  class/[classId]  GET (admin/teacher/parent)
        |
        v
LOGIC
   lib/timetableConstants.js ........ shared rules, ZERO imports
   lib/repos/timetableRepo.js ....... every SQL statement
   lib/notify.js (feature 09) ....... bell + phone push on publish
        |
        v
DATA (frozen schema - no migration was needed for this feature)
   timetable_templates .............. named, reusable structures (20/branch)
   timetables ....................... published + archived rows (history)
   timetable_slots .................. one row per (timetable, day, period)
```

## A2. The golden rules

1. Slots are relational rows, never a JSON blob - that's what makes "where is
   teacher X on Monday period 3" one indexed query.
2. Publishing is archive-and-replace in ONE transaction; nothing is ever
   deleted, so history is free.
3. The server never trusts the builder: quotas are recounted, the grid's
   fullness is measured, subjects are re-derived from staff records, and
   cross-class conflicts are checked against the database - the drag-and-drop
   counters are conveniences, not evidence.
4. A slot's subject = the placed teacher's CORE subject (staff_details).
5. Templates carry structure and labels only. Placements are never saved in
   them, so one named template can seed every class's empty grid.

---

# PART B — THE FILES

## B1. `lib/timetableConstants.js` — LOGIC (shared, zero imports)

**Imported by:** the wizard steps and grid (browser), the templates and
publish routes (server), the read views.
**Serves:** `DAY_NAMES` / `DAY_NAMES_SHORT` (1 = Monday … 7 = Sunday) ·
`DAY_COUNT_OPTIONS` [5, 6, 7] · `normalizeTemplate()` (reads BOTH the seeded
`{labels, periods, lunch_after}` shape and the builder's
`{timeLabels, periodsPerDay, dayCount, breaks, defaultDurationMins}` shape) ·
`gridCapacity()` · `generateTimeLabels()` (day-start + duration + breaks push
the clock forward) · `validateStructure()` (periods 1–12, legal day counts,
break rules, one time label per period, both "09:00" and "09:00 - 09:45"
label styles) · `todayDayOfWeek()` in IST · the limits (20 templates, 60-char
names, quota 1–60, breaks 5–90 minutes).

## B2. `lib/repos/timetableRepo.js` — DATA (every SQL statement)

**Imports:** `query` / `withTransaction` from `@/lib/db`;
`normalizeTemplate` from the shared constants.
**Imported by:** the four timetable routes + the three timetable pages.

- `listTemplates(branchId)` — normalized structures, name-sorted.
- `countTemplates(branchId)` — drives the 20-limit 409.
- `saveTemplate(branchId, name, structure, createdBy)` — turns the
  unique-name violation (23505) into a friendly 409.
- `deleteTemplate(branchId, templateId)` — branch-scoped; foreign ids 404.
- `listTeacherRoster(branchId)` — ALL teachers + their core subject (a LEFT
  JOIN so a teacher without one still appears, labelled "No subject").
- `getCoreSubjectIds(teacherIds)` — the publish route's subject derivation.
- `publishTimetable({...})` — ONE transaction: archive the class+year's
  published row (this frees the partial unique index), insert the new
  published row, bulk-insert all slots with `unnest`. Returns the new id, the
  slot count, and the archived row's id.
- `findTeacherConflicts({branchId, academicYear, excludeClassId, slots})` —
  the incoming grid joined (via unnest arrays) against published slots of
  OTHER classes in the same branch+year; returns plain rows: teacher name,
  day, period, the other class's name.
- `getTeacherWeek(teacherId)` — every published slot the teacher appears in,
  with class name, subject name and THAT class's time labels (two classes can
  label the same period differently).
- `getClassTimetable(classId, branchId)` — the published grid + labels +
  teacher/subject names; branch-scoped (a foreign class id finds nothing);
  null when nothing is published (the pages render the empty state).
- `parentHasChildInClass(parentProfileId, classId)` — the parent ownership
  wall for the class route.

**Errors:** `TimetableError(message, status)` — same shape as the other
features' errors; routes catch by name.

## B3. The API routes — LOGIC (write doors)

All routes: `requireActiveApiSession()` first line, `requireRole` second,
validate, repo, `{ok, data|error}`; branch always from the session.

| Route | Method + role | What it does |
| --- | --- | --- |
| `templates/route.js` | GET/POST/DELETE — admin | list / save (structure validated by the shared validator; 20-limit → 409; duplicate name → 409) / delete one |
| `publish/route.js` | POST — admin | the strict gatekeeper, in order: shape → full-grid (slots must equal periods × days) → quota recount per teacher → subject derivation from staff records → cross-class conflict check (409 + conflict list) → atomic publish → notify parents of the class + teachers on the grid (priority `important`, source `timetable`) |
| `teacher/route.js` | GET — teacher | the signed-in teacher's whole week |
| `class/[classId]/route.js` | GET — admin/teacher/parent | one class's published timetable; parents only when their child is in the class (403 otherwise); `params` awaited per Next 16 |

## B4. The pages — UI (server-rendered)

| Page | Gate (proxy.js) | What it renders |
| --- | --- | --- |
| `timetable/admin/page.js` | admin | server shell: fetches classes + the all-teacher roster + saved templates, renders the wizard |
| `timetable/teacher/page.js` | teacher | "My Timetable": today-first cards, expand-week grid |
| `timetable/parent/page.js` | parent | child selector (shared `listMyChildren` from the marks repo) + the child's class grid, or the "No timetable published yet" empty state |

## B5. The components — UI (`components/timetable/`)

| Component | Type | Job |
| --- | --- | --- |
| `TimetableWizard.js` | client | owns ALL wizard state (the master file's rule: no external state library); step progress (Setup → Template → Build & Publish); publish success resets to step 1 |
| `SetupStep.js` | client | target-class dropdown; the all-teacher roster with checkboxes + per-teacher "classes required" quota inputs; the live allocated-vs-capacity footer (amber on mismatch) |
| `TemplateStep.js` | client | pick an existing named template (with structure preview) or build a new one (periods, 5/6/7 days, day-start, period length, breaks editor) with generated, still-editable time labels |
| `BuilderGrid.js` | client | the DnD workspace: draggable roster cards with live counters (greyed at 0), droppable cells, no-overwrite red flash, chip moving between empty cells, per-period editable time labels, full-width break bars; the sticky publish bar (save-as-template with 409 handling, publish button with the exact "what's missing" helper line), and the 409 conflict modal with "Highlight on grid" |
| `TeacherCard.js` | client | one draggable roster card (name, subject, "N left"); non-draggable when spent |
| `TimetableView.js` | client | THE shared read-only view (teacher + parent pages): today list with "Free" gaps, expand-week grid with sticky day headers, `highlightTeacherId` wired for Feature 11 |

**DnD mechanics:** `@dnd-kit/core`'s `DndContext` with PointerSensor (5 px)
and TouchSensor (150 ms press) so phones drag too; roster cards and filled
chips are both draggable; only cells are droppable; `DragOverlay` renders
what the pointer carries. A hooks-safe `GridCell` (hooks never conditional:
`useDraggable` always runs, just disabled when empty).

## B6. Existing files touched

- `proxy.js` — three new gates (`/timetable/admin`, `/timetable/teacher`,
  `/timetable/parent`).
- `app/admin/page.js`, `app/teacher/page.js`, `app/parent/page.js` — one link
  card each.
- The marks rework (owner-mandated, listed in `10-0-decisions.md` section 2):
  `app/api/marks/context/route.js`, `app/api/marks/submit/route.js`,
  `app/marks/teacher/page.js`, `components/marks/MarksEntryTable.js`,
  `lib/repos/marksRepo.js`.

## B7. Reused, not rebuilt

`lib/guard.js` · `lib/notify.js` · `findAudienceProfileIds` (class-parents
audience, feature 09) · `currentAcademicYear()` (feature 07's constants) ·
`coreRepo.listClassesByBranch` · `listMyChildren` (feature 07's repo) ·
`BackLink`, `.card/.pill/.cta/.field/.label-micro`, status tokens.

---

# PART C — THE JOURNEYS

## C1. The admin builds and publishes a class timetable

1. `/admin` → TIMETABLE card → the wizard. Step 1: pick Class 1 A; tick six
   teachers; set quotas (8 classes each); the footer reads "allocated 48 /
   capacity -" until a template exists.
2. Step 2: pick the saved "Standard 8-Period Day" (its structure preview
   shows 8 periods, 6 days, lunch after P6) — or build a new structure
   (periods, Mon–Sat/Sun choice, day start, period length, breaks) and
   Generate.
3. Step 3: drag teacher cards into cells. Counters tick down; spent cards
   grey out; dropping on an occupied cell flashes it red; chips move between
   empty cells; time labels stay editable.
4. The publish bar shows exactly what's missing ("2 slot(s) empty · Kavya
   Rao has 3 left") until the grid is full and every counter reads 0.
5. Publish → confirm dialog → the server re-checks everything, refuses with a
   plain-English 409 if any teacher is already in another class then
   (highlightable on the grid), otherwise archives the old timetable, writes
   the new one, and notifies 25 parents + the 6 teachers.
6. Optionally: name the structure and "Save as template" so the next class
   starts from it - empty, always.

## C2. A teacher checks her day

`/teacher` → TIMETABLE card → today's periods as cards (time · subject ·
class), gaps marked Free. "Expand week" shows the full grid. A publish
notification buzzed her phone the moment the office changed anything.

## C3. A parent checks the class schedule

`/parent` → TIMETABLE card → the child's class, today first. Two-child
parents switch children with the pills - the same selector pattern as marks.

---

# PART D — VERIFY ANY OF IT

- Health: `/api/health` → `{"ok":true,"students":400}`.
- Admin: `9000000001` / `Pass@123` → `/timetable/admin` (wizard, roster,
  saved templates).
- Teacher: `9000000101` / `Pass@123` → `/timetable/teacher` (seeded week).
- Parent (child in 1 A): `9810000002` / `Pass@123` → `/timetable/parent`
  (sees the freshly published 1 A grid).
- Archive history: `SELECT id, class_id, status FROM timetables WHERE
  class_id = 49;` shows id 1 archived + the newer published row.
- Isolation: a teacher opening `/timetable/admin` lands back on `/teacher`.
