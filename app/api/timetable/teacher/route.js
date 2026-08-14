import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getTeacherWeek } from "@/lib/repos/timetableRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/timetable/teacher
 * Teacher only. Every published slot the signed-in teacher appears in,
 * across all classes, with each class's own time labels. Powers the teacher's
 * today-first page (and later the Feature 11 profile schedule widget).
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["teacher"]);

		const slots = await getTeacherWeek(user.profileId);
		return Response.json({ ok: true, data: { slots } });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "TimetableError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/timetable/teacher] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
