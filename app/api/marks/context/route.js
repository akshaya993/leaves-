import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	getClassSheet,
	getExamsForClass,
	getMarksSheet,
	getTeacherClasses,
	getTeacherSubjectInClass,
} from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/context
 * The teacher marks flow's data hub. One route, four views:
 *   ?view=classes                        the teacher's classes (+ their subject)
 *   ?view=exams&classId=                 exams applying to that class
 *   ?view=sheet&examId=&classId=         the entry sheet for the teacher's OWN
 *                                        subject (resolved from the assignment
 *                                        table - the client never sends one)
 *   ?view=classsheet&examId=&classId=    READ-ONLY all-subjects matrix
 *                                        (teachers view all, enter only their own)
 *
 * Every view re-verifies the teacher's assignment to the class server-side,
 * so a hand-crafted class id from a teacher who doesn't teach there gets 403.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["teacher"]);

		const { searchParams } = new URL(request.url);
		const view = searchParams.get("view") || "classes";

		if (view === "classes") {
			const classes = await getTeacherClasses(user.profileId);
			return Response.json({ ok: true, data: { classes } });
		}

		const classId = Number(searchParams.get("classId"));
		if (!Number.isInteger(classId) || classId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid classId is required" },
				{ status: 400 }
			);
		}

		// The gate for every class-scoped view: does this teacher teach here?
		const subjectId = await getTeacherSubjectInClass(user.profileId, classId);
		if (subjectId === null) {
			return Response.json(
				{ ok: false, error: "You are not assigned to this class" },
				{ status: 403 }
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

		if (view === "sheet") {
			// The subject comes from the assignment, not the query string - this
			// is what makes "a teacher can only enter their own subject" physical.
			const sheet = await getMarksSheet(examId, classId, subjectId);
			return Response.json({ ok: true, data: { subjectId, ...sheet } });
		}

		if (view === "classsheet") {
			const students = await getClassSheet(examId, classId);
			return Response.json({ ok: true, data: { students } });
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
