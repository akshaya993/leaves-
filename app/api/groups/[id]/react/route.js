import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { EMOJI_OPTIONS } from "@/lib/groupConstants";
import { query } from "@/lib/db";
import { getGroupIfMember, toggleReaction } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/groups/[id]/react
 * Body: { messageId, emoji }
 *
 * Any member reacts - INCLUDING parents (the one write parents always have).
 * One emoji per member per message: tapping a different emoji switches it,
 * tapping the same one removes it. The emoji must be one of the shared set.
 */
export async function POST(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		await getGroupIfMember(groupId, user.profileId);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const messageId = Number(body?.messageId);
		if (!Number.isInteger(messageId) || messageId <= 0) {
			return Response.json({ ok: false, error: "A valid messageId is required" }, { status: 400 });
		}
		if (!EMOJI_OPTIONS.includes(body?.emoji)) {
			return Response.json({ ok: false, error: "Unknown reaction" }, { status: 400 });
		}

		// The message must actually live in THIS group - otherwise a member of
		// group A could react to a message in group B they have never seen.
		const { rows } = await query(
			`SELECT 1 FROM messages WHERE id = $1 AND group_id = $2`,
			[messageId, groupId]
		);
		if (!rows[0]) {
			return Response.json(
				{ ok: false, error: "That message is not in this group" },
				{ status: 404 }
			);
		}

		const result = await toggleReaction(messageId, user.profileId, body.emoji);
		return Response.json({ ok: true, data: result });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "GroupError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/groups/[id]/react] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
