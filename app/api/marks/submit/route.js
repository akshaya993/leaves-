import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { createNotification } from "@/lib/notify";
import { findAudienceProfileIds } from "@/lib/repos/notificationRepo";
import { getMarksNotifyContext, upsertMarks } from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/marks/submit
 * Body: { examId, classId, subjectId, rows: [{ studentId, score|null, isAbsent }] }
 *
 * The teacher saves one subject's sheet. OWNER DECISION (2026-08-13): there is
 * NO teacher-class-subject lock - any teacher may save any subject of any
 * class. What the server still enforces: the subject must belong to the exam's
 * scheme for that class (the repo 404s otherwise), every score must be 0..max,
 * and every student must really be in the class. The audit trail records who
 * saved what - that, not a write-lock, is the control.
 *
 * Row rules (locked with the owner):
 *   - isAbsent=true            -> stored as score 0 with the absent flag
 *   - a number 0..max          -> stored as the real score (0 is genuine)
 *   - blank (no score, not absent) -> SKIPPED: not entered yet, never
 *     treated as absent, and an existing value is left untouched
 *
 * The upsert + the per-student audit rows land in ONE transaction. After it
 * commits, the parents of the class get a bell + phone push (priority
 * "important", source "exams" - same notification engine as every feature).
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["teacher"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		const examId = Number(body.examId);
		const classId = Number(body.classId);
		const subjectId = Number(body.subjectId);
		if (!Number.isInteger(examId) || examId <= 0 || !Number.isInteger(classId) || classId <= 0 || !Number.isInteger(subjectId) || subjectId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid examId, classId and subjectId are required" },
				{ status: 400 }
			);
		}

		if (!Array.isArray(body.rows)) {
			return Response.json(
				{ ok: false, error: "rows must be an array" },
				{ status: 400 }
			);
		}

		// Keep only meaningful rows: absent flags and real scores. Blank rows
		// ("not entered yet") are skipped - they never touch the database.
		const rows = [];
		for (const raw of body.rows) {
			const studentId = Number(raw?.studentId);
			if (!Number.isInteger(studentId) || studentId <= 0) continue;

			const isAbsent = raw?.isAbsent === true;
			if (isAbsent) {
				rows.push({ studentId, score: 0, isAbsent: true });
				continue;
			}
			if (raw?.score === null || raw?.score === undefined || raw?.score === "") {
				continue; // blank = not entered = skip
			}
			const score = Number(raw.score);
			if (Number.isNaN(score)) {
				return Response.json(
					{ ok: false, error: "Every mark must be a number" },
					{ status: 400 }
				);
			}
			rows.push({ studentId, score, isAbsent: false });
		}

		if (rows.length === 0) {
			return Response.json(
				{ ok: false, error: "Nothing to save - every row is blank" },
				{ status: 400 }
			);
		}

		// Range checks (0..max), class membership and the upsert+audit all
		// happen inside the repo's transaction.
		const result = await upsertMarks({
			branchId: user.branchId,
			examId,
			classId,
			subjectId,
			teacherId: user.profileId,
			rows,
		});

		// Notify the parents of the class (bell + phone push).
		const context = await getMarksNotifyContext(examId, classId, subjectId);
		const parentIds = await findAudienceProfileIds({
			branchId: user.branchId,
			audience: "classes",
			classIds: [classId],
			classAudience: "parents",
		});
		if (context && parentIds.length > 0) {
			await createNotification({
				branchId: user.branchId,
				title: `${context.subjectName} marks updated - ${context.examName}`,
				body: `Class ${context.className}: ${context.subjectName} marks were just saved. Tap to see your child's scorecard.`,
				priority: "important",
				kind: "notice",
				source: "exams",
				linkUrl: "/marks/parent",
				createdBy: user.profileId,
				recipientProfileIds: parentIds,
			});
		}

		return Response.json({ ok: true, data: result });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "MarksError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/marks/submit] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
