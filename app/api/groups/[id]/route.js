import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { GROUP_NAME_MAX } from "@/lib/groupConstants";
import { deleteGroup, renameGroup } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/groups/[id]   { name }   - rename (admin, staff-type groups only)
 * DELETE /api/groups/[id]            - delete (admin, staff-type groups only)
 *
 * OWNER'S GUARDRAIL (2026-08-15): class groups can be NEITHER renamed NOR
 * deleted (they belong to classes; Feature 14 syncs them), and direct groups
 * are private to their two members. The repo enforces the type rule even for
 * a hand-crafted request - the UI merely hides the buttons.
 */

/** Shared preamble for both methods. */
async function loadContext(request, params) {
	const { session: user } = await requireActiveApiSession(request);
	requireRole(user, ["admin"]);

	// Next.js 16: params arrives as a Promise - always await it.
	const { id } = await params;
	const groupId = Number(id);
	if (!Number.isInteger(groupId) || groupId <= 0) {
		return { user, groupId: null };
	}
	return { user, groupId };
}

export async function PATCH(request, { params }) {
	try {
		const { user, groupId } = await loadContext(request, params);
		if (!groupId) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const name = typeof body?.name === "string" ? body.name.trim() : "";
		if (!name || name.length > GROUP_NAME_MAX) {
			return Response.json(
				{ ok: false, error: `Name the group (up to ${GROUP_NAME_MAX} characters)` },
				{ status: 400 }
			);
		}

		const result = await renameGroup({ branchId: user.branchId, groupId, name });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "PATCH");
	}
}

export async function DELETE(request, { params }) {
	try {
		const { user, groupId } = await loadContext(request, params);
		if (!groupId) {
			return Response.json({ ok: false, error: "Invalid group id" }, { status: 400 });
		}

		const result = await deleteGroup({ branchId: user.branchId, groupId });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "GroupError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/groups/[id]] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
