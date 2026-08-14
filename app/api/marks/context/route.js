import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import {
	getClassSheet,
	getExamSubjectsForClass,
	getExamsForClass,
	getMarksSheet,
} from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/context
 * The teacher marks flow's data hub. One route, five views:
 *   ?view=classes                                  every class of the branch
 *   ?view=exams&classId=                           exams applying to the class
 *   ?view=subjects&examId=&classId=                the scheme subjects (picker)
 *   ?view=sheet&examId=&classId=&subjectId=        the entry sheet
 *   ?view=classsheet&examId=&classId=              read-only all-subjects matrix
 *
 * OWNER DECISION (2026-08-13, during feature 10 planning): marks entry has NO
 * teacher-class-subject assignment lock - any teacher may enter marks for any
 * class. The subject now arrives as a query parameter and is validated against
 * the exam's scheme (an exam that doesn't cover that class+subject is a 404
 * from the repo). The audit trail records who saved what; that is the control.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["teacher"]);

		const { searchParams } = new URL(request.url);
		const view = searchParams.get("view") || "classes";

		if (view === "classes") {
			const classes = await listClassesByBranch(user.branchId);
			return Response.json({ ok: true, data: { classes } });
		}

		const classId = Number(searchParams.get("classId"));
		if (!Number.isInteger(classId) || classId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid classId is required" },
				{ status: 400 }
			);
		}

		if (view === "exams") {
			const exams = await getExamsForClass(user.branchId, classId);
			return Response.json({ ok: true, data: { exams } });
		}

		const examId = Number(searchParams.get("examId"));
		if (!Number.isInteger(examId) || examId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid examId is required" },
				{ status: 400 }
			);
		}

		if (view === "subjects") {
			const subjects = await getExamSubjectsForClass(examId, classId);
			return Response.json({ ok: true, data: { subjects } });
		}

		if (view === "classsheet") {
			const students = await getClassSheet(examId, classId);
			return Response.json({ ok: true, data: { students } });
		}

		if (view === "sheet") {
			const subjectId = Number(searchParams.get("subjectId"));
			if (!Number.isInteger(subjectId) || subjectId <= 0) {
				return Response.json(
					{ ok: false, error: "A valid subjectId is required" },
					{ status: 400 }
				);
			}
			// The repo 404s when the exam's scheme does not cover this
			// class+subject - the applicability wall stays; the assignment lock
			// is gone (owner decision, see the header).
			const sheet = await getMarksSheet(examId, classId, subjectId);
			return Response.json({ ok: true, data: { subjectId, ...sheet } });
		}

		return Response.json({ ok: false, error: "Unknown view" }, { status: 400 });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "MarksError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/marks/context] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
