import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { formatDateRange, formatDays } from "@/lib/leaveConstants";
import { createNotification } from "@/lib/notify";
import { listAdminProfileIds } from "@/lib/repos/authRepo";
import { actOnLeave, cancelLeave } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

// Where each role's own leaves page lives - used for notification links.
const LEAVES_HOME = {
	teacher: "/leaves/teacher",
	bus: "/leaves/bus",
	admin: "/leaves/admin",
};

/**
 * PUT /api/leaves/[id]/action
 * Body: { action: "approve" | "reject" | "cancel" }
 *
 * One route for every state change of a single request:
 *   - approve / reject -> ADMIN only. Approve flips status (days were already
 *     deducted at apply time); reject also refunds the same bucket.
 *   - cancel -> the OWNER (teacher / bus / admin). Only while pending and
 *     only before the leave starts; refunds the same bucket.
 *
 * The repo enforces all of it inside transactions; this route decides WHO may
 * ask for which action, then notifies the people involved.
 */
export async function PUT(request, { params }) {
	try {
		const { session: user, profile } = await requireActiveApiSession(request);
		requireRole(user, ["teacher", "bus", "admin"]);

		// Next.js 16 hands params over as a Promise - always await it.
		const { id } = await params;
		if (!/^\d+$/.test(id ?? "")) {
			return Response.json(
				{ ok: false, error: "Invalid leave request id" },
				{ status: 400 }
			);
		}
		const leaveId = Number(id);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}
		const action = body.action;

		// ---- owner cancels their own pending request ----
		if (action === "cancel") {
			const result = await cancelLeave(leaveId, user.profileId);

			// priority "important", never "standard": standard stays inside the
			// bell, important is what makes phones buzz. EVERY leaves event
			// buzzes (owner's rule).
			const adminIds = (await listAdminProfileIds(user.branchId)).filter(
				(adminId) => adminId !== Number(user.profileId)
			);
			if (adminIds.length > 0) {
				await createNotification({
					branchId: user.branchId,
					title: "Leave request cancelled",
					body: `${profile.fullName} (${user.role}) cancelled their leave for ${formatDateRange(result.startDate, result.endDate)}.`,
					priority: "important",
					kind: "notice",
					source: "leaves",
					linkUrl: "/leaves/admin",
					recipientProfileIds: adminIds,
				});
			}

			return Response.json({ ok: true, data: { id: leaveId, status: "cancelled" } });
		}

		// ---- admin approves / rejects ----
		if (action === "approve" || action === "reject") {
			requireRole(user, ["admin"]);

			const result = await actOnLeave({
				leaveId,
				adminId: user.profileId,
				action,
				branchId: user.branchId,
			});

			const approved = action === "approve";
			// priority "important": standard stays inside the bell; important is
			// what makes phones buzz. EVERY leaves event buzzes (owner's rule).
			await createNotification({
				branchId: user.branchId,
				title: approved ? "Leave approved" : "Leave rejected",
				body: `Your ${result.leaveType} leave for ${formatDateRange(result.startDate, result.endDate)} (${formatDays(result.totalDays)} day(s)) was ${approved ? "approved" : "rejected"}.`,
				priority: "important",
				kind: "notice",
				source: "leaves",
				linkUrl: LEAVES_HOME[result.applicantRole] ?? "/",
				recipientProfileIds: [result.profileId],
			});

			return Response.json({
				ok: true,
				data: { id: leaveId, status: approved ? "approved" : "rejected" },
			});
		}

		return Response.json({ ok: false, error: "Unknown action" }, { status: 400 });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/[id]/action] PUT failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
