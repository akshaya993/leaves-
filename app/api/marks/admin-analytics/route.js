import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	getClassStudents,
	getFailureLists,
	getSchoolAnalytics,
	getSubjectAnalysis,
} from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/admin-analytics
 * Admin only, always branch-scoped from the session. One route, four views:
 *   ?view=summary&examId=                  school + per-class percentages
 *   ?view=class&examId=&classId=           per-student totals + pass/fail
 *   ?view=failures&examId=                 per-class failure counts + details
 *   ?view=subjects&examId=&classId=        average percentage per subject
 *
 * All aggregation happens in SQL (grouped queries) - nothing is tallied in
 * JavaScript, so result-day load stays flat.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { searchParams } = new URL(request.url);
		const view = searchParams.get("view");

		const examId = Number(searchParams.get("examId"));
		if (!Number.isInteger(examId) || examId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid examId is required" },
				{ status: 400 }
			);
		}

		if (view === "summary") {
			const summary = await getSchoolAnalytics(user.branchId, examId);
			return Response.json({ ok: true, data: summary });
		}

		if (view === "failures") {
			const failures = await getFailureLists(user.branchId, examId);
			return Response.json({ ok: true, data: { failures } });
		}

		if (view === "class" || view === "subjects") {
			const classId = Number(searchParams.get("classId"));
			if (!Number.isInteger(classId) || classId <= 0) {
				return Response.json(
					{ ok: false, error: "A valid classId is required" },
					{ status: 400 }
				);
			}
			if (view === "class") {
				const students = await getClassStudents(classId, examId);
				return Response.json({ ok: true, data: { students } });
			}
			const subjects = await getSubjectAnalysis(classId, examId);
			return Response.json({ ok: true, data: { subjects } });
		}

		return Response.json({ ok: false, error: "Unknown view" }, { status: 400 });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "MarksError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/marks/admin-analytics] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
