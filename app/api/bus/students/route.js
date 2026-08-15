import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { listStudentsWithBus } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/bus/students
 * Admin only. Every active student of the branch with their class and current
 * bus (if any) - the assignment picker's source.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const students = await listStudentsWithBus(user.branchId);
		return Response.json({ ok: true, data: { students } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "BusError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/bus/students] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
