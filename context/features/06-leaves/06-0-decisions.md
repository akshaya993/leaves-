# Feature 06 — Leaves — Decisions

Status: **DONE — fully tested 2026-08-13** (build clean, all flows verified live).
Branch: built on `small-turn`. Read this before touching leaves, the
`staff_details` table, or the `/leaves/*` routes.

Sections 1–7 are the RULES. Section 8 is what this feature owes later features.
Section 9 is the test evidence.

---

## 0. Priority

If anything below conflicts with `06-LEAVES-master-prompts (1).md`, THIS FILE
WINS. The prompt file predates the frozen schema and several decisions were
changed with the product owner during planning.

---

## 1. Database — migration 004, and why it exists at all

`db/schema.sql` stayed frozen. `db/seed.sql` was NOT edited. One approved
migration was added: **`db/migrations/004_leaves.sql`**, safe to re-run.

The prompt file's Prompt 0 ("complete the leave tables") was **skipped as
obsolete** — `leave_requests` and `staff_details` already existed in the frozen
schema. But the owner's answers during planning required four things the schema
could not express:

| Requirement (owner decision) | What 004 changed |
| --- | --- |
| Two leave types with different year-end behaviour | `staff_details` gained `casual_total/casual_used` (resettable) and `earned_total/earned_used` (carries forward). Old `total_annual_leaves`/`used_leaves` were copied into the casual bucket, then dropped (one value, one place). |
| Half-day leaves (balances like 7.5) | All four counters are `NUMERIC(5,1)`; `leave_requests.total_days` became `NUMERIC(4,1)`; `half_day TEXT CHECK ('first','second')` added, NULL = full day. A CHECK (`leave_requests_half_day_shape`) forces half-day rows to be single-day 0.5. |
| Teacher can cancel, history must survive | status CHECK now allows `'cancelled'`. |
| Refunds must return to the right bucket | `leave_requests.leave_type` records which bucket paid. DEFAULT 'casual' backfilled the seed rows correctly. |
| Bus drivers and the admin also apply | `staff_details` rows inserted for the 2 bus + 1 admin accounts. Employee ids stay NULL (Feature 11 owns employee records). |

**Defaults are 12 casual + 8 earned = 20 days/year** (owner's choice). These
defaults apply to future staff rows too (admissions/feature 11).

Verified after applying: 23 staff accounts; teacher 9000000101 kept her
`casual_used = 2` from the seeded July leave.

---

## 2. The counting rule (locked with the owner)

- Days are counted **inclusive** of start and end.
- **Sundays are never counted.** Every other day counts — holidays included.
- A teacher who wants a Saturday holiday off applies around it (Friday once,
  Monday once). `school_calendar` is deliberately NOT consulted; coupling
  leaves to it was explicitly rejected to keep this feature small. This is the
  one place the feature differs from what the prompt file hinted at.
- The counter lives in `lib/leaveConstants.js` (`countLeaveDays`), shared by
  the browser (live preview) and the server (authoritative charge). The
  browser's number is never trusted; the route recomputes it.
- A range containing zero countable days (Sunday-only) is rejected with a
  clear message.

## 3. Balance and money-style rules

- Balance = `total - used`, ALWAYS derived, never stored.
- **Deduct-on-apply**: days leave the balance the moment the request is
  created (prevents overbooking while pending). **Refund on reject AND on
  cancel**, always to the bucket recorded in `leave_type`, always inside the
  same transaction, always with the `staff_details` row locked `FOR UPDATE`
  (double-clicks serialise instead of double-charging).
- **Overlap rule**: a new request that touches any pending/approved request of
  the same person is rejected: "These dates overlap an existing leave
  request…". Two half-days on the same date are also blocked.
- **No backdating**: `start_date` must be today (IST) or later.
- **Cancel rule**: only the owner, only while `pending`, only when
  `start_date > CURRENT_DATE` (the database clock decides, same convention as
  the OTP cooldown). An Aug 20 leave is cancellable up to Aug 19.
- Approving a request whose dates are already past is allowed (queue cleanup).

## 4. Admin tools

- **Queue** = pending requests, oldest first (fair review order).
- **On Leave Today** = `status='approved' AND CURRENT_DATE BETWEEN start AND
  end`. **Feature 01 (attendance) must reuse `getOnLeaveToday()` from
  `leaveRepo.js`** for its "Teachers on Leave" widget — one query, two
  screens. Do not rewrite it.
- **Filter by dates** = custom from/to window chosen by the admin (the
  prompt's fixed Today/Week/Month buttons were replaced at the owner's
  request). Shows ALL statuses — this is also the "who applied and when"
  history view. Implemented as a plain GET form: the URL carries the filter,
  zero client JS. Windows wider than 366 days are rejected.
- **Assign Leaves** = ADDITIVE credit (`total += amount`) to the chosen
  bucket, whole numbers 1–30, to searched individuals or everyone ("Select
  All"). Never a reset. Branch scoping rides a profiles subquery, so a
  foreign-branch id is silently ignored.
- **Reset leave year** = casual buckets to 0 for the whole branch; earned
  untouched (that IS the carry-forward). The new year's casual quota is then
  credited via Assign Leaves — the two actions are deliberately separate
  buttons. The API demands an explicit `{ confirm: true }` body, so a stray
  scripted POST cannot wipe balances.

## 5. Notifications (locked: "each user should be notified in this feature")

All go through `lib/notify.js` (`createNotification`), `source: 'leaves'`
(already in the DB CHECK from migration 003), `kind: 'notice'`, priority
**`important`** — changed from `standard` on the owner's request (2026-08-13):
standard never leaves the bell, and the rule for leaves is "each account
should be notified as a mobile notification when leaves are applied,
approved, rejected — anything related to leaves". `important` is inside
`PUSH_PRIORITIES` in `lib/notify.js`, so every leaves event below ALSO fires
web-push to every subscribed device of the recipients. Verified live: a test
apply + approve produced `important` rows AND pruned two dead device tokens
(the push service answered 404/410 for them), proving the push pipeline ran.

| Event | Who is notified |
| --- | --- |
| Apply | the applicant (confirmation) + every branch admin (except an admin applicant) |
| Approve / reject (single or approve-all) | the applicant, with their dates |
| Cancel | every branch admin (except the canceller) |
| Assign | every person actually credited |
| Reset | every affected account |

`linkUrl` points at the recipient's own leaves page
(`/leaves/teacher|/leaves/bus|/leaves/admin`). No audit rows: leaves are not
money or marks, and `reviewed_by`/`reviewed_at` on the row already provide the
trail (owner decision C2).

## 6. Architecture and security

- `lib/leaveConstants.js` — zero imports, shared browser/server (same pattern
  as `notificationConstants.js`). Holds the option lists, the day counter,
  IST-today, date/day formatters and the status pill colours.
- `lib/repos/leaveRepo.js` — ALL leaves SQL. Bucket names from the browser are
  mapped to column names through a fixed whitelist (`usedColumn`/
  `totalColumn`), never interpolated raw.
- `lib/repos/authRepo.js` gained ONE function: `listAdminProfileIds(branchId)`
  (a profiles query belongs to authRepo, per the ownership rules).
- 7 routes, all `requireActiveApiSession()` first line, `requireRole` second,
  `{ok, data|error}` envelope. `PUT /api/leaves/[id]/action` handles
  approve/reject (admin) and cancel (owner) — one route, the role check picks
  the branch. The "Approve All" route (`POST /api/leaves/approve-all`) was
  missing from the prompt file's manifest and was added with the owner's
  approval.
- `proxy.js` gained three gates: `/leaves/teacher` → teacher,
  `/leaves/bus` → bus, `/leaves/admin` → admin. Strict isolation: a teacher
  opening `/leaves/admin` bounces to their own home (verified).
- One shared `components/leaves/MyLeaves.js` renders the teacher page, the bus
  page, and (embedded) the admin's own account section — the apply flow exists
  exactly once.
- Dashboard stub pages (`/teacher`, `/admin`, `/bus`) each gained one link
  card to their leaves page.

## 7. UI decisions

- Summary cards: two (Casual / Earned), big balance number, caption shows
  "used X of Y" plus the year-end behaviour of the bucket. The prompt asked
  for three cards (Total/Used/Balance); two buckets made two bucket-cards
  clearer.
- History rows are tinted: green approved, red rejected, neutral pending,
  quieted cancelled (the prompt's colouring, extended to the new status).
- Confirmation dialogs use the native `window.confirm` with exact consequence
  text (cancel / approve / reject / approve-all / assign / reset). A styled
  serif confirm component is a deliberate later polish, applied app-wide, not
  per-feature.
- Half-day selector (Full / First half / Second half) appears only when
  start = end.

---

## 8. What feature 06 owes later features

1. **Super admin** (owner's plan, NOT built): a cross-branch role that would
   approve admins' leave and manage multiple branches. Today an admin's own
   request lands in their own queue (self-review), which is honest for one
   admin but must move to the super admin when that role exists.
2. **Attendance integration (feature 01)**: approving a leave does NOT write
   `staff_attendance` 'on_leave' rows — that table belongs to feature 01,
   which isn't built. When 01 is built, reuse `getOnLeaveToday()` and decide
   then whether approval should also mark attendance.
3. **Year-end forwarding & history policy** (owner deciding later): how earned
   balances roll forward numerically, and whether old `leave_requests` history
   is archived/deleted. History currently shows everything; there is no
   academic-year filter anywhere in this feature.
4. **Future staff accounts** (features 08/11): when a new teacher/admin/bus
   profile is created, it needs a `staff_details` row (defaults give 12+8).
   The assign modal only lists people who already have one.

## 9. Test evidence (all live, 2026-08-13)

- Migration 004 applied; re-run safe; 23 staff accounts; teacher 1's used=2
  carried into casual.
- Apply: Fri→Mon counted as 3 (Sunday excluded); half-day charged 0.5 to the
  chosen bucket; balances derived correctly after each step.
- Rejections verified: overlapping dates (400), past start (400), Sunday-only
  range (400), insufficient balance (400), half-day across two dates (400).
- Reject refunds (casual used 5→2); approve does not re-deduct; cancel refunds
  and keeps the row as 'cancelled'; cancelling an approved request → 400;
  teacher calling approve → 403; parent → 403 on every leaves route.
- Admin: queue, on-leave-today, custom range (all statuses), approve-all
  (count + per-person notifications), assign (earned +2 to one teacher;
  12 casual to all 23 as post-test restore), reset with and without confirm
  (400 then 23 reset, earned untouched).
- Notifications landed in the right bells for every event above.
- Pages render: /leaves/teacher, /leaves/bus, /leaves/admin (all sections),
  range filter via URL; cross-role page access bounces home; dashboard link
  cards present on all three role stubs.
- `npm run build` clean (38 routes); `/api/health` → `{"ok":true,"students":400}`.
