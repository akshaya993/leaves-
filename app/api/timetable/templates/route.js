import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	TEMPLATE_LIMIT,
	TEMPLATE_NAME_MAX,
	validateStructure,
} from "@/lib/timetableConstants";
import {
	countTemplates,
	deleteTemplate,
	listTemplates,
	saveTemplate,
} from "@/lib/repos/timetableRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/timetable/templates
 * Admin only. The branch's saved structures (normalized on read, so the one
 * seeded template in the older shape works too). Templates hold structure and
 * time labels ONLY - never teacher placements.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const templates = await listTemplates(user.branchId);
		return Response.json({ ok: true, data: { templates } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/timetable/templates
 * Admin only. Body: { name, structure }. The 20-per-branch limit is enforced
 * here (owner's rule), with the structure validated by the SAME function the
 * builder uses.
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

		const name = typeof body.name === "string" ? body.name.trim() : "";
		if (!name || name.length > TEMPLATE_NAME_MAX) {
			return Response.json(
				{ ok: false, error: `Name the template (up to ${TEMPLATE_NAME_MAX} characters)` },
				{ status: 400 }
			);
		}

		const structureError = validateStructure(body.structure);
		if (structureError) {
			return Response.json({ ok: false, error: structureError }, { status: 400 });
		}

		const count = await countTemplates(user.branchId);
		if (count >= TEMPLATE_LIMIT) {
			return Response.json(
				{ ok: false, error: `Template limit reached (${TEMPLATE_LIMIT}). Delete an old one first.` },
				{ status: 409 }
			);
		}

		const result = await saveTemplate(user.branchId, name, body.structure, user.profileId);
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

/**
 * DELETE /api/timetable/templates?id=123
 * Admin only, branch-scoped in the repo. Templates only - published
 * timetables are never deletable (archive-and-replace keeps history).
 */
export async function DELETE(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const templateId = Number(new URL(request.url).searchParams.get("id"));
		if (!Number.isInteger(templateId) || templateId <= 0) {
			return Response.json(
				{ ok: false, error: "A valid template id is required" },
				{ status: 400 }
			);
		}

		await deleteTemplate(user.branchId, templateId);
		return Response.json({ ok: true, data: { deleted: true } });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "TimetableError") {
		return Response.json(
			{ ok: false, error: err.message },
			{ status: err.status }
		);
	}
	console.error(`[api/timetable/templates] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
