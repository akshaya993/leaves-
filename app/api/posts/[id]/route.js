import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { DESCRIPTION_MAX } from "@/lib/postConstants";
import { deletePost, listFolders, updatePost } from "@/lib/repos/postRepo";
import { deletePostImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/**
 * PUT /api/posts/[id]     { description?, folderId? }   - edit (admin only)
 * DELETE /api/posts/[id]                               - HARD delete (admin)
 *
 * Delete order is the contract: the DB row first (reactions + comments
 * cascade), the image file second - a leftover file is harmless, a dangling
 * DB row is not. The delete is audited ('post.delete').
 */
export async function PUT(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		// Next.js 16: params arrives as a Promise - always await it.
		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const updates = {};
		if (body?.description !== undefined) {
			const description = String(body.description).trim();
			if (description.length > DESCRIPTION_MAX) {
				return Response.json(
					{ ok: false, error: `Description is limited to ${DESCRIPTION_MAX} characters` },
					{ status: 400 }
				);
			}
			updates.description = description;
		}
		if (body?.folderId !== undefined) {
			if (body.folderId === null || body.folderId === "") {
				updates.folderId = null;
			} else {
				const folderId = Number(body.folderId);
				if (!Number.isInteger(folderId) || folderId <= 0) {
					return Response.json({ ok: false, error: "Invalid folder" }, { status: 400 });
				}
				const folders = await listFolders(user.branchId);
				if (!folders.some((folder) => folder.id === folderId)) {
					return Response.json(
						{ ok: false, error: "That folder is not in this branch" },
						{ status: 400 }
					);
				}
				updates.folderId = folderId;
			}
		}
		if (Object.keys(updates).length === 0) {
			return Response.json({ ok: false, error: "Nothing to update" }, { status: 400 });
		}

		const result = await updatePost(postId, user.branchId, updates);
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "PUT");
	}
}

export async function DELETE(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}

		const { imagePath } = await deletePost(postId, user.branchId);

		// File second - after the row is gone for good. A missing file is fine.
		if (imagePath) await deletePostImage(imagePath);

		await logAudit({
			branchId: user.branchId,
			actorId: user.profileId,
			action: "post.delete",
			entityType: "post",
			entityId: postId,
			details: { imagePath },
		});

		return Response.json({ ok: true, data: { deleted: true } });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "PostError" || err.name === "UploadError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/posts/[id]] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
