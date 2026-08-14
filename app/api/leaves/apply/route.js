import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { createNotification } from "@/lib/notify";
import {
	DESCRIPTION_MAX,
	HALF_DAY_OPTIONS,
	LEAVE_TYPES,
	REASON_TYPES,
	countLeaveDays,
	formatDateRange,
	formatDays,
	isDateString,
	todayIst,
} from "@/lib/leaveConstants";
import { listAdminProfileIds } from "@/lib/repos/authRepo";
import { applyLeave } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

const HALF_DAY_VALUES = HALF_DAY_OPTIONS.map((option) => option.value);

// Where this role's own leaves page lives - used for the notification link.
const LEAVES_HOME = {
	teacher: "/leaves/teacher",
	bus: "/leaves/bus",
	admin: "/leaves/admin",
};

/**
 * POST /api/leaves/apply
 * Body: { startDate, endDate, halfDay?, leaveType, reasonType, description? }
 *
 * A staff member (teacher / bus / admin) applies for leave. The day count is
 * ALWAYS recomputed here with the shared counter - the browser's preview
 * number is a convenience, never a value we trust. The deduction happens
 * inside the repo's transaction (deduct-on-apply).
 *
 * Notifications (locked rule: everyone involved is told):
 *   - the applicant gets a "submitted" confirmation
 *   - every branch admin gets an alert (minus the applicant, when the
 *     applicant is an admin themselves)
 */
export async function POST(request) {
	try {
		const { session: user, profile } = await requireActiveApiSession(request);
		requireRole(user, ["teacher", "bus", "admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		const startDate = typeof body.startDate === "string" ? body.startDate.trim() : "";
		const endDate = typeof body.endDate === "string" ? body.endDate.trim() : "";
		const halfDay = body.halfDay ?? null;
		const leaveType = body.leaveType;
		const reasonType = body.reasonType;
		const description = typeof body.description === "string" ? body.description.trim() : "";

		// ---- validate everything before the database is touched ----
		if (!isDateString(startDate) || !isDateString(endDate)) {
			return Response.json(
				{ ok: false, error: "Pick a valid start and end date" },
				{ status: 400 }
			);
		}
		if (endDate < startDate) {
			return Response.json(
				{ ok: false, error: "End date cannot be before the start date" },
				{ status: 400 }
			);
		}
		if (startDate < todayIst()) {
			return Response.json(
				{ ok: false, error: "Leave cannot start in the past" },
				{ status: 400 }
			);
		}
		if (halfDay !== null) {
			if (!HALF_DAY_VALUES.includes(halfDay)) {
				return Response.json(
					{ ok: false, error: "Unknown half-day option" },
					{ status: 400 }
				);
			}
			if (startDate !== endDate) {
				return Response.json(
					{ ok: false, error: "A half day must start and end on the same date" },
					{ status: 400 }
				);
			}
		}
		if (!LEAVE_TYPES.includes(leaveType)) {
			return Response.json(
				{ ok: false, error: "Pick a leave type (casual or earned)" },
				{ status: 400 }
			);
		}
		if (!REASON_TYPES.includes(reasonType)) {
			return Response.json(
				{ ok: false, error: "Pick a reason" },
				{ status: 400 }
			);
		}
		if (description.length > DESCRIPTION_MAX) {
			return Response.json(
				{ ok: false, error: `Description must be ${DESCRIPTION_MAX} characters or fewer` },
				{ status: 400 }
			);
		}

		const totalDays = countLeaveDays(startDate, endDate, halfDay);
		if (totalDays <= 0) {
			return Response.json(
				{ ok: false, error: "That range has no leave days - Sundays are not counted" },
				{ status: 400 }
			);
		}

		const result = await applyLeave({
			profileId: user.profileId,
			branchId: user.branchId,
			startDate,
			endDate,
			totalDays,
			leaveType,
			halfDay,
			reasonType,
			description,
		});

		// ---- notifications (after the write succeeded) ----
		// priority "important", never "standard": standard stays inside the bell,
		// important is what makes phones buzz (the push rules live in the
		// notifications feature). Owner's rule: EVERY leaves event buzzes.
		const range = formatDateRange(startDate, endDate);
		const halfText = halfDay ? ` (${halfDay} half)` : "";

		await createNotification({
			branchId: user.branchId,
			title: "Leave request submitted",
			body: `Your ${leaveType} leave for ${range}${halfText} (${formatDays(totalDays)} day(s)) is pending review.`,
			priority: "important",
			kind: "notice",
			source: "leaves",
			linkUrl: LEAVES_HOME[user.role],
			recipientProfileIds: [user.profileId],
		});

		const adminIds = (await listAdminProfileIds(user.branchId)).filter(
			(id) => id !== Number(user.profileId)
		);
		if (adminIds.length > 0) {
			await createNotification({
				branchId: user.branchId,
				title: "Leave request received",
				body: `${profile.fullName} (${user.role}) applied for ${formatDays(totalDays)} ${leaveType} day(s): ${range}${halfText}.`,
				priority: "important",
				kind: "notice",
				source: "leaves",
				linkUrl: "/leaves/admin",
				recipientProfileIds: adminIds,
			});
		}

		return Response.json({ ok: true, data: { id: result.id, totalDays } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/apply] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
