import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { currentAcademicYear } from "@/lib/marksConstants";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import { createExam, listExams } from "@/lib/repos/marksRepo";

export const dynamic = "force-dynamic";

// NUMERIC(6,2) in the schema means 9999.99 is the hard ceiling.
const MAX_MARKS_CEILING = 9999.99;

/**
 * GET /api/marks/exams
 * Admin only. Every exam in the branch with its class coverage and whether
 * marks already exist (drives what the edit form may change).
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const exams = await listExams(user.branchId);
		return Response.json({ ok: true, data: { exams } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/marks/exams
 * Admin only. Creates an exam AND its marking scheme in one transaction.
 *
 * Body: { examName, classIds: number[] | "all", maxMarks, passMarks,
 *         isMainExam }
 *
 * Locked rules: max/pass are UNIFORM - one pair applied to every subject of
 * every selected class. The academic year is derived server-side (never typed
 * by hand). Exams are never deletable - there is no DELETE here by design.
 * The exam appears for the selected classes' teachers and parents the moment
 * it exists (no publish step).
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		const examName = typeof body.examName === "string" ? body.examName.trim() : "";
		if (!examName || examName.length > 100) {
			return Response.json(
				{ ok: false, error: "Enter an exam name (up to 100 characters)" },
				{ status: 400 }
			);
		}

		// "all" resolves to every class of the branch - the browser's word,
		// the server's list.
		let classIds;
		if (body.classIds === "all") {
			const classes = await listClassesByBranch(user.branchId);
			classIds = classes.map((row) => Number(row.id));
		} else if (Array.isArray(body.classIds)) {
			classIds = [
				...new Set(
					body.classIds
						.map((value) => Number(value))
						.filter((value) => Number.isInteger(value) && value > 0)
				),
			];
		} else {
			classIds = [];
		}
		if (classIds.length === 0) {
			return Response.json(
				{ ok: false, error: "Select at least one class" },
				{ status: 400 }
			);
		}

		const maxMarks = Number(body.maxMarks);
		const passMarks = Number(body.passMarks);
		if (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > MAX_MARKS_CEILING) {
			return Response.json(
				{ ok: false, error: `Max marks must be between 0 and ${MAX_MARKS_CEILING}` },
				{ status: 400 }
			);
		}
		if (!Number.isFinite(passMarks) || passMarks < 0) {
			return Response.json(
				{ ok: false, error: "Pass marks cannot be negative" },
				{ status: 400 }
			);
		}
		if (passMarks > maxMarks) {
			return Response.json(
				{ ok: false, error: "Pass marks cannot exceed max marks" },
				{ status: 400 }
			);
		}

		const result = await createExam({
			branchId: user.branchId,
			examName,
			academicYear: currentAcademicYear(),
			isMainExam: body.isMainExam === true,
			classIds,
			maxMarks,
			passMarks,
		});

		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "MarksError") {
		return Response.json(
			{ ok: false, error: err.message },
			{ status: err.status }
		);
	}
	console.error(`[api/marks/exams] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
