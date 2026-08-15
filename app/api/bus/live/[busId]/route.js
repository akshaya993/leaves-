import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getLiveLocation } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/bus/live/[busId]
 * Parent or admin. One bus's live position. The 3-minute staleness rule runs
 * IN THE SQL: a driver whose phone died reports not-sharing and the UI shows
 * "Location unavailable" instead of a frozen pin.
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent", "admin"]);

		// Next.js 16: params arrives as a Promise - always await it.
		const { busId: raw } = await params;
		const busId = Number(raw);
		if (!Number.isInteger(busId) || busId <= 0) {
			return Response.json({ ok: false, error: "Invalid bus id" }, { status: 400 });
		}

		const live = await getLiveLocation(busId, user.branchId);
		return Response.json({ ok: true, data: live });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "BusError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/bus/live/[busId]] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
