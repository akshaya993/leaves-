import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { getExamDetail, updateExam } from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/exams/[id]
 * Admin only. One exam with its scheme, its classes, and which classes already
 * have marks (the edit form greys out what the safety rules forbid).
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		// Next.js 16 hands params over as a Promise - always await it.
		const { id } = await params;
		const examId = Number(id);
		if (!Number.isInteger(examId) || examId <= 0) {
			return Response.json(
				{ ok: false, error: "Invalid exam id" },
				{ status: 400 }
			);
		}

		const exam = await getExamDetail(user.branchId, examId);
		return Response.json({ ok: true, data: { exam } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * PUT /api/marks/exams/[id]
 * Admin only. Edits an exam under the locked safety rules (enforced in the
 * repo's transaction, so a rejected rule rolls everything back):
 *   - name / is_main_exam : always editable
 *   - pass_marks          : always editable (pass/fail re-derives on read)
 *   - max_marks           : never below the highest score already entered
 *   - classes             : addable anytime; removable only while the class
 *                           has no marks for this exam
 * Exams are NEVER deletable - there is no DELETE here by design.
 *
 * Body: { examName?, isMainExam?, maxMarks?, passMarks?, addClassIds?,
 *         removeClassIds? }
 */
export async function PUT(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { id } = await params;
		const examId = Number(id);
		if (!Number.isInteger(examId) || examId <= 0) {
			return Response.json(
				{ ok: false, error: "Invalid exam id" },
				{ status: 400 }
			);
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		if (body.examName !== undefined && !String(body.examName).trim()) {
			return Response.json(
				{ ok: false, error: "Exam name cannot be empty" },
				{ status: 400 }
			);
		}
		for (const field of ["maxMarks", "passMarks"]) {
			if (body[field] !== undefined && !Number.isFinite(Number(body[field]))) {
				return Response.json(
					{ ok: false, error: `${field} must be a number` },
					{ status: 400 }
				);
			}
		}
		const cleanIdList = (value) =>
			Array.isArray(value)
				? [...new Set(value.map(Number).filter((v) => Number.isInteger(v) && v > 0))]
				: [];

		const result = await updateExam({
			branchId: user.branchId,
			examId,
			examName: body.examName === undefined ? undefined : String(body.examName).trim(),
			isMainExam: body.isMainExam === undefined ? undefined : body.isMainExam === true,
			maxMarks: body.maxMarks === undefined ? undefined : Number(body.maxMarks),
			passMarks: body.passMarks === undefined ? undefined : Number(body.passMarks),
			addClassIds: cleanIdList(body.addClassIds),
			removeClassIds: cleanIdList(body.removeClassIds),
		});

		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "PUT");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "MarksError") {
		return Response.json(
			{ ok: false, error: err.message },
			{ status: err.status }
		);
	}
	console.error(`[api/marks/exams/[id]] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
