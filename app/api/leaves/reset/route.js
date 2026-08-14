import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { createNotification } from "@/lib/notify";
import { resetLeaveYear } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/leaves/reset
 * Body: { confirm: true }
 *
 * Admin only. The year reset: every CASUAL bucket in the branch goes to 0
 * (total and used). EARNED is never touched - its remaining balance is what
 * "carries forward" means. The new year's casual quota is credited afterwards
 * through Assign Leaves.
 *
 * The body must contain an explicit confirm flag. The confirmation dialog is
 * shown in the browser; this flag is the server-side proof that the click was
 * deliberate, so a stray scripted POST cannot wipe a year's balances.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		if (body?.confirm !== true) {
			return Response.json(
				{ ok: false, error: "Confirmation is required to reset the leave year" },
				{ status: 400 }
			);
		}

		const affectedIds = await resetLeaveYear(user.branchId);

		for (const profileId of affectedIds) {
			// priority "important": standard stays inside the bell; important is
			// what makes phones buzz. EVERY leaves event buzzes (owner's rule).
			await createNotification({
				branchId: user.branchId,
				title: "New leave year started",
				body: "Casual leaves have been reset for the new year. Your earned leave balance carried forward unchanged.",
				priority: "important",
				kind: "notice",
				source: "leaves",
				linkUrl: null,
				recipientProfileIds: [profileId],
			});
		}

		return Response.json({ ok: true, data: { resetCount: affectedIds.length } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/reset] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
