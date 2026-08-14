# Feature 06 — Leaves — File Guide

What every file in this feature does, what it imports, and how it works.
Plain English first, technical detail second. Read this together with
`06-0-decisions.md` (the WHY) before changing anything.

---

## 1. The database piece

### `db/migrations/004_leaves.sql`
**Plain English:** the one-time upgrade that gave every staff member two leave
wallets instead of one — a "casual" wallet (emptied every year when the admin
resets) and an "earned" wallet (kept forever). It also let requests be half
days, added a "cancelled" status, and made every request remember which wallet
paid for it, so refunds go back to the right place.
**Technical:** guarded `ALTER`s + one `INSERT ... SELECT` (bus/admin accounts).
Re-runnable. Applied with psql. Never edit after it has run in production.

---

## 2. The shared brain (`lib/`)

### `lib/leaveConstants.js`
**Imports:** nothing (that is the point — the browser may import it too).
**Plain English:** the rulebook both sides share: the lists of leave types,
reasons and half-day options; the day counter (counts every day except
Sundays, both ends included; a half day is 0.5); "today" in IST; and the
formatters that turn `2026-08-20` into `20 Aug 2026` and `2.0` into `2`.
**Key exports:** `LEAVE_TYPES`, `REASON_TYPES`, `HALF_DAY_OPTIONS`,
`LEAVE_STATUS_STYLES`, `DESCRIPTION_MAX`, `ASSIGN_MIN/MAX`, `todayIst()`,
`isDateString()`, `countLeaveDays(start, end, halfDay)`, `formatDays()`,
`formatDate()`, `formatDateRange()`.

### `lib/repos/leaveRepo.js`
**Imports:** `query`, `withTransaction` from `@/lib/db`.
**Plain English:** every leave-related database question and write lives here
and nowhere else. The sensitive writes (apply, cancel, approve/reject) run
inside transactions and lock the person's balance row first, so two clicks at
the same moment cannot double-spend days.
**Exports:** `LeaveError` · `getMyLeaveAccount(profileId)` ·
`listMyLeaves(profileId)` · `applyLeave({...})` · `cancelLeave(leaveId,
profileId)` · `getPendingQueue(branchId)` · `getOnLeaveToday(branchId)` ·
`getLeavesInRange(branchId, from, to)` · `actOnLeave({leaveId, adminId,
action, branchId})` · `approveAll(branchId, adminId)` ·
`listStaffAccounts(branchId)` · `assignLeaves({branchId, profileIds, amount,
leaveType})` · `resetLeaveYear(branchId)`.
**Note:** `pg` returns BIGINT/NUMERIC as strings; every row leaving this file
is normalised to real numbers (`normalizeRequest`).

### `lib/repos/authRepo.js` (one function added)
**Added:** `listAdminProfileIds(branchId)` — the ids of the branch's admins,
used to alert the office when requests arrive or get cancelled. A profiles
query belongs to authRepo per the project's ownership rules.

---

## 3. The API routes (`app/api/leaves/`)

Every route: session + kill-switch via `requireActiveApiSession()` →
`requireRole(...)` → validate input → call the repo → answer
`{ ok: true, data }` or `{ ok: false, error }`. Branch always comes from the
session, never from the request.

| Route | Method + role | What it does |
| --- | --- | --- |
| `my/route.js` | GET — teacher/bus/admin | my balances (derived) + my full history |
| `apply/route.js` | POST — teacher/bus/admin | validates dates/bucket/reason, recomputes the day count, deducts in a transaction, notifies applicant + admins |
| `[id]/action/route.js` | PUT — `approve`/`reject` = admin; `cancel` = owner | status change (+ refund on reject/cancel), notifies the other side |
| `queue/route.js` | GET — admin | pending queue + on-leave-today; with `?from=&to=` adds the custom-range history (all statuses) |
| `approve-all/route.js` | POST — admin | approves every pending request in one statement; notifies each applicant |
| `assign/route.js` | GET — admin | staff checklist with balances · POST — admin: adds whole days to the chosen bucket of the selected people, notifies them |
| `reset/route.js` | POST — admin | needs `{confirm:true}`; zeroes every casual bucket, earned untouched, notifies everyone |

---

## 4. The screens (`app/leaves/`)

| Page | Role gate (proxy.js) | What it renders |
| --- | --- | --- |
| `leaves/teacher/page.js` | teacher | the shared `MyLeaves` component with the teacher's data |
| `leaves/bus/page.js` | bus | the same component with the driver's data |
| `leaves/admin/page.js` | admin | On-Leave-Today widget · pending queue (per-row buttons + Approve All) · date-range filter (plain GET form) · admin tools (Assign modal + Reset button) · the admin's own `MyLeaves` embedded |

Pages READ via repos directly (allowed for server components); every WRITE
goes through the API routes above.

---

## 5. The components (`components/leaves/`)

| Component | Type | Job |
| --- | --- | --- |
| `LeaveSummaryCards.js` | server | two cards: casual balance (resets yearly) and earned balance (carries forward), each with "used X of Y" |
| `MyLeaves.js` | server | the whole self-service screen (cards + apply form + history table with status-tinted rows + cancel buttons). Shared by teacher page, bus page, and the admin page (`embedded` mode) |
| `ApplyLeaveForm.js` | client | the apply form: leave type → reason → description → date pickers; half-day choice appears for single-day requests; live day preview and balance guard use the shared counter |
| `CancelLeaveButton.js` | client | owner-cancel with a confirmation; the server re-checks the rules |
| `LeaveActionButtons.js` | client | admin per-row approve/reject with confirmations |
| `ApproveAllButton.js` | client | bulk approve with confirmation |
| `AssignLeavesModal.js` | client | search box + checklist + Select All + bucket picker + whole-day amount + confirmation |
| `ResetYearButton.js` | client | the year reset with an explicit confirmation |

Client components call the API routes with `fetch` and then
`router.refresh()`, so the server-rendered page re-reads fresh data. None of
them import anything that reaches `lib/db.js` — the shared vocabulary comes
from `lib/leaveConstants.js`, which imports nothing.

---

## 6. Files this feature touched but does not own

- `proxy.js` — three new rows in `ROLE_PREFIXES` (`/leaves/teacher`,
  `/leaves/bus`, `/leaves/admin`).
- `app/teacher/page.js`, `app/admin/page.js`, `app/bus/page.js` — one link
  card each to their leaves page.
- `lib/repos/authRepo.js` — `listAdminProfileIds()`.

Nothing else existing was modified. No other feature's data or behaviour
changed.
