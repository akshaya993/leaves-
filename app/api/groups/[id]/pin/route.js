import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { MESSAGE_MAX } from "@/lib/groupConstants";
import {
	getGroupIfMember,
	pinMessage,
	unpinMessage,
} from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

const PIN_DAYS_MIN = 1;
const PIN_DAYS_MAX = 30;

/**
 * POST /api/groups/[id]/pin   { content, days }
 * Pin a message into the group's pinned strip for N days. Teacher/admin only,
 * member of the group, with posting rights. The pin is a normal messages row
 * with pinned_until set - it appears in the pinned strip AND in the chat
 * stream (owner's choice).
 *
 * The broadcast composer calls this AFTER a notification broadcast when the
 * sender chose "also pin to groups".
 */
export async function POST(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		// Membership + posting rights - a pin is a message, so the same wall.
		const membership = await getGroupIfMember(groupId, user.profileId);
		if (!membership.canMessage) {
			return Response.json(
				{ ok: false, error: "You cannot post in this group" },
				{ status: 403 }
			);
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const content = String(body?.content ?? "").trim();
		if (!content || content.length > MESSAGE_MAX) {
			return Response.json(
				{ ok: false, error: `Pin content is required (max ${MESSAGE_MAX} characters)` },
				{ status: 400 }
			);
		}

		const days = Number(body?.days);
		if (!Number.isInteger(days) || days < PIN_DAYS_MIN || days > PIN_DAYS_MAX) {
			return Response.json(
				{ ok: false, error: `Pin duration must be ${PIN_DAYS_MIN}-${PIN_DAYS_MAX} days` },
				{ status: 400 }
			);
		}

		const result = await pinMessage({
			groupId,
			senderId: user.profileId,
			content,
			days,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

/**
 * DELETE /api/groups/[id]/pin?messageId=123
 * Unpin early. The message stays in the chat stream. The repo allows only the
 * pin's creator or an admin of the branch.
 */
export async function DELETE(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		const messageId = Number(new URL(request.url).searchParams.get("messageId"));
		if (!Number.isInteger(messageId) || messageId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid messageId is required" },
				{ status: 400 }
			);
		}

		// Must be a member to touch the group at all.
		await getGroupIfMember(groupId, user.profileId);

		const result = await unpinMessage({
			messageId,
			groupId,
			actorId: user.profileId,
			actorRole: user.role,
			branchId: user.branchId,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "GroupError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/groups/[id]/pin] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
