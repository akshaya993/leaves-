// lib/repos/leaveRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR LEAVES LIVES IN THIS FILE.
//
// lib/leaveConstants.js holds the shared vocabulary (browser-safe). The API
// routes in app/api/leaves/ do session + role + input validation and call these
// functions. If you find yourself writing a leave query anywhere else, add it
// here instead.
//
// DB CONTRACT: leave_requests and staff_details already exist in db/schema.sql.
// db/migrations/004_leaves.sql added the casual/earned buckets, leave_type,
// half_day and the 'cancelled' status. NO DDL IN THIS FILE.
//
// THE MONEY-STYLE RULES (same discipline as fees):
//   - Balance is ALWAYS total - used, derived, never stored.
//   - Deduct on apply, refund on reject AND on cancel, always inside the same
//     transaction as the status write, with the staff_details row locked
//     FOR UPDATE so two simultaneous requests cannot corrupt the balance.
//   - The refund always returns to the bucket recorded in leave_type.
// -----------------------------------------------------------------------------

import { query, withTransaction } from "@/lib/db";

/**
 * Thrown when the CALLER got something wrong - bad input, not allowed, or a
 * state conflict (already reviewed, too late to cancel). Shaped like AuthError
 * and NotifyError (same `name` and `status` fields) so a route can catch all
 * of them in one branch.
 */
export class LeaveError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "LeaveError";
    this.status = status;
  }
}

// Bucket names arrive from the browser; column names NEVER do. These two
// whitelists are the only place a bucket turns into a column, so a crafted
// leaveType like "casual_used; DROP TABLE" cannot reach SQL.
function usedColumn(leaveType) {
  return leaveType === "earned" ? "earned_used" : "casual_used";
}
function totalColumn(leaveType) {
  return leaveType === "earned" ? "earned_total" : "casual_total";
}

// pg returns BIGINT and NUMERIC as strings. Every public row from this file is
// normalised once, here, so routes and components always get real numbers.
function normalizeRequest(row) {
  return {
    ...row,
    id: row.id !== undefined ? Number(row.id) : undefined,
    profileId: row.profileId !== undefined ? Number(row.profileId) : undefined,
    totalDays: row.totalDays !== undefined ? Number(row.totalDays) : undefined,
  };
}

// =============================================================================
// MY LEAVES (teacher / bus / admin self-service)
// =============================================================================

/**
 * One person's leave account. Balances are derived (total - used), never
 * stored. Returns null when the profile has no staff_details row - parents
 * have none, which is exactly why the routes gate by role first.
 */
export async function getMyLeaveAccount(profileId) {
  const { rows } = await query(
    `SELECT casual_total AS "casualTotal",
            casual_used  AS "casualUsed",
            earned_total AS "earnedTotal",
            earned_used  AS "earnedUsed"
       FROM staff_details
      WHERE profile_id = $1`,
    [profileId]
  );
  const row = rows[0];
  if (!row) return null;

  const casualTotal = Number(row.casualTotal);
  const casualUsed = Number(row.casualUsed);
  const earnedTotal = Number(row.earnedTotal);
  const earnedUsed = Number(row.earnedUsed);
  return {
    casualTotal,
    casualUsed,
    casualBalance: casualTotal - casualUsed,
    earnedTotal,
    earnedUsed,
    earnedBalance: earnedTotal - earnedUsed,
  };
}

/**
 * One person's full request history, newest first. No academic-year filter:
 * the year-end carry-forward design is still open (recorded in the feature
 * decisions doc), so history simply shows everything until then.
 */
export async function listMyLeaves(profileId) {
  const { rows } = await query(
    `SELECT id,
            start_date::text AS "startDate",
            end_date::text   AS "endDate",
            total_days       AS "totalDays",
            leave_type       AS "leaveType",
            half_day         AS "halfDay",
            reason_type      AS "reasonType",
            description,
            status,
            reviewed_at      AS "reviewedAt",
            created_at       AS "createdAt"
       FROM leave_requests
      WHERE profile_id = $1
      ORDER BY id DESC`,
    [profileId]
  );
  return rows.map(normalizeRequest);
}

/**
 * Create a pending request and IMMEDIATELY deduct the days (deduct-on-apply
 * prevents overbooking while the request waits for review).
 *
 * ONE transaction, in this order:
 *   1. lock the staff_details row FOR UPDATE - a double-click or two open
 *      tabs now queue up instead of both reading the same balance
 *   2. balance check on the CHOSEN bucket
 *   3. overlap check against pending/approved requests (safe because step 1
 *      serialised every concurrent apply for this person)
 *   4. insert the request as 'pending'
 *   5. used += total_days on the chosen bucket
 */
export async function applyLeave({
  profileId,
  branchId,
  startDate,
  endDate,
  totalDays,
  leaveType,
  halfDay,
  reasonType,
  description,
}) {
  return withTransaction(async (client) => {
    const account = await client.query(
      `SELECT ${totalColumn(leaveType)} AS total, ${usedColumn(leaveType)} AS used
         FROM staff_details
        WHERE profile_id = $1
        FOR UPDATE`,
      [profileId]
    );
    const row = account.rows[0];
    if (!row) throw new LeaveError("This profile has no leave account", 404);

    const available = Number(row.total) - Number(row.used);
    if (totalDays > available) {
      throw new LeaveError(
        `Not enough ${leaveType} leave balance. Available: ${available} day(s)`,
        400
      );
    }

    const overlap = await client.query(
      `SELECT id
         FROM leave_requests
        WHERE profile_id = $1
          AND status IN ('pending','approved')
          AND start_date <= $3
          AND end_date >= $2
        LIMIT 1`,
      [profileId, startDate, endDate]
    );
    if (overlap.rows[0]) {
      throw new LeaveError(
        "These dates overlap an existing leave request. Check the dates, or cancel the existing request first.",
        400
      );
    }

    const inserted = await client.query(
      `INSERT INTO leave_requests
         (profile_id, branch_id, start_date, end_date, total_days,
          reason_type, description, leave_type, half_day)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        profileId,
        branchId,
        startDate,
        endDate,
        totalDays,
        reasonType,
        description || null,
        leaveType,
        halfDay,
      ]
    );

    await client.query(
      `UPDATE staff_details
          SET ${usedColumn(leaveType)} = ${usedColumn(leaveType)} + $2
        WHERE profile_id = $1`,
      [profileId, totalDays]
    );

    return { id: Number(inserted.rows[0].id) };
  });
}

/**
 * Cancel MY OWN pending request. Locked rules (from the product owner):
 *   - only the owner, only while 'pending', only BEFORE the leave starts
 *     (an Aug 20 leave can be cancelled up to Aug 19, IST - the database
 *     clock decides, same rule as the OTP cooldown)
 *   - the deducted days are refunded to the bucket they came from
 * The row is KEPT with status 'cancelled' so history never loses anything.
 */
export async function cancelLeave(leaveId, profileId) {
  return withTransaction(async (client) => {
    const found = await client.query(
      `SELECT id,
              profile_id       AS "profileId",
              status,
              start_date::text AS "startDate",
              end_date::text   AS "endDate",
              total_days       AS "totalDays",
              leave_type       AS "leaveType"
         FROM leave_requests
        WHERE id = $1
        FOR UPDATE`,
      [leaveId]
    );
    const row = found.rows[0];
    if (!row) throw new LeaveError("Leave request not found", 404);
    if (Number(row.profileId) !== Number(profileId)) {
      throw new LeaveError("You can only cancel your own leave requests", 403);
    }
    if (row.status !== "pending") {
      throw new LeaveError("Only a pending request can be cancelled", 400);
    }

    const timing = await client.query(
      `SELECT ($1::date > CURRENT_DATE) AS allowed`,
      [row.startDate]
    );
    if (!timing.rows[0].allowed) {
      throw new LeaveError(
        "Too late to cancel - the leave has already started",
        400
      );
    }

    await client.query(
      `UPDATE leave_requests SET status = 'cancelled' WHERE id = $1`,
      [leaveId]
    );
    await client.query(
      `UPDATE staff_details
          SET ${usedColumn(row.leaveType)} = GREATEST(0, ${usedColumn(row.leaveType)} - $2)
        WHERE profile_id = $1`,
      [profileId, Number(row.totalDays)]
    );

    return normalizeRequest(row);
  });
}

// =============================================================================
// ADMIN - the queue and the calendar views
// =============================================================================

/**
 * Every pending request in the branch, oldest first (the fair order to review
 * in). Served by the partial index idx_leaves_pending. Includes the
 * applicant's name and role so the admin never has to look anywhere else.
 */
export async function getPendingQueue(branchId) {
  const { rows } = await query(
    `SELECT lr.id,
            lr.profile_id       AS "profileId",
            p.full_name         AS "fullName",
            p.role,
            lr.start_date::text AS "startDate",
            lr.end_date::text   AS "endDate",
            lr.total_days       AS "totalDays",
            lr.leave_type       AS "leaveType",
            lr.half_day         AS "halfDay",
            lr.reason_type      AS "reasonType",
            lr.description,
            lr.created_at       AS "createdAt"
       FROM leave_requests lr
       JOIN profiles p ON p.id = lr.profile_id
      WHERE lr.branch_id = $1
        AND lr.status = 'pending'
      ORDER BY lr.created_at ASC`,
    [branchId]
  );
  return rows.map(normalizeRequest);
}

/**
 * Who is on APPROVED leave right now. Feeds the admin leaves page today, and
 * Feature 01's attendance dashboard will reuse this exact function - one
 * query, two screens.
 */
export async function getOnLeaveToday(branchId) {
  const { rows } = await query(
    `SELECT lr.id,
            p.full_name         AS "fullName",
            p.role,
            lr.start_date::text AS "startDate",
            lr.end_date::text   AS "endDate",
            lr.leave_type       AS "leaveType",
            lr.half_day         AS "halfDay"
       FROM leave_requests lr
       JOIN profiles p ON p.id = lr.profile_id
      WHERE lr.branch_id = $1
        AND lr.status = 'approved'
        AND CURRENT_DATE BETWEEN lr.start_date AND lr.end_date
      ORDER BY p.full_name`,
    [branchId]
  );
  return rows.map(normalizeRequest);
}

/**
 * Every request whose dates TOUCH the admin's chosen window, any status -
 * this is the "who applied and when" history view. Overlap logic: a request
 * belongs in the window when it starts before the window ends and ends after
 * the window starts. Served by idx_leaves_range.
 */
export async function getLeavesInRange(branchId, fromDate, toDate) {
  const { rows } = await query(
    `SELECT lr.id,
            lr.profile_id       AS "profileId",
            p.full_name         AS "fullName",
            p.role,
            lr.start_date::text AS "startDate",
            lr.end_date::text   AS "endDate",
            lr.total_days       AS "totalDays",
            lr.leave_type       AS "leaveType",
            lr.half_day         AS "halfDay",
            lr.reason_type      AS "reasonType",
            lr.status,
            lr.created_at       AS "createdAt",
            lr.reviewed_at      AS "reviewedAt"
       FROM leave_requests lr
       JOIN profiles p ON p.id = lr.profile_id
      WHERE lr.branch_id = $1
        AND lr.start_date <= $3
        AND lr.end_date >= $2
      ORDER BY lr.start_date DESC, lr.id DESC`,
    [branchId, fromDate, toDate]
  );
  return rows.map(normalizeRequest);
}

// =============================================================================
// ADMIN - decisions and bulk operations
// =============================================================================

/**
 * Approve or reject ONE request, in one transaction:
 *   - the request row is locked, must still be 'pending' (two admins clicking
 *     together cannot double-refund)
 *   - approve: status flip only - the days were already deducted at apply time
 *   - reject: status flip AND refund used -= total_days to the SAME bucket
 * Branch id is in the WHERE clause, so an admin can never touch another
 * branch's request even with a hand-crafted id.
 */
export async function actOnLeave({ leaveId, adminId, action, branchId }) {
  if (!["approve", "reject"].includes(action)) {
    throw new LeaveError("Unknown action", 400);
  }

  return withTransaction(async (client) => {
		const found = await client.query(
			`SELECT lr.id,
			        lr.profile_id       AS "profileId",
			        p.role              AS "applicantRole",
			        lr.status,
			        lr.total_days       AS "totalDays",
			        lr.leave_type       AS "leaveType",
			        lr.start_date::text AS "startDate",
			        lr.end_date::text   AS "endDate"
			   FROM leave_requests lr
			   JOIN profiles p ON p.id = lr.profile_id
			  WHERE lr.id = $1 AND lr.branch_id = $2
			  FOR UPDATE OF lr`,
			[leaveId, branchId]
		);
    const row = found.rows[0];
    if (!row) throw new LeaveError("Leave request not found", 404);
    if (row.status !== "pending") {
      throw new LeaveError("This request has already been reviewed", 400);
    }

    await client.query(
      `UPDATE leave_requests
          SET status = $2, reviewed_by = $3, reviewed_at = now()
        WHERE id = $1`,
      [leaveId, action === "approve" ? "approved" : "rejected", adminId]
    );

    if (action === "reject") {
      await client.query(
        `UPDATE staff_details
            SET ${usedColumn(row.leaveType)} = GREATEST(0, ${usedColumn(row.leaveType)} - $2)
          WHERE profile_id = $1`,
        [row.profileId, Number(row.totalDays)]
      );
    }

    return { ...normalizeRequest(row), action };
  });
}

/**
 * Approve EVERY pending request in the branch with one statement. No balance
 * work needed - every request was already deducted when it was created.
 * Returns the approved rows (one per request) so the route can notify each
 * applicant with their own dates.
 */
export async function approveAll(branchId, adminId) {
  const { rows } = await query(
    `UPDATE leave_requests
        SET status = 'approved', reviewed_by = $2, reviewed_at = now()
      WHERE branch_id = $1
        AND status = 'pending'
      RETURNING profile_id       AS "profileId",
                leave_type       AS "leaveType",
                total_days       AS "totalDays",
                start_date::text AS "startDate",
                end_date::text   AS "endDate"`,
    [branchId, adminId]
  );
  return rows.map(normalizeRequest);
}

/**
 * Everyone in this branch who holds a leave account, with current balances -
 * the checklist behind the Assign Leaves modal. staff_details has no
 * branch_id of its own, so branch scoping rides the profiles join.
 */
export async function listStaffAccounts(branchId) {
  const { rows } = await query(
    `SELECT p.id,
            p.full_name AS "fullName",
            p.role,
            sd.casual_total AS "casualTotal",
            sd.casual_used  AS "casualUsed",
            sd.earned_total AS "earnedTotal",
            sd.earned_used  AS "earnedUsed"
       FROM profiles p
       JOIN staff_details sd ON sd.profile_id = p.id
      WHERE p.branch_id = $1
        AND p.role IN ('admin','teacher','bus')
      ORDER BY p.full_name`,
    [branchId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    fullName: row.fullName,
    role: row.role,
    casualTotal: Number(row.casualTotal),
    casualUsed: Number(row.casualUsed),
    earnedTotal: Number(row.earnedTotal),
    earnedUsed: Number(row.earnedUsed),
  }));
}

/**
 * Credit N days to the CHOSEN bucket of many people at once (additive - never
 * a reset). The profiles subquery silently drops any id from another branch,
 * and the RETURNING list tells the route exactly who was actually updated.
 */
export async function assignLeaves({ branchId, profileIds, amount, leaveType }) {
  const { rows } = await query(
    `UPDATE staff_details
        SET ${totalColumn(leaveType)} = ${totalColumn(leaveType)} + $1
      WHERE profile_id = ANY($2::bigint[])
        AND profile_id IN (SELECT id FROM profiles WHERE branch_id = $3)
      RETURNING profile_id AS "profileId"`,
    [amount, profileIds, branchId]
  );
  return rows.map((row) => Number(row.profileId));
}

/**
 * The year reset: every casual bucket in the branch goes to 0 (total AND
 * used). Earned is deliberately untouched - its remaining balance is what
 * "carries forward" means. The admin re-credits the new year's casual quota
 * afterwards with Assign Leaves. Returns the affected profile ids.
 */
export async function resetLeaveYear(branchId) {
  const { rows } = await query(
    `UPDATE staff_details
        SET casual_total = 0, casual_used = 0
      WHERE profile_id IN (SELECT id FROM profiles WHERE branch_id = $1)
      RETURNING profile_id AS "profileId"`,
    [branchId]
  );
  return rows.map((row) => Number(row.profileId));
}
