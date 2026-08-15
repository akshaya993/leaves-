import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { saveChatAttachment } from "@/lib/chatUploads";
import { MESSAGE_MAX, MESSAGES_PAGE } from "@/lib/groupConstants";
import { sendPushToProfiles } from "@/lib/push";
import {
	getActivePins,
	getGroupIfMember,
	getMessages,
	listMemberIdsForPush,
	markRead,
	sendMessage,
} from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/groups/[id]/messages
 *   no cursor          -> the latest page (50)
 *   ?after=<id>        -> only NEWER messages (the 5-second poll)
 *   ?before=<id>       -> the next OLDER page (scroll-up history)
 *
 * Keyset only, never OFFSET. Reading marks the group read for the caller
 * (last_read_at = now) - that is what keeps the unread badges honest.
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		// Next.js 16: params arrives as a Promise - always await it.
		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		// The membership wall: a non-member gets 403, never data.
		await getGroupIfMember(groupId, user.profileId);

		const { searchParams } = new URL(request.url);
		const rawAfter = searchParams.get("after");
		const rawBefore = searchParams.get("before");
		for (const raw of [rawAfter, rawBefore]) {
			if (raw !== null && !/^\d+$/.test(raw)) {
				return Response.json({ ok: false, error: "Invalid cursor" }, { status: 400 });
			}
		}

		const messages = await getMessages(groupId, {
			afterId: rawAfter === null ? null : Number(rawAfter),
			beforeId: rawBefore === null ? null : Number(rawBefore),
			limit: MESSAGES_PAGE,
		});

		await markRead(groupId, user.profileId);

		// The pinned strip rides the same response. Pins are active only while
		// pinned_until is in the future (migration 007).
		const pins = await getActivePins(groupId);

		// A full page of older history means there is probably more of it.
		const hasMore = rawAfter === null && messages.length === MESSAGES_PAGE;

		return Response.json({ ok: true, data: { messages, hasMore, pins } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/groups/[id]/messages
 * Send a message. Accepts EITHER JSON ({ content }) OR multipart form data
 * (content + optional "attachment" file) - one request, one row.
 *
 * Rules (server-enforced, in this order):
 *   1. membership (getGroupIfMember)
 *   2. posting requires can_message
 *   3. content <= MESSAGE_MAX, and a message needs text or an attachment
 *
 * There is deliberately NO is_notice handling here: the owner removed in-chat
 * notices on 2026-08-15. Announcements are PINS created from the broadcast
 * composer (app/api/groups/[id]/pin). Old is_notice rows simply render as
 * plain messages.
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

		const membership = await getGroupIfMember(groupId, user.profileId);
		if (!membership.canMessage) {
			return Response.json(
				{ ok: false, error: "You can only read this group" },
				{ status: 403 }
			);
		}

		// ---- parse JSON or multipart ----
		let content = "";
		let attachmentPath = null;

		if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
			const form = await request.formData();
			content = String(form.get("content") ?? "").trim();
			const file = form.get("attachment");
			if (file && typeof file === "object" && typeof file.arrayBuffer === "function" && file.size > 0) {
				const saved = await saveChatAttachment(groupId, file);
				attachmentPath = saved.storedPath;
			}
		} else {
			let body;
			try {
				body = await request.json();
			} catch {
				return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
			}
			content = String(body?.content ?? "").trim();
		}

		if (content.length > MESSAGE_MAX) {
			return Response.json(
				{ ok: false, error: `Messages are limited to ${MESSAGE_MAX} characters` },
				{ status: 400 }
			);
		}
		if (!content && !attachmentPath) {
			return Response.json(
				{ ok: false, error: "Write a message or attach a file" },
				{ status: 400 }
			);
		}

		const saved = await sendMessage({
			groupId,
			senderId: user.profileId,
			content: content || null,
			imageUrl: attachmentPath,
			isNotice: false,
		});
		await markRead(groupId, user.profileId);

		// ---- push to the group (owner's rule, 2026-08-15: every message
		// buzzes) ----
		// Fire-and-forget AFTER the response is ready: a slow push day must
		// never hold the sender's Send button. Recipients = members minus the
		// sender minus muted members (mute = "no buzz", the badge still shows).
		// No bell row is written - chat lives in the group, not the bell.
		// sendPushToProfiles never throws; the catch is a second seatbelt.
		const recipientIds = await listMemberIdsForPush(groupId, user.profileId);
		if (recipientIds.length > 0) {
			sendPushToProfiles(recipientIds, {
				title: `${membership.name}`,
				body: (content || "Sent an attachment").slice(0, 100),
				linkUrl: `/groups?g=${groupId}`,
				kind: "notice",
				priority: "important",
				notificationId: null,
			}).catch((err) => console.error("[groups] message push failed:", err));
		}

		return Response.json({ ok: true, data: { id: saved.id, createdAt: saved.createdAt } });
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "GroupError" || err.name === "UploadError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/groups/[id]/messages] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
