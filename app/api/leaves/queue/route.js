import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { isDateString } from "@/lib/leaveConstants";
import {
	getLeavesInRange,
	getOnLeaveToday,
	getPendingQueue,
} from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

// A range filter wider than this is a mistake, not a real query - clamp the
// request before it turns into a full-table history dump.
const MAX_RANGE_DAYS = 366;

/**
 * GET /api/leaves/queue                     -> { pending, onLeaveToday }
 * GET /api/leaves/queue?from=...&to=...     -> also { range: { from, to, items } }
 *
 * Admin only. The pending queue and the on-leave-today widget always come
 * back; the custom date-range history (any status) is added when both dates
 * are present and valid.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { searchParams } = new URL(request.url);
		const from = searchParams.get("from");
		const to = searchParams.get("to");

		const [pending, onLeaveToday] = await Promise.all([
			getPendingQueue(user.branchId),
			getOnLeaveToday(user.branchId),
		]);

		const data = { pending, onLeaveToday, range: null };

		if (from !== null || to !== null) {
			if (!isDateString(from) || !isDateString(to)) {
				return Response.json(
					{ ok: false, error: "Pick a valid start and end date for the filter" },
					{ status: 400 }
				);
			}
			if (to < from) {
				return Response.json(
					{ ok: false, error: "Filter end date cannot be before the start date" },
					{ status: 400 }
				);
			}

			const spanDays =
				(new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400000;
			if (spanDays > MAX_RANGE_DAYS) {
				return Response.json(
					{ ok: false, error: `The filter window cannot be wider than ${MAX_RANGE_DAYS} days` },
					{ status: 400 }
				);
			}

			const items = await getLeavesInRange(user.branchId, from, to);
			data.range = { from, to, items };
		}

		return Response.json({ ok: true, data });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/queue] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
