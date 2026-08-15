import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getOrCreateDirectGroup } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/groups/direct
 * Body: { profileId } - the staff member to chat with.
 * STAFF ONLY (admin/teacher): opens the existing 1-on-1 group or creates it.
 * Parents never get direct chats and the bus role has no groups (owner's
 * rules) - both are refused by the repo, not just hidden in the UI.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const targetId = Number(body?.profileId);
		if (!Number.isInteger(targetId) || targetId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid profileId is required" },
				{ status: 400 }
			);
		}

		const result = await getOrCreateDirectGroup({
			branchId: user.branchId,
			userA: user.profileId,
			userB: targetId,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "GroupError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/groups/direct] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
