import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { formatDateRange, formatDays } from "@/lib/leaveConstants";
import { createNotification } from "@/lib/notify";
import { approveAll } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/leaves/approve-all
 * Admin only. Approves EVERY pending request in the branch with one SQL
 * statement (no balance work - every request was deducted at apply time).
 * Each applicant then gets their own approval notification.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const approved = await approveAll(user.branchId, user.profileId);

		// One notification per approved request, with that request's own dates.
		// priority "important": standard stays inside the bell; important is what
		// makes phones buzz. EVERY leaves event buzzes (owner's rule).
		for (const row of approved) {
			await createNotification({
				branchId: user.branchId,
				title: "Leave approved",
				body: `Your ${row.leaveType} leave for ${formatDateRange(row.startDate, row.endDate)} (${formatDays(row.totalDays)} day(s)) was approved.`,
				priority: "important",
				kind: "notice",
				source: "leaves",
				linkUrl: null,
				recipientProfileIds: [row.profileId],
			});
		}

		return Response.json({ ok: true, data: { approvedCount: approved.length } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/approve-all] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
