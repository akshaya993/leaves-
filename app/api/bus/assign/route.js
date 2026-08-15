import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { assignStudentToBus, unassignStudent } from "@/lib/repos/busRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/bus/assign    { studentId, busId }
 * DELETE /api/bus/assign  { studentId }
 * Admin only. Assign a student to a bus (an upsert - a child has ONE bus, so
 * re-assigning moves them) or take them off their bus. Both ids are verified
 * against the admin's branch inside the repo.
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

		const studentId = Number(body?.studentId);
		const busId = Number(body?.busId);
		if (!Number.isInteger(studentId) || studentId <= 0 || !Number.isInteger(busId) || busId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid studentId and busId are required" },
				{ status: 400 }
			);
		}

		const result = await assignStudentToBus({ branchId: user.branchId, studentId, busId });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

export async function DELETE(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const studentId = Number(body?.studentId);
		if (!Number.isInteger(studentId) || studentId <= 0) {
			return Response.json({ ok: false, error: "A valid studentId is required" }, { status: 400 });
		}

		const result = await unassignStudent({ branchId: user.branchId, studentId });
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "BusError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/bus/assign] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
