import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { createFolder, listFolders } from "@/lib/repos/postRepo";

export const dynamic = "force-dynamic";

const FOLDER_NAME_MAX = 60;

/**
 * GET /api/posts/folders  - the branch's folders with live post counts (the
 *                          filter chips; any signed-in role).
 * POST /api/posts/folders - admin only. Body: { name }. A duplicate name in
 *                          the branch is a friendly 409, never a 500.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		const folders = await listFolders(user.branchId);
		return Response.json({ ok: true, data: { folders } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const name = typeof body?.name === "string" ? body.name.trim() : "";
		if (!name || name.length > FOLDER_NAME_MAX) {
			return Response.json(
				{ ok: false, error: `Name the folder (up to ${FOLDER_NAME_MAX} characters)` },
				{ status: 400 }
			);
		}

		const result = await createFolder(user.branchId, name, user.profileId);
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "PostError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/posts/folders] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
