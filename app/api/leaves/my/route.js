import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getMyLeaveAccount, listMyLeaves } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/leaves/my
 * The signed-in staff member's leave account (balances derived from
 * total - used) plus their full request history, newest first.
 *
 * Roles: teacher, bus, admin - every staff login. Parents have no leave
 * account by design, so the role gate stops them before any query runs.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["teacher", "bus", "admin"]);

		const account = await getMyLeaveAccount(user.profileId);
		if (!account) {
			return Response.json(
				{ ok: false, error: "This profile has no leave account" },
				{ status: 404 }
			);
		}

		const history = await listMyLeaves(user.profileId);

		return Response.json({ ok: true, data: { account, history } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "LeaveError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/leaves/my] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
