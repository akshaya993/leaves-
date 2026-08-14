# Feature 06 — Leaves — Deep Dive (file-by-file, flow-by-flow)

This is the LONG reference. One section per file: what it does in plain
English, whether it serves **UI**, **logic** or **data**, exactly what it
imports and why, exactly which files import it back, and the edge cases it
handles. Read `06-0-decisions.md` for WHY things were decided; this file is
WHAT exists and HOW it connects.

---

# PART A — THE BIG PICTURE

## A1. The five layers this feature touches

```
BROWSER (what the user sees and clicks)
   app/leaves/*/page.js ............ screens, server-rendered, no SQL
   components/leaves/*.js .......... buttons, forms, tables (client + server)
        |  fetch("/api/leaves/...")          (client components only)
        v
API ROUTES (the only place writes happen)
   app/api/leaves/*/route.js ....... session -> role -> validate -> repo
        |
        v
LOGIC (shared brain)
   lib/leaveConstants.js ........... rules both browser + server share
   lib/repos/leaveRepo.js .......... every SQL statement
   lib/notify.js (feature 09) ...... bell + phone push
        |
        v
DATA (PostgreSQL)
   leave_requests .................. every request, forever (the history)
   staff_details ................... the two wallets: casual + earned
   notifications / notification_recipients / device_tokens (feature 09 tables)
```

## A2. The two tables, as they exist after migration 004

`leave_requests` — one row per request, never deleted (history):
`id · profile_id (who asked) · branch_id · start_date · end_date ·
total_days (can be 0.5) · reason_type (casual|health|emergency) ·
description · leave_type (casual|earned = which wallet paid) ·
half_day (first|second|NULL = full) · status
(pending|approved|rejected|cancelled) · reviewed_by · reviewed_at ·
created_at`

`staff_details` — one row per staff login (the wallets):
`profile_id · employee_id · core_subject_id · casual_total · casual_used ·
earned_total · earned_used` — balance is ALWAYS `total - used`, never stored.

## A3. The golden rules (one glance)

1. Days are deducted THE MOMENT a request is created, and refunded if it is
   rejected or cancelled. Always inside one database transaction.
2. Sundays never count. Both end dates count. No other calendar logic.
3. Every event buzzes the phone AND lands in the bell (priority `important`).
4. The browser never decides the day count, the balance, the branch, or who
   is asking — the server recomputes all of it from the session.
5. Cancel: only the owner, only while pending, only before the leave starts.

---

# PART B — THE FILES, ONE BY ONE

## B1. `db/migrations/004_leaves.sql` — DATA (structure)

**What it does (plain English):** the one-time database upgrade for this
feature. Split the single leave counter into two wallets (casual = resettable,
earned = keeps forever), made half days storable (0.5), added the "cancelled"
status, made each request remember which wallet paid (`leave_type`), and gave
leave accounts to the bus drivers and the admin. Teachers' existing numbers
were copied into the casual wallet first, so nothing was lost.

**Imports / imported by:** not code — applied once with `psql`, guarded so
running it twice is harmless. Never edit it now that it has run.

**Serves:** the shape every other file depends on. No file works without it.

## B2. `lib/leaveConstants.js` — LOGIC (shared rules)

**What it does:** the single rulebook that the browser and the server share.
The apply form (browser) and the apply route (server) must count leave days
identically — if they ever disagreed, a teacher would see "3 days" and be
charged 4. This file is why they cannot disagree.

**Imports:** nothing, ever. That is a hard rule (same as
`lib/notificationConstants.js`): the moment it imports something that reaches
the database, every client component using it fails to build.

**Imported by:** `app/api/leaves/apply/route.js`, `[id]/action/route.js`,
`queue/route.js`, `approve-all/route.js`, `assign/route.js` (server);
`components/leaves/ApplyLeaveForm.js`, `AssignLeavesModal.js`,
`LeaveSummaryCards.js`, `MyLeaves.js`, `app/leaves/*/page.js` (UI).

**What it serves:**
- Vocabulary: `LEAVE_TYPES`, `REASON_TYPES`, `HALF_DAY_OPTIONS` (the dropdown
  contents), `LEAVE_STATUS_STYLES` (pill colours per status — one place, so a
  palette change cannot drift between the teacher table and the admin table).
- Limits: `DESCRIPTION_MAX = 500`, `ASSIGN_MIN/MAX = 1/30`.
- `todayIst()` — today's date in Indian time, `YYYY-MM-DD`. Used for the "no
  past dates" rule and the date pickers' minimum.
- `countLeaveDays(start, end, halfDay)` — the counting machine: both ends
  included, Sundays skipped, half day = 0.5. A Sunday-only range returns 0.
- `formatDays()` (2.0 shows as "2", 2.5 stays "2.5"), `formatDate()`,
  `formatDateRange()`.

**Edge cases handled:** inverted ranges return 0; malformed strings return 0;
a half day spanning two dates returns 0; a half day on a Sunday returns 0.

## B3. `lib/repos/leaveRepo.js` — DATA (every SQL statement)

**What it does:** the ONLY file allowed to talk to the database about leaves.
API routes never write SQL; they call these functions. All money-style
discipline lives here: transactions, row locks, derived balances.

**Imports:** `query`, `withTransaction` from `@/lib/db` (the connection pool
and the all-or-nothing runner). Nothing else.

**Imported by:** all seven routes under `app/api/leaves/`, plus the three
pages `app/leaves/teacher|bus|admin/page.js` (pages may READ via repos).

**Functions, grouped:**

*Self-service reads*
- `getMyLeaveAccount(profileId)` — reads the staff_details row, returns the
  four counters plus the two derived balances. `null` when the profile has no
  account (parents). NUMERIC columns come back from `pg` as strings; they are
  converted to real numbers once, here, so nobody else has to remember.
- `listMyLeaves(profileId)` — the person's full history, newest first. Dates
  are cast to `::text` in SQL so a date can never shift a day because of a
  timezone quirk.

*The writes (all transactional)*
- `applyLeave({...})` — the heart of the feature. Inside ONE transaction:
  (1) lock the person's staff_details row `FOR UPDATE` — a double-click or
  two open tabs now queue up instead of both reading the same balance;
  (2) reject if the chosen wallet lacks the days; (3) reject if the dates
  overlap any existing pending/approved request; (4) insert the request as
  `pending`; (5) `used += total_days` on the chosen wallet.
- `cancelLeave(leaveId, profileId)` — locks the request, enforces the rules
  (owner only, pending only, `start_date > CURRENT_DATE` — the database clock
  decides, same convention as the OTP cooldown), sets `cancelled`, refunds
  the same wallet. The row is kept: history never loses anything.
- `actOnLeave({leaveId, adminId, action, branchId})` — admin's approve/reject.
  Locks the request (two admins clicking together cannot double-refund),
  requires it to still be pending, and the branch in the WHERE clause means a
  hand-crafted id from another branch finds nothing. Approve = status flip
  only (days were already deducted at apply). Reject = status flip + refund
  to the same wallet. Also returns the applicant's role (via a profiles join,
  `FOR UPDATE OF lr` so only the leave row is locked) so the route can link
  the notification to the right home page.
- `approveAll(branchId, adminId)` — one UPDATE for every pending request in
  the branch, returning each approved row so every applicant gets their own
  notification with their own dates. No balance work: deduction already
  happened at apply time.

*Admin reads*
- `getPendingQueue(branchId)` — pending requests, oldest first (fair order),
  with the applicant's name and role joined in. Served by the existing
  partial index `idx_leaves_pending`.
- `getOnLeaveToday(branchId)` — approved requests covering today. **Feature
  01 (attendance) will reuse this exact function** for its "Teachers on
  Leave" widget — one query, two screens.
- `getLeavesInRange(branchId, from, to)` — every request whose dates touch
  the admin's chosen window, ANY status (this is the "who applied and when"
  history view). Served by `idx_leaves_range`.
- `listStaffAccounts(branchId)` — everyone with a leave account and their
  balances: the checklist behind the Assign modal.

*Admin tools*
- `assignLeaves({branchId, profileIds, amount, leaveType})` — ADDITIVE credit
  (`total += amount`) to the chosen wallet. The `profiles` subquery silently
  drops ids from other branches; RETURNING tells the route who was actually
  updated.
- `resetLeaveYear(branchId)` — casual wallets to 0 for the whole branch;
  earned untouched (that IS "carried forward").

**The injection wall:** bucket names arrive from the browser as text
(`"casual"` / `"earned"`). They are mapped to column names through two fixed
whitelist functions (`usedColumn`, `totalColumn`) — raw user text is never
interpolated into SQL, and every value goes through `$1, $2` parameters.

**Errors:** business-rule failures throw `LeaveError(message, status)`,
shaped exactly like `AuthError`/`NotifyError` so every route's catch block
turns them into the right HTTP status.

## B4. `lib/repos/authRepo.js` — DATA (one small addition)

**Added:** `listAdminProfileIds(branchId)` — the ids of the branch's admins.
Leaves needs it to alert the office when requests arrive or get cancelled. A
query about `profiles` belongs to authRepo per the project's ownership rules;
leaves never queries profiles directly for this.

---

## B5. The API routes — LOGIC (the only write doors)

Every route has the same skeleton (the project's standard): first line
`requireActiveApiSession(request)` (session + the epoch kill-switch), then
`requireRole(...)`, then input validation, then the repo, then
`{ ok, data | error }`. Errors named `AuthError`/`LeaveError`/`NotifyError`
are answered with their own status and message; anything unexpected is logged
server-side and answered with a safe generic 500.

### `app/api/leaves/my/route.js` — GET (teacher, bus, admin)
**Imports:** auth helpers, guard, `getMyLeaveAccount` + `listMyLeaves`.
**Serves:** the signed-in person's balances + full history to their screen.
404 "no leave account" for a staff profile without one (defensive; parents
are stopped by the role gate before any query runs).

### `app/api/leaves/apply/route.js` — POST (teacher, bus, admin)
**Imports:** guard + auth, `createNotification` (feature 09), the shared
constants (validation + counting), `listAdminProfileIds`, `applyLeave`.
**What it does:** validates EVERYTHING before touching the database — date
format, end ≥ start, start not in the past (IST), half-day only for a single
day, bucket and reason from the whitelists, description ≤ 500 chars. Then it
RECOMPUTES the day count with the shared counter (the browser's preview is
never trusted), rejects zero-day (Sunday-only) ranges, and calls the repo's
transaction. After the write succeeds it sends two `important` notifications:
a confirmation to the applicant, and an alert to every branch admin (minus an
admin applicant, who would otherwise be told about their own action twice).

### `app/api/leaves/[id]/action/route.js` — PUT (owner cancel; admin approve/reject)
**Imports:** guard + auth, `createNotification`, formatters,
`listAdminProfileIds`, `cancelLeave` + `actOnLeave`.
**What it does:** one door for every state change of one request. The id is
awaited from `params` (a Promise in Next 16) and must be digits-only. The
`action` field picks the path: `cancel` → owner rules in the repo, then
admins are told; `approve`/`reject` → `requireRole(admin)` first, then the
repo's locked status flip, then the applicant is told (with their dates, and
a link to THEIR role's leaves page). Unknown actions get 400.

### `app/api/leaves/queue/route.js` — GET (admin)
**Imports:** guard + auth, `isDateString`, the three admin read repos.
**Serves:** the pending queue + the on-leave-today list, always; when
`?from=&to=` are present and valid, also the range history (any status).
Range windows wider than 366 days are rejected — a range filter is a mistake
guard, not a data dump. `Promise.all` runs the two base reads in parallel.

### `app/api/leaves/approve-all/route.js` — POST (admin)
**Imports:** guard + auth, `createNotification`, formatters, `approveAll`.
**What it does:** approves every pending request in the branch with one SQL
statement, then sends one personalised `important` notification per approved
request. Returns how many were approved.

### `app/api/leaves/assign/route.js` — GET + POST (admin)
**Imports:** guard + auth, the assign limits + type whitelist from constants,
`createNotification`, `listStaffAccounts` + `assignLeaves`.
**GET serves:** the staff checklist (names, roles, current balances) for the
Assign modal. **POST:** validates a non-empty deduplicated id list (positive
integers only), a whole-number amount 1–30, and a whitelisted bucket; credits
the chosen wallet of everyone selected; notifies each person actually
updated. Returns the real update count (foreign-branch ids are silently
dropped by the repo, never credited).

### `app/api/leaves/reset/route.js` — POST (admin)
**Imports:** guard + auth, `createNotification`, `resetLeaveYear`.
**What it does:** the year reset. The body must contain an explicit
`{ confirm: true }` — the browser's dialog is the human check, this flag is
the server-side proof of intent, so a stray scripted POST cannot wipe
balances. Zeroes every casual wallet in the branch, leaves earned untouched,
and notifies every affected account.

---

## B6. The pages — UI (server-rendered)

### `app/leaves/teacher/page.js` and `app/leaves/bus/page.js`
**Imports:** `requireActiveSession` (the kill-switch gate), `todayIst`, the
two self-service repo reads, and the shared `MyLeaves` component.
**What they do:** almost nothing — and that is the design. They enforce the
session, read the signed-in person's account and history straight from the
repo (server components may READ; only WRITES must go through the API), and
hand everything to `MyLeaves`. The only difference between the two files is
the back-link target (`/teacher` vs `/bus`). The teacher/bus split exists
because proxy.js gates the two URLs to different roles — but the screen
itself is shared, so the apply flow exists in exactly one place.
**Edge case:** if the profile has no leave account, `MyLeaves` shows a
friendly "contact the office" card instead of the form.

### `app/leaves/admin/page.js`
**Imports:** `requireActiveSession`; the constants (`todayIst`, formatters,
`isDateString`, status styles); six repo reads; `BackLink` and the five
leaves components (`MyLeaves`, `LeaveActionButtons`, `ApproveAllButton`,
`AssignLeavesModal`, `ResetYearButton`).
**What it serves, top to bottom:**
1. **On Leave Today** — count + names (from `getOnLeaveToday`).
2. **Pending Requests** — the queue table with per-row Approve/Reject and the
   Approve All button (rendered only when the queue is non-empty).
3. **Filter by Dates** — a plain HTML `GET` form: the chosen dates go into
   the URL (`/leaves/admin?from=...&to=...`), the page re-renders on the
   server, and the matching rows (any status) appear. No client JavaScript
   for filtering at all — cheap phones stay fast, and the URL is shareable.
4. **Admin Tools** — the Assign Leaves modal and the Reset Year button.
5. **My Leave Account** — the admin's own balances/apply/history, rendered by
   the SAME `MyLeaves` component (its `embedded` mode drops the back link and
   shrinks the heading). An admin's own request lands in this page's queue —
   a deliberate temporary state until the planned super-admin role exists
   (see the decisions file).

---

## B7. The components — UI (`components/leaves/`)

### `LeaveSummaryCards.js` — server, presentational
**Imports:** `formatDays` from the shared constants.
**Imported by:** `MyLeaves.js`.
**Serves:** the two wallet cards — Casual ("resets every year") and Earned
("carries forward") — big serif balance, "used X of Y" caption. The prompt's
three cards (total/used/balance) became two wallet cards because the two
wallets behave differently at year end; the caption carries the warning.

### `MyLeaves.js` — server, the shared self-service screen
**Imports:** `BackLink` (feature 09's shared component), `ApplyLeaveForm`,
`CancelLeaveButton`, `LeaveSummaryCards`, the formatters + status styles from
constants.
**Imported by:** all three leaves pages.
**Serves:** breadcrumb + heading (or compact heading when embedded), the
cards, the apply card, and the history table. Row tinting: green approved,
red rejected, neutral pending, quieted cancelled. The Cancel button is
RENDERED only where cancelling is already legal (pending + starts in the
future) — and the server still re-checks, because hidden buttons stop nobody.

### `ApplyLeaveForm.js` — client, the busiest piece of UI
**Imports:** React state, the router, and the shared constants.
**Serves:** the form, in the owner's chosen order: leave type → reason →
description → date pickers. The Full/First-half/Second-half chooser appears
only when start = end. The live "Total days: N" preview uses the same
`countLeaveDays` the server charges with. The submit button disables itself
with "Not enough leave balance" when the preview exceeds the chosen wallet.
On success the form resets and `router.refresh()` re-renders the page with
fresh server data (new history row, new balances) — no manual state juggling.
The end date auto-follows the start date forward so the range can never be
inverted by accident.

### `CancelLeaveButton.js` — client
**Imports:** React state, router.
**Serves:** one button per cancellable history row. Confirms with exact
consequence text ("The days will be returned to your balance"), calls
`PUT /api/leaves/[id]/action {action:"cancel"}`, refreshes. Errors show
inline under the button.

### `LeaveActionButtons.js` — client (admin queue)
**Imports:** React state, router.
**Serves:** Approve + Reject per pending row. The confirmation names the
person and dates, and the reject variant says the days go back. Calls the
same `[id]/action` route as cancel, with the admin actions.

### `ApproveAllButton.js` — client (admin)
**Serves:** one bulk-approve button, rendered only when the queue has rows.
The confirm dialog states the exact count. Calls `POST /api/leaves/approve-all`.

### `AssignLeavesModal.js` — client (admin)
**Imports:** React state, router, the assign limits + type options + day
formatter from constants.
**Serves:** the Assign Leaves modal: the staff list is fetched once when the
modal opens (GET `/api/leaves/assign`), a search box filters it in the
browser, a Select-All box covers everyone visible, a bucket picker chooses
casual or earned, and the amount is whole days 1–30. The confirmation states
exactly what will happen ("Add 5 casual leave(s) to 3 selected people...").
Each row shows the person's current wallet totals so the admin credits with
context, not blind.

### `ResetYearButton.js` — client (admin)
**Serves:** the most dangerous button in the feature. A danger-styled button,
a confirmation that spells out the consequence in plain words
("Every CASUAL balance becomes 0. EARNED balances carry forward
unchanged..."), then `POST /api/leaves/reset {confirm:true}`, then a success
line telling the admin to credit the new quota via Assign Leaves.

---

## B8. Existing files this feature touched

### `proxy.js` (edited)
Added three rows to `ROLE_PREFIXES`: `/leaves/teacher` → teacher,
`/leaves/bus` → bus, `/leaves/admin` → admin. Strict isolation: any signed-in
role opening another role's leaves URL is bounced to their own home
(verified: teacher → `/leaves/admin` landed on `/teacher`).

### `app/teacher/page.js`, `app/admin/page.js`, `app/bus/page.js` (edited)
Each stub home page gained one link card to its leaves page. Nothing else on
those pages changed.

### How notifications physically reach the phone (feature 09 machinery)
The leaves routes never touch push themselves. They call
`createNotification()` (feature 09's `lib/notify.js`), which writes the bell
rows in a transaction and then — because leaves send with priority
`important`, which is in `PUSH_PRIORITIES` — fires `sendPushToProfiles()`
(feature 09's `lib/push.js`) without awaiting it. Push reads
`device_tokens`, posts an encrypted payload to each browser's push-service
endpoint signed with the VAPID keys, prunes tokens the service reports dead
(404/410), and never throws. The bell rows are committed BEFORE push is
attempted, so a dead push service can never eat a message.
**For a phone to buzz, that device must have the app installed (or added to
the home screen) and notifications allowed** — the bell-with-slash button in
the header does that one-time setup. That setup is Feature 09's and is
unchanged by this feature.

---

# PART C — THE JOURNEYS, STEP BY STEP

## C1. A teacher applies (and everyone's phone buzzes)

1. Teacher opens `/teacher`, taps the LEAVES card → `/leaves/teacher`.
2. The page (server) checks the session + kill switch, reads their wallets
   and history, renders `MyLeaves`.
3. They pick Earned → Health → "Dental" → Fri 21st to Mon 24th. The form
   instantly shows "Total days: 3 (Sundays are not counted)".
4. Submit → `POST /api/leaves/apply` → the route re-validates, recounts
   (still 3), and the repo, in ONE transaction: locks their wallet row,
   checks balance, checks overlap, inserts the pending request, deducts 3.
5. Two notifications are written and pushed: "Leave request submitted" to the
   teacher, "Leave request received — Anil applied for 3 earned day(s)" to
   the admin. Phones buzz because the priority is `important`.
6. The page refreshes: balance down by 3, new pending row in the history.

## C2. The admin reviews

1. Admin opens `/admin` → LEAVES card → `/leaves/admin`. The request is in
   PENDING REQUESTS (oldest first).
2. They click Approve → confirm dialog names the teacher and dates →
   `PUT /api/leaves/10/action {action:"approve"}` → the repo locks the row,
   flips the status, stamps `reviewed_by/at` (NO balance change — already
   deducted) → the teacher's phone buzzes "Leave approved".
3. Had they clicked Reject: same flow, plus the 3 days are refunded to the
   earned wallet inside the same transaction, and the teacher's history row
   turns red.

## C3. The teacher cancels

The Cancel button exists only on pending rows that start in the future.
Click → confirm → `PUT ... {action:"cancel"}` → the repo re-checks all three
rules on the server, marks the row `cancelled`, refunds the wallet, and the
admins' phones buzz "Leave request cancelled".

## C4. Year end

Admin clicks **Reset leave year** → the dialog spells out the consequence →
every casual wallet becomes 0, earned wallets carry forward, everyone is
notified. Then the admin opens **Assign leaves**, selects all (or searches
individuals), picks Casual, enters the new quota, confirms — everyone's
casual wallet is topped up and everyone is notified.

---

# PART D — HOW TO VERIFY ANY OF THIS

- Health: `GET /api/health` → `{"ok":true,"students":400}`.
- Teacher: login `9000000101` / `Pass@123` → `/leaves/teacher` — balances,
  apply form, tinted history.
- Admin: login `9000000001` / `Pass@123` → `/leaves/admin` — queue, today
  widget, date filter, assign modal, reset button, own account at the bottom.
- Bus: login `9000000021` / `Pass@123` → `/leaves/bus`.
- Isolation: open `/leaves/admin` as a teacher → you land back on `/teacher`.
- Push: with notifications allowed on a device, any leaves event produces a
  phone buzz AND a bell row with priority `important`.
