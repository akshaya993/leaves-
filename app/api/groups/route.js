import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { GROUP_NAME_MAX } from "@/lib/groupConstants";
import { createStaffGroup, getUserGroups } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/groups
 * The signed-in person's groups - MEMBERSHIP ONLY, for every role including
 * the admin (owner's rule: "accounts should only be reflected with the groups
 * they are into"). The seed already places the admin inside every class group
 * and the Staff Room, so management coverage is complete; group creators are
 * auto-added as members at creation.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		const groups = await getUserGroups(user.profileId);
		return Response.json({ ok: true, data: { groups } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/groups
 * Admin only. Create a named staff-type group (a committee/team room) with
 * the chosen staff members. Body: { name, memberIds: number[] }.
 * Class groups come from classes (and Feature 14's promotions sync) - they
 * are never created here. Direct groups come from /api/groups/direct.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const name = typeof body.name === "string" ? body.name.trim() : "";
		if (!name || name.length > GROUP_NAME_MAX) {
			return Response.json(
				{ ok: false, error: `Name the group (up to ${GROUP_NAME_MAX} characters)` },
				{ status: 400 }
			);
		}

		const memberIds = [
			...new Set(
				(Array.isArray(body.memberIds) ? body.memberIds : [])
					.map((value) => Number(value))
					.filter((value) => Number.isInteger(value) && value > 0)
			),
		];

		const result = await createStaffGroup({
			branchId: user.branchId,
			name,
			memberIds,
			createdBy: user.profileId,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "GroupError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/groups] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
