import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	addMemberToGroup,
	getGroupIfMember,
	getMembers,
	listCandidatesForGroup,
	removeMemberFromGroup,
} from "@/lib/repos/groupRepo";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/groups/[id]/members
 * The members panel. The privacy wall is in the SQL, not the UI: a parent
 * viewer gets names + roles + subject labels and NOTHING ELSE (no profile
 * ids, no contact details - they are never selected). Staff viewers also get
 * profile ids (their Message buttons need them).
 *
 * Admins may view any group in their branch WITHOUT being a member - the
 * office manages membership. (Reading MESSAGES still needs membership; this
 * route only ever lists people.)
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		if (user.role !== "admin") {
			await getGroupIfMember(groupId, user.profileId);
		} else {
			await assertGroupInBranch(groupId, user.branchId);
		}

		// Admin's add-member picker source: who COULD join this group.
		if (new URL(request.url).searchParams.get("candidates") === "true") {
			requireRole(user, ["admin"]);
			const candidates = await listCandidatesForGroup(user.branchId, groupId);
			return Response.json({ ok: true, data: { candidates } });
		}

		const members = await getMembers(groupId, user.role);
		return Response.json({ ok: true, data: { members } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/groups/[id]/members   { profileId }
 * Admin only. Add one person. The repo enforces the owner's membership rules
 * (parents only into class groups, bus staff never, everyone can message).
 */
export async function POST(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}
		const profileId = Number(body?.profileId);
		if (!Number.isInteger(profileId) || profileId <= 0) {
			return Response.json({ ok: false, error: "A valid profileId is required" }, { status: 400 });
		}

		const result = await addMemberToGroup({ branchId: user.branchId, groupId, profileId });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

/**
 * DELETE /api/groups/[id]/members?profileId=123
 * Admin only. Remove one member. Their past messages stay (history is never
 * rewritten); they simply stop seeing the group.
 */
export async function DELETE(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { id } = await params;
		const groupId = Number(id);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		const profileId = Number(new URL(request.url).searchParams.get("profileId"));
		if (!Number.isInteger(profileId) || profileId <= 0) {
			return Response.json({ ok: false, error: "A valid profileId is required" }, { status: 400 });
		}

		const result = await removeMemberFromGroup({ branchId: user.branchId, groupId, profileId });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

/** Admin's branch-scoped existence check (management without membership). */
async function assertGroupInBranch(groupId, branchId) {
	const { rows } = await query(
		`SELECT 1 FROM groups WHERE id = $1 AND branch_id = $2`,
		[groupId, branchId]
	);
	if (!rows[0]) {
		const err = new Error("Group not found");
		err.name = "GroupError";
		err.status = 404;
		throw err;
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "GroupError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/groups/[id]/members] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
