import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getAlarm, getLiveLocation, removeAlarm, setAlarm } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/bus/alarm
 * Parent only. Body: { busId, thresholdMinutes, parentLat, parentLng }.
 * Sets or replaces the parent's arrival alarm for one bus (the upsert rides
 * UNIQUE(bus_id, parent_id)). A re-save clears today's fired stamp so a bus
 * that is already close can still alert once.
 *
 * DELETE /api/bus/alarm?busId=123
 * The "Off" option - removes the alarm entirely.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const busId = Number(body?.busId);
		if (!Number.isInteger(busId) || busId <= 0) {
			return Response.json({ ok: false, error: "Pick a bus" }, { status: 400 });
		}
		const thresholdMinutes = Number(body?.thresholdMinutes);
		if (![10, 20].includes(thresholdMinutes)) {
			return Response.json(
				{ ok: false, error: "The alarm window must be 10 or 20 minutes" },
				{ status: 400 }
			);
		}
		const parentLat = Number(body?.parentLat);
		const parentLng = Number(body?.parentLng);
		if (
			!Number.isFinite(parentLat) || !Number.isFinite(parentLng) ||
			parentLat < -90 || parentLat > 90 || parentLng < -180 || parentLng > 180
		) {
			return Response.json(
				{ ok: false, error: "We need your location once, as the alarm's reference point" },
				{ status: 400 }
			);
		}

		// The bus must be in the parent's branch - never trust the id alone.
		await getLiveLocation(busId, user.branchId);

		const result = await setAlarm({
			busId,
			parentId: user.profileId,
			thresholdMinutes,
			parentLat,
			parentLng,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

export async function DELETE(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent"]);

		const busId = Number(new URL(request.url).searchParams.get("busId"));
		if (!Number.isInteger(busId) || busId <= 0) {
			return Response.json({ ok: false, error: "Pick a bus" }, { status: 400 });
		}

		const result = await removeAlarm(busId, user.profileId);
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "BusError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/bus/alarm] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}

// Kept for the parent page's "current alarm" read - a GET on the same route
// keeps the picker honest about what is already set.
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent"]);

		const busId = Number(new URL(request.url).searchParams.get("busId"));
		if (!Number.isInteger(busId) || busId <= 0) {
			return Response.json({ ok: false, error: "Pick a bus" }, { status: 400 });
		}

		const alarm = await getAlarm(busId, user.profileId);
		return Response.json({ ok: true, data: { alarm } });
	} catch (err) {
		return handleError(err, "GET");
	}
}
