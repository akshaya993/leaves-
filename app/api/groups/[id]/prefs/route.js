import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getGroupIfMember, setPrefs } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/groups/[id]/prefs
 * Body: { isMuted?: boolean, isArchived?: boolean }
 * The caller's own mute/archive flags - nobody can set another person's.
 * Members only (no admin override path: prefs are personal by definition).
 */
export async function PATCH(request, { params }) {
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

		const isMuted = body?.isMuted === undefined ? undefined : body.isMuted === true;
		const isArchived = body?.isArchived === undefined ? undefined : body.isArchived === true;
		if (isMuted === undefined && isArchived === undefined) {
			return Response.json(
				{ ok: false, error: "Nothing to update" },
				{ status: 400 }
			);
		}

		await setPrefs(groupId, user.profileId, { isMuted, isArchived });
		return Response.json({ ok: true, data: { isMuted, isArchived } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "GroupError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/groups/[id]/prefs] PATCH failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
