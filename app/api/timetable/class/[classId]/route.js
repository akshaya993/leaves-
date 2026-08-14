import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	getClassTimetable,
	parentHasChildInClass,
} from "@/lib/repos/timetableRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/timetable/class/[classId]
 * The published timetable for one class.
 *
 *   - admin / teacher: any class of THEIR branch (the repo is branch-scoped,
 *     so a foreign class id simply finds nothing)
 *   - parent:          only a class one of THEIR children is in (the same
 *                      ownership wall as marks)
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		// Next.js 16 hands params over as a Promise - always await it.
		const { classId: raw } = await params;
		const classId = Number(raw);
		if (!Number.isInteger(classId) || classId <= 0) {
			return Response.json(
				{ ok: false, error: "Invalid class id" },
				{ status: 400 }
			);
		}

		if (user.role === "parent") {
			const allowed = await parentHasChildInClass(user.profileId, classId);
			if (!allowed) {
				return Response.json(
					{ ok: false, error: "You can only view your own child's class timetable" },
					{ status: 403 }
				);
			}
		}

		const timetable = await getClassTimetable(classId, user.branchId);
		if (!timetable) {
			return Response.json(
				{ ok: false, error: "No timetable published yet" },
				{ status: 404 }
			);
		}

		return Response.json({ ok: true, data: timetable });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "TimetableError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/timetable/class/[classId]] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
