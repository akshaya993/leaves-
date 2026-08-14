import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	getExamScorecard,
	getStudentOverview,
	listMyChildren,
	parentOwnsStudent,
} from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/parent-summary
 *   ?view=children                    the caller's children (the selector)
 *   ?studentId=                       one child's overview (all exams)
 *   ?studentId=&examId=               one child's scorecard for one exam
 *
 * Parent only. THE OWNERSHIP WALL: a parent can ever see their OWN children's
 * marks - students.parent_profile_id is compared against the signed-in
 * session, and a mismatch is a 403, never data.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent"]);

		const { searchParams } = new URL(request.url);
		const view = searchParams.get("view");

		if (view === "children") {
			const children = await listMyChildren(user.profileId);
			return Response.json({ ok: true, data: { children } });
		}

		const studentId = Number(searchParams.get("studentId"));
		if (!Number.isInteger(studentId) || studentId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid studentId is required" },
				{ status: 400 }
			);
		}

		if (!(await parentOwnsStudent(user.profileId, studentId))) {
			return Response.json(
				{ ok: false, error: "You can only view your own child's marks" },
				{ status: 403 }
			);
		}

		const examIdParam = searchParams.get("examId");
		if (examIdParam !== null) {
			const examId = Number(examIdParam);
			if (!Number.isInteger(examId) || examId <= 0) {
				return Response.json(
					{ ok: false, error: "A valid examId is required" },
					{ status: 400 }
				);
			}
			const scorecard = await getExamScorecard(studentId, examId);
			return Response.json({ ok: true, data: scorecard });
		}

		const overview = await getStudentOverview(studentId);
		return Response.json({ ok: true, data: overview });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "MarksError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/marks/parent-summary] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
