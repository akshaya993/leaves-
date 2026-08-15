import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { updateLocation } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * PUT /api/bus/location
 * Bus role only. Body: { lat?, lng?, sharing }.
 *
 * THE HOT PATH (the driver app pings this every 35 seconds). Exactly ONE
 * statement in the repo, no joins. Deliberately minimal validation and NO
 * logging on success - anything more would tax the cheapest VPS for nothing.
 * The bus is found through the driver's own profile (buses.profile_id), so a
 * bus account can never move another bus.
 */
export async function PUT(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["bus"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const sharing = body?.sharing === true;

		let lat = null;
		let lng = null;
		if (body?.lat !== undefined && body?.lat !== null) {
			lat = Number(body.lat);
			lng = Number(body.lng);
			if (
				!Number.isFinite(lat) || !Number.isFinite(lng) ||
				lat < -90 || lat > 90 || lng < -180 || lng > 180
			) {
				return Response.json({ ok: false, error: "Invalid coordinates" }, { status: 400 });
			}
		}

		await updateLocation(user.profileId, { lat, lng, sharing });
		return Response.json({ ok: true, data: { updated: true } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "BusError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		// The hot path still answers safely on a real failure.
		console.error("[api/bus/location] PUT failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
