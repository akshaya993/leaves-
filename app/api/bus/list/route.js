import { requireActiveApiSession } from "@/lib/guard";
import { listBusesForParent } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/bus/list
 * Any signed-in role. The branch's buses with a COMPUTED live flag (a stale
 * ping reports false regardless of the stored sharing flag). Branch scoping
 * comes from the session, never from a parameter.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);

		const buses = await listBusesForParent(user.branchId);
		return Response.json({ ok: true, data: { buses } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "BusError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/bus/list] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
