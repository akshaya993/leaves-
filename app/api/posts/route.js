import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { DESCRIPTION_MAX, FEED_PAGE, IMAGE_MAX_BYTES } from "@/lib/postConstants";
import { listFolders, createPost, listFeed } from "@/lib/repos/postRepo";
import { deletePostImage, savePostImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/**
 * GET /api/posts
 * The branch's feed, keyset-paginated on the post id (never OFFSET, never
 * created_at). ?folder_id= filters (validated to belong to the branch).
 * ?before=<postId> pages backwards. Any signed-in role may read.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		const { searchParams } = new URL(request.url);
		const rawBefore = searchParams.get("before");
		if (rawBefore !== null && !/^\d+$/.test(rawBefore)) {
			return Response.json({ ok: false, error: "Invalid pagination cursor" }, { status: 400 });
		}

		// The history grid asks for a bigger page. Clamped, never open-ended -
		// ?limit=100000 is a free denial of service otherwise.
		const rawLimit = Number(searchParams.get("limit"));
		const limit =
			Number.isInteger(rawLimit) && rawLimit > 0
				? Math.min(rawLimit, 50)
				: FEED_PAGE;

		const rawFolder = searchParams.get("folder_id");
		let folderId = null;
		if (rawFolder !== null && rawFolder !== "") {
			folderId = Number(rawFolder);
			if (!Number.isInteger(folderId) || folderId <= 0) {
				return Response.json({ ok: false, error: "Invalid folder" }, { status: 400 });
			}
			// The folder must belong to the caller's branch - a foreign id is a
			// silent empty list, never a leak.
			const folders = await listFolders(user.branchId);
			if (!folders.some((folder) => folder.id === folderId)) {
				return Response.json({ ok: true, data: { posts: [], nextCursor: null } });
			}
		}

		const posts = await listFeed(user.branchId, {
			folderId,
			before: rawBefore === null ? null : Number(rawBefore),
			limit,
			profileId: user.profileId,
		});

		const nextCursor = posts.length === limit ? posts[posts.length - 1].id : null;
		return Response.json({ ok: true, data: { posts, nextCursor } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/posts
 * Admin only. multipart/form-data: description?, folderId?, image?
 * At least one of description/image is required. The image runs through the
 * sharp pipeline (resize + WebP); if the database write fails AFTER the file
 * was saved, the orphan file is deleted before the error leaves.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let description = "";
		let folderId = null;
		let file = null;

		if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
			const form = await request.formData();
			description = String(form.get("description") ?? "").trim();
			const rawFolder = form.get("folderId");
			folderId = rawFolder === null || rawFolder === "" ? null : Number(rawFolder);
			const maybeFile = form.get("image");
			if (maybeFile && typeof maybeFile === "object" && typeof maybeFile.arrayBuffer === "function" && maybeFile.size > 0) {
				file = maybeFile;
			}
		} else {
			let body;
			try {
				body = await request.json();
			} catch {
				return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
			}
			description = String(body?.description ?? "").trim();
			folderId = body?.folderId === null || body?.folderId === undefined ? null : Number(body.folderId);
		}

		if (description.length > DESCRIPTION_MAX) {
			return Response.json(
				{ ok: false, error: `Description is limited to ${DESCRIPTION_MAX} characters` },
				{ status: 400 }
			);
		}
		if (!description && !file) {
			return Response.json(
				{ ok: false, error: "A post needs a description or an image" },
				{ status: 400 }
			);
		}
		if (folderId !== null && (!Number.isInteger(folderId) || folderId <= 0)) {
			return Response.json({ ok: false, error: "Invalid folder" }, { status: 400 });
		}
		if (folderId !== null) {
			const folders = await listFolders(user.branchId);
			if (!folders.some((folder) => folder.id === folderId)) {
				return Response.json({ ok: false, error: "That folder is not in this branch" }, { status: 400 });
			}
		}

		// Compress + store first; if the DB write fails, the orphan file is
		// removed before the error leaves (the contract's exact order).
		let imagePath = null;
		if (file) {
			if (file.size > IMAGE_MAX_BYTES) {
				return Response.json(
					{ ok: false, error: "Images are limited to 8 MB" },
					{ status: 400 }
				);
			}
			const buffer = Buffer.from(await file.arrayBuffer());
			imagePath = await savePostImage(buffer, file.type);
		}

		try {
			const created = await createPost({
				branchId: user.branchId,
				folderId,
				authorId: user.profileId,
				description,
				imagePath,
			});
			return Response.json({ ok: true, data: created });
		} catch (err) {
			if (imagePath) await deletePostImage(imagePath);
			throw err;
		}
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "PostError" || err.name === "UploadError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/posts] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
