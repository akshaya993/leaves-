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
CREATE TABLE leave_requests (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days SMALLINT NOT NULL,             -- computed once at apply time
  reason_type TEXT NOT NULL CHECK (reason_type IN ('casual','health','emergency')),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by BIGINT REFERENCES profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- This feature UPDATES used_leaves only (deduct on apply, refund on reject).
CREATE TABLE staff_details (
  profile_id BIGINT PRIMARY KEY REFERENCES profiles(id),
  employee_id TEXT UNIQUE,
  core_subject_id BIGINT REFERENCES subjects(id),
  total_annual_leaves SMALLINT NOT NULL DEFAULT 12,
  used_leaves SMALLINT NOT NULL DEFAULT 0
);
```

Invariants: leave balance = total_annual_leaves - used_leaves, ALWAYS derived,
never stored. Deduct used_leaves when the request is CREATED, refund it if
rejected — both inside the same transaction as the leave_requests write.

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `profiles(id, branch_id, role[admin|teacher|parent|bus], full_name, phone_number, ...)`
- `school_calendar(branch_id, date, is_working_day)` — composite PK (branch_id, date)
- `staff_attendance(id, teacher_id, date, clock_in, clock_out, status)` — approving
  a leave may write status 'on_leave' rows; coordinate with Feature 01's repo.
- Notifications via `lib/notify.js` only.

---

# FEATURE 06 — LEAVE MANAGEMENT (Master Prompt File)

**How to use:** Copy ONE prompt at a time, in order (0 → 4). Same stack: Next.js + PostgreSQL + raw `pg`. Reuses `lib/db.js`, `lib/auth.js`; the `leave_requests` and `staff_details` tables were partially defined in Feature 01 Prompt 0.

**Files this feature will create:**

```
school-app/
├── db/schema.sql                          (Prompt 0 — completes leave tables)
├── lib/repos/leaveRepo.js                 (Prompts 2, 4)
├── components/leaves/LeaveSummaryCards.js (Prompt 1)
├── app/leaves/teacher/page.js             (Prompt 1)
├── app/leaves/admin/page.js               (Prompt 3)
└── app/api/leaves/
    ├── my/route.js                        (Prompt 2)
    ├── apply/route.js                     (Prompt 2)
    ├── queue/route.js                     (Prompt 4)
    ├── [id]/action/route.js               (Prompt 4)
    └── assign/route.js                    (Prompt 4)
```

---

## PROMPT 0 — Leave Schema Completion

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js + PostgreSQL school app. In `db/schema.sql`:
> 1. Ensure `staff_details(profile_id PK → profiles, core_subject_id, total_annual_leaves INT DEFAULT 0, used_leaves INT DEFAULT 0, performance_rating)` exists. Balance is ALWAYS derived: `total_annual_leaves - used_leaves` — never stored separately (a stored balance drifts out of sync).
> 2. Alter `leave_requests` to include: `total_days INT`, `status CHECK (status IN ('pending','approved','rejected')) DEFAULT 'pending'`, `reviewed_by → profiles`, `reviewed_at TIMESTAMPTZ`. Index on `(branch_id, status, start_date)`.
>
> *Confirmation: One source of truth for balances and an audited approval trail.*

---

## PROMPT 1 — Teacher Leave UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. Build ONLY the UI (mock data). Teacher lands here by clicking "Leave Management" on the teacher dashboard; include a back button.
>
> 1. **Create `components/leaves/LeaveSummaryCards.js`:** three cards — "Total Leaves", "Applied/Used", "Balance Available".
> 2. **Create `app/leaves/teacher/page.js`:**
>    - Top: the summary cards.
>    - "Apply Leave" button opening a form: Start Date + End Date pickers (same date allowed = 1 day), auto-calculated "Total days: N" preview, "Reason Type" dropdown (Casual, Health, Emergency), Description textarea, Submit.
>    - Client-side guard: requested days must be ≤ current balance; otherwise disable submit with "Not enough leave balance".
>    - Below: "Leave History" table (current academic year): Dates, Days, Reason, Description, Status — **entire row tinted light green when Approved, light red when Rejected**, neutral when Pending.
>
> *Confirmation: Teacher sees balance, applies in one form, and instantly recognizes approvals by row color.*

---

## PROMPT 2 — Teacher Leave Backend

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** teacher leave UI, leave tables.
>
> 1. **Create `lib/repos/leaveRepo.js`:**
>    - `getMyLeaveSummary(profileId)` — totals + derived balance + history for the academic year.
>    - `applyLeave(profileId, startDate, endDate, reasonType, description)` — in ONE transaction: lock `staff_details` with `FOR UPDATE`; compute `total_days` (inclusive date diff); reject if total_days > (total_annual_leaves − used_leaves); INSERT the request as 'pending'; **immediately `used_leaves += total_days`** (deduct-on-apply prevents overbooking while pending).
> 2. **Create `app/api/leaves/my/route.js`** (GET, teacher) and **`app/api/leaves/apply/route.js`** (POST, teacher — validate dates: start ≤ end, not in the past).
>
> *Confirmation: Deduct-on-apply with row locking makes it impossible to overbook leaves, even with double-clicks.*

---

## PROMPT 3 — Admin Leave UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. **Exists:** teacher leave pages. Build ONLY the UI (mock data).
>
> **Create `app/leaves/admin/page.js`:**
> 1. **Pending Requests** section: table of pending leave requests (Teacher, Dates, Days, Reason, Description) with per-row "Approve" / "Reject" buttons AND an "Approve All" button (with confirmation pop-up).
> 2. **On Leave Today** widget: list of teachers on approved leave today, with a count.
> 3. **This Week** section: toggle filter "Today | This Week | This Month" showing approved+pending leaves in that window.
> 4. **Assign Leaves** button opening a modal: scrollable employee checklist with a "Select All" checkbox, a "Number of Leaves to Assign" input, and an "Update Leave Balances" button (confirmation pop-up).
>
> *Confirmation: Admin approves individually or in bulk, sees exactly who is out today/this week, and credits annual leaves to all staff in two clicks.*

---

## PROMPT 4 — Admin Leave Backend

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** `lib/repos/leaveRepo.js`, admin leave UI.
>
> **Add to `lib/repos/leaveRepo.js`:**
> 1. `getQueue(branchId, range)` — pending requests + approved leaves for today/week/month windows.
> 2. `actOnLeave(leaveId, adminId, action)` — ONE transaction: lock the request row; only 'pending' rows can be acted on. **Approve:** set status, reviewed_by, reviewed_at (leaves already deducted at apply time — do NOT deduct again). **Reject:** set status AND refund `used_leaves -= total_days` on `staff_details`.
> 3. `approveAll(branchId, adminId)` — single UPDATE for all pending requests of the branch.
> 4. `assignLeaves(profileIds[], amount)` — one UPDATE … WHERE profile_id = ANY($1) adding `amount` to `total_annual_leaves`.
> 5. `getOnLeaveToday(branchId)` — approved AND CURRENT_DATE BETWEEN start_date AND end_date (this also feeds the Attendance admin dashboard's "Teachers on Leave" widget from Feature 01).
>
> **Create routes (admin only, branch scoped):** `app/api/leaves/queue/route.js` (GET), `app/api/leaves/[id]/action/route.js` (PUT `{action:'approve'|'reject'}`), `app/api/leaves/assign/route.js` (POST `{profileIds, amount}`).
>
> *Confirmation: Approve = status flip only; Reject = automatic refund; bulk operations are single SQL statements.*

---

## NOTES — decisions & corrections

1. **Your deduct-on-apply + refund-on-reject logic is correct and kept** — it's the standard anti-overbooking pattern. I added row locking so double-submits can't corrupt balances.
2. **Waste removed:** a separate stored "balance" column. Balance = total − used, always derived, never out of sync.
3. **Added:** `reviewed_by`/`reviewed_at` — when a teacher disputes a rejection you need to know who rejected and when.
4. **Added:** "Approve All" confirmation pop-up — bulk mutations always confirm first.
5. **Reuse:** "On Leave Today" powers both this page and the Attendance admin Staff tab — one repo function, two screens.
